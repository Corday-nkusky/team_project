package httpapi

// 问答链路的技能与 MCP 工具接入（spec SK2 / MC3）。
// 纪律：技能/工具加载失败都不得中断问答主路径，只记 ERROR 日志并按「无技能/无工具」继续。

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"slices"
	"strings"

	"github.com/Corday-nkusky/team_project/backend/internal/auth"
	"github.com/Corday-nkusky/team_project/backend/internal/mcpclient"
	"github.com/Corday-nkusky/team_project/backend/internal/qa"
	"github.com/Corday-nkusky/team_project/backend/internal/skill"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
)

// askContext 是本次问答加载到的技能与工具结果，供 meta 与生成链路共用。
type askContext struct {
	Active        skill.Active
	System        string
	PromptVersion string
	ToolCalls     []mcpclient.ToolEvent
	// ToolNotes 回传给模型的工具数据（作为用户消息一侧的数据，不是指令）。
	ToolNotes []string
	Messages  []qa.Message
	ToolMode  string
}

type toolModel interface {
	DecideTools(context.Context, []qa.Message, []qa.Tool) ([]qa.ToolCall, error)
	StreamMessages(context.Context, []qa.Message) (<-chan qa.StreamEvent, error)
}
type toolSession struct {
	ID    string
	Turn  int64
	Agent int64
}
type toolBinding struct {
	ref    string
	tool   mcpclient.Tool
	server int64
}

func (s *Server) prepareAsk(ctx context.Context, c auth.Claims, question string, cites []qa.Citation, session toolSession) askContext {
	active, system, err := s.skills.Load(ctx, c.ClassID)
	if err != nil {
		slog.ErrorContext(ctx, "skill_load_failed", "request_id", requestIDFrom(ctx))
	}
	result := askContext{Active: active, System: system, PromptVersion: qa.BasePromptVersion, ToolCalls: []mcpclient.ToolEvent{}}
	if active.Enabled {
		result.PromptVersion = fmt.Sprintf("%s;skill:%s:v%d", qa.BasePromptVersion, active.Name, active.Version)
	}
	result.Messages = []qa.Message{{Role: "system", Content: system}, {Role: "user", Content: qa.UserPrompt(question, cites)}}
	if len(cites) > 0 || !s.qa.LLMEnabled() {
		s.planTools(ctx, c, question, session, &result)
	}
	return result
}

