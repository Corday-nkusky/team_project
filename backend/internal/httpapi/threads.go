package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Corday-nkusky/team_project/backend/internal/auth"
	"github.com/Corday-nkusky/team_project/backend/internal/mcpclient"
	"github.com/Corday-nkusky/team_project/backend/internal/qa"
	"github.com/Corday-nkusky/team_project/backend/internal/skill"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
)

var messageKey = regexp.MustCompile(`^[A-Za-z0-9_-]{1,96}$`)

type turnMeta struct {
	ThreadID   int64                 `json:"thread_id"`
	TurnID     int64                 `json:"turn_id"`
	AgentID    int64                 `json:"agent_id"`
	Citations  []qa.Citation         `json:"citations"`
	NoEvidence bool                  `json:"no_evidence"`
	Skill      skill.Active          `json:"skill"`
	Tools      []mcpclient.ToolEvent `json:"tool_calls"`
	ToolMode   string                `json:"tool_mode,omitempty"`
	Vector     qa.VectorStatus       `json:"vector_retrieval"`
	Degraded   bool                  `json:"degraded,omitempty"`
}

func threadErr(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeErr(w, 404, "not_found", "会话或助手不存在")
	case errors.Is(err, store.ErrAgentDisabled):
		writeErr(w, 409, "agent_disabled", "助手已停用，请选择其他助手新建会话")
	case errors.Is(err, store.ErrTurnConflict):
		writeErr(w, 409, "message_conflict", "同一会话有正在生成的消息，或该消息标识已用于其他内容")
	default:
		logServerError(r, "thread", err)
		writeErr(w, 503, "unavailable", "会话暂不可用")
	}
}
func pageBefore(w http.ResponseWriter, r *http.Request) (int64, bool) {
	v := r.URL.Query().Get("before")
	if v == "" {
		return 0, true
	}
	n, e := strconv.ParseInt(v, 10, 64)
	if e != nil || n <= 0 {
		writeErr(w, 400, "bad_request", "分页标识无效")
		return 0, false
	}
	return n, true
}
func (s *Server) handleThreads(w http.ResponseWriter, r *http.Request) {
	before, ok := pageBefore(w, r)
	if !ok {
		return
	}
	c, _ := claimsFrom(r.Context())
	items, e := s.st.Threads(r.Context(), c.ClassID, c.UserID, before)
	if e != nil {
		threadErr(w, r, e)
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}
func (s *Server) handleCreateThread(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Agent int64 `json:"agent_id"`
	}
	if e := decodeJSON(r, &in); e != nil {
		writeDecodeErr(w, e, "会话格式无效")
		return
	}
	if in.Agent <= 0 {
		writeErr(w, 400, "bad_request", "请选择已启用的助手")
		return
	}
	c, _ := claimsFrom(r.Context())
	t, e := s.st.CreateThread(r.Context(), c.ClassID, c.UserID, in.Agent)
	if e != nil {
		threadErr(w, r, e)
		return
	}
	writeJSON(w, 201, t)
}
func (s *Server) handleMessages(w http.ResponseWriter, r *http.Request) {
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	before, ok := pageBefore(w, r)
	if !ok {
		return
	}
	c, _ := claimsFrom(r.Context())
	t, e := s.st.Thread(r.Context(), c.ClassID, c.UserID, id)
	if e != nil {
		threadErr(w, r, e)
		return
	}
	turns, e := s.st.Turns(r.Context(), c.ClassID, c.UserID, id, before, 50)
	if e != nil {
		threadErr(w, r, e)
		return
	}
	writeJSON(w, 200, map[string]any{"thread": t, "items": turns})
}

func brief(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
func refersBack(q string) bool {
	for _, word := range []string{"它", "这个", "那个", "上述", "前面", "刚才", "前者", "后者", "上面", "上一个", "继续", "为什么", "再举", "第二步", "那要", "那如何"} {
		if strings.Contains(q, word) {
			return true
		}
	}
	return false
}
func historyMeta(turn store.Turn) turnMeta {
	var m turnMeta
	_ = json.Unmarshal(turn.Meta, &m)
	return m
}

func (s *Server) prepareThread(ctx context.Context, c auth.Claims, t store.Thread, id int64, q string) (askContext, turnMeta, error) {
	a, err := s.st.Agent(ctx, c.ClassID, t.AgentID)
	if err != nil {
		return askContext{}, turnMeta{}, err
	}
	if !a.Enabled {
		return askContext{}, turnMeta{}, store.ErrAgentDisabled
	}
	history, err := s.st.Turns(ctx, c.ClassID, c.UserID, t.ID, 0, 6)
	if err != nil {
		return askContext{}, turnMeta{}, err
	}
	selected := a.Materials
	query := q
	if len(history) > 0 && refersBack(q) {
		last := history[len(history)-1]
		meta := historyMeta(last)
		// Prefer the most recent cited source, while checking the current teacher bindings again.
		if len(meta.Citations) > 0 && slices.Contains(a.Materials, meta.Citations[0].MaterialID) {
			selected = []int64{meta.Citations[0].MaterialID}
			query = meta.Citations[0].MaterialTitle + " " + q
		} else {
			query = brief(last.Question, 240) + " " + q
		}
	}
	search, ok := s.qa.(materialSearch)
	if !ok {
		return askContext{}, turnMeta{}, errors.New("缺少检索服务")
	}
	cites, status, err := search.Search(ctx, c.ClassID, query, "hybrid", selected, false)
	if err != nil {
		return askContext{}, turnMeta{}, err
	}
	if cites == nil {
		cites = []qa.Citation{}
	}
	skills, err := s.skillsRW.ListEnabledSkills(ctx, c.ClassID)
	if err != nil {
		return askContext{}, turnMeta{}, err
	}
	active, role := skill.SelectAgent(a, skills, q)
	out := askContext{Active: active, System: role, Messages: []qa.Message{{Role: "system", Content: role}}, ToolCalls: []mcpclient.ToolEvent{}}
	if len(cites) == 0 && !refersBack(q) {
		history = nil
	}
	for _, h := range history {
		out.Messages = append(out.Messages, qa.Message{Role: "user", Content: brief(h.Question, 700)})
		allowed := len(cites) > 0
		for _, cite := range historyMeta(h).Citations {
			if !slices.Contains(a.Materials, cite.MaterialID) {
				allowed = false
				break
			}
		}
		if allowed {
			out.Messages = append(out.Messages, qa.Message{Role: "assistant", Content: brief(h.Answer, 1200)})
		}
	}
	out.Messages = append(out.Messages, qa.Message{Role: "user", Content: qa.UserPrompt(q, cites)})
	s.planTools(ctx, c, q, toolSession{ID: strconv.FormatInt(t.ID, 10), Turn: id, Agent: a.ID}, &out)
	meta := turnMeta{ThreadID: t.ID, TurnID: id, AgentID: a.ID, Citations: cites, NoEvidence: len(cites) == 0, Skill: active, Tools: out.ToolCalls, ToolMode: out.ToolMode, Vector: status}
	return out, meta, nil
}

func (s *Server) handleSendMessage(w http.ResponseWriter, r *http.Request) {
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	var in struct {
		Question string `json:"question"`
		Key      string `json:"client_message_id"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeDecodeErr(w, err, "消息格式无效")
		return
	}
	in.Question = strings.TrimSpace(in.Question)
	if in.Question == "" || utf8.RuneCountInString(in.Question) > 4000 || !messageKey.MatchString(in.Key) {
		writeErr(w, 400, "bad_request", "请输入 1–4000 字的问题和有效消息标识")
		return
	}
	f, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, 500, "internal", "当前服务器不支持流式响应")
		return
	}
	ctx, cancel := context.WithTimeout(withAskAudit(r.Context()), 4*time.Minute)
	defer cancel()
	c, _ := claimsFrom(ctx)
	t, turn, err := s.st.BeginTurn(ctx, c.ClassID, c.UserID, id, in.Key, in.Question)
	if err != nil {
		threadErr(w, r, err)
		return
	}
	committed := turn.Lease == ""
	defer func() {
		if !committed {
			cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
			defer stop()
			if e := s.st.AbortTurn(cleanup, c.ClassID, id, turn); e != nil {
				logServerError(r, "abort_turn", e)
			}
			s.auditAsk(cleanup, c, "fail", "会话消息未完成")
		}
	}()
	var out askContext
	var meta turnMeta
	if !committed {
		out, meta, err = s.prepareThread(ctx, c, t, turn.ID, in.Question)
		if err != nil {
			threadErr(w, r, err)
			return
		}
		noteAskContext(ctx, out)
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	sw := &sseWriter{w: w, f: f}
	done := map[string]any{"thread_id": id, "turn_id": turn.ID}
	if committed {
		sw.event("meta", turn.Meta)
		sw.event("delta", map[string]string{"text": turn.Answer})
		sw.event("done", done)
		return
	}
	if !sw.event("meta", meta) {
		return
	}
	turn.Answer, err = s.streamThread(ctx, sw, in.Question, out, &meta)
	if err != nil || ctx.Err() != nil || strings.TrimSpace(turn.Answer) == "" {
		sw.event("error", map[string]string{"code": "stream_incomplete", "message": "回答中断，请重试"})
		return
	}
	turn.Meta, err = json.Marshal(meta)
	if err == nil {
		err = s.st.FinishTurn(ctx, c.ClassID, c.UserID, id, turn, brief(in.Question, 60))
	}
	if err != nil {
		logServerError(r, "finish_turn", err)
		sw.event("error", map[string]string{"code": "save_failed", "message": "回答未保存，请重试"})
		return
	}
	committed = true
	noteAskObject(ctx, "thread", strconv.FormatInt(id, 10))
	s.auditAsk(ctx, c, "ok", fmt.Sprintf("引用%d条", len(meta.Citations)))
	sw.event("done", done)
}

func (s *Server) streamThread(ctx context.Context, sw *sseWriter, q string, out askContext, meta *turnMeta) (string, error) {
	filt := &citationFilter{max: len(meta.Citations)}
	model, ok := s.qa.(toolModel)
	var answer strings.Builder
	if ok && s.qa.LLMEnabled() {
		events, err := model.StreamMessages(ctx, out.Messages)
		if err == nil {
			for ev := range events {
				if ev.Err != nil {
					break
				}
				if ev.Done {
					tail := filt.Flush()
					if tail != "" {
						answer.WriteString(tail)
						if !sw.event("delta", map[string]string{"text": tail}) {
							return "", context.Canceled
						}
					}
					if answer.Len() > 0 {
						return answer.String(), nil
					}
					break
				}
				if part := filt.Write(ev.Delta); part != "" {
					answer.WriteString(part)
					if !sw.event("delta", map[string]string{"text": part}) {
						return "", context.Canceled
					}
				}
			}
			if answer.Len() > 0 {
				return "", errors.New("生成中断")
			}
		}
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	meta.Degraded = true
	sw.event("degraded", map[string]string{"reason": "model_unavailable"})
	fallback := "资料中未找到相关内容。当前生成服务不可用，可以换一个关键词，或请教师补充相关讲义。"
	if len(meta.Citations) > 0 {
		fallback = skill.DecorateFallback(qa.FallbackAnswer(q, meta.Citations), out.Active)
	}
	text, aborted := sw.streamText(ctx, filt, fallback, 0)
	if aborted {
		return "", context.Canceled
	}
	if tail := filt.Flush(); tail != "" {
		if !sw.event("delta", map[string]string{"text": tail}) {
			return "", context.Canceled
		}
		text += tail
	}
	return text, nil
}