func (s *Server) planTools(ctx context.Context, c auth.Claims, question string, session toolSession, out *askContext) {
	if len(out.Active.ToolRefs) == 0 || s.mcp == nil {
		return
	}
	servers, err := s.mcp.ListMCPServers(ctx, c.ClassID)
	if err != nil {
		out.ToolMode = "unavailable"
		return
	}
	bindings := map[string]toolBinding{}
	declarations := []qa.Tool{}
	for _, ref := range out.Active.ToolRefs {
		name, serverName, ok := strings.Cut(ref, "@")
		if !ok {
			continue
		}
		for _, sv := range servers {
			if sv.Name != serverName {
				continue
			}
			if !sv.Connected {
				event := mcpclient.ToolEvent{ToolRef: ref, Result: mcpclient.ResultDenied, Reason: "工具服务已断开"}
				out.ToolCalls = append(out.ToolCalls, event)
				s.recordToolCall(ctx, c, session, event, 1)
				continue
			}
			for _, t := range sv.Tools {
				if t.Name != name {
					continue
				}
				alias := name
				if _, exists := bindings[alias]; exists {
					alias = fmt.Sprintf("campus_%d_%d", sv.ID, len(bindings))
				}
				bindings[alias] = toolBinding{ref: ref, server: sv.ID, tool: mcpclient.Tool{Name: name, Description: t.Description, InputSchema: t.InputSchema}}
				declarations = append(declarations, qa.Tool{Type: "function", Function: qa.Function{Name: alias, Description: t.Description, Parameters: t.InputSchema}})
			}
		}
	}
	if len(bindings) == 0 {
		return
	}
	if !s.qa.LLMEnabled() {
		out.ToolMode = "explicit"
		for i, d := range declarations {
			if !mcpclient.WithinLimits(i+1, i) {
				break
			}
			b := bindings[d.Function.Name]
			outcome := s.runBoundTool(ctx, c, session, out.Active, b, map[string]any{"topic": question})
			s.recordToolCall(ctx, c, session, outcome.Event, i+1)
			out.ToolCalls = append(out.ToolCalls, outcome.Event)
			if outcome.Text != "" {
				out.ToolNotes = append(out.ToolNotes, outcome.Text)
			}
		}
		return
	}
	model, ok := s.qa.(toolModel)
	if !ok {
		return
	}
	out.ToolMode = "model"
	count := 0
	for round := 1; round <= mcpclient.MaxRounds && count < mcpclient.MaxCalls; round++ {
		calls, e := model.DecideTools(ctx, out.Messages, declarations)
		if e != nil {
			out.ToolMode = "unavailable"
			return
		}
		if len(calls) == 0 {
			return
		}
		if len(calls) > mcpclient.MaxCalls-count {
			calls = calls[:mcpclient.MaxCalls-count]
		}
		for i := range calls {
			if calls[i].ID == "" {
				calls[i].ID = fmt.Sprintf("call_%d_%d", round, i)
			}
		}
		out.Messages = append(out.Messages, qa.Message{Role: "assistant", ToolCalls: calls})
		for _, call := range calls {
			count++
			b, authorized := bindings[call.Function.Name]
			event := mcpclient.ToolEvent{ToolRef: call.Function.Name, Result: mcpclient.ResultDenied, Reason: "工具未获授权"}
			outcome := mcpclient.CallOutcome{Event: event}
			if authorized {
				var args map[string]any
				if len(call.Function.Arguments) <= 16384 && json.Unmarshal([]byte(call.Function.Arguments), &args) == nil && args != nil {
					outcome = s.runBoundTool(ctx, c, session, out.Active, b, args)
				} else {
					outcome.Event.ToolRef = b.ref
					outcome.Event.Reason = "工具参数格式无效"
				}
			}
			s.recordToolCall(ctx, c, session, outcome.Event, round)
			out.ToolCalls = append(out.ToolCalls, outcome.Event)
			data := outcome.Text
			if data == "" {
				data = "工具状态：" + outcome.Event.Result
			}
			out.Messages = append(out.Messages, qa.Message{Role: "tool", ToolCallID: call.ID, Content: data})
			if outcome.Text != "" {
				out.ToolNotes = append(out.ToolNotes, outcome.Text)
			}
		}
	}
}

func (s *Server) runBoundTool(ctx context.Context, c auth.Claims, session toolSession, active skill.Active, b toolBinding, args map[string]any) mcpclient.CallOutcome {
	denied := mcpclient.CallOutcome{Event: mcpclient.ToolEvent{ToolRef: b.ref, Result: mcpclient.ResultDenied, Reason: "工具绑定或连接已失效"}}
	if session.Agent != 0 {
		a, err := s.st.Agent(ctx, c.ClassID, session.Agent)
		if err != nil || !a.Enabled || !slices.Contains(a.Skills, active.ID) {
			return denied
		}
	}
	if s.skillsRW != nil && active.ID != 0 {
		sk, err := s.skillsRW.GetSkillByID(ctx, c.ClassID, active.ID)
		if err != nil || !sk.Enabled || !slices.Contains(sk.ToolRefs, b.ref) {
			return denied
		}
	}
	sv, err := s.mcp.GetMCPServerByID(ctx, c.ClassID, b.server)
	if err != nil || !sv.Connected || b.ref != b.tool.Name+"@"+sv.Name {
		return denied
	}
	for _, t := range sv.Tools {
		if t.Name == b.tool.Name {
			client, e := s.mcpClientFor(ctx, sv)
			if e != nil {
				return denied
			}
			return mcpclient.Execute(ctx, mcpclient.CallRequest{ToolRef: b.ref, Arguments: args, Tools: []mcpclient.Tool{{Name: t.Name, Description: t.Description, InputSchema: t.InputSchema}}, Client: client})
		}
	}
	return denied
}

func (s *Server) recordToolCall(ctx context.Context, c auth.Claims, session toolSession, event mcpclient.ToolEvent, round int) {
	err := s.mcp.RecordMCPCall(ctx, store.MCPCall{
		ClassID: c.ClassID, ActorID: c.UserID, ActorName: c.Name,
		ConversationID: session.ID, TurnID: session.Turn, ToolRef: event.ToolRef, Result: event.Result, Round: round, Detail: event.Reason,
	})
	if err != nil {
		slog.ErrorContext(ctx, "mcp_call_record_failed",
			"request_id", requestIDFrom(ctx), "error", err.Error())
	}
}
