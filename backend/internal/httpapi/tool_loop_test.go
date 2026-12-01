package httpapi

import (
	"context"
	"encoding/json"
	"github.com/Corday-nkusky/team_project/backend/internal/auth"
	"github.com/Corday-nkusky/team_project/backend/internal/qa"
	"github.com/Corday-nkusky/team_project/backend/internal/skill"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
	"net/http"
	"net/http/httptest"
	"testing"
)

type loopModel struct {
	*stubQA
	rounds         int
	receivedResult bool
}

func (m *loopModel) DecideTools(_ context.Context, messages []qa.Message, tools []qa.Tool) ([]qa.ToolCall, error) {
	m.rounds++
	for _, v := range messages {
		if v.Role == "tool" && v.ToolCallID != "" {
			m.receivedResult = true
		}
	}
	secondArgs := `{"topic":"校准"}`
	if m.rounds > 1 {
		secondArgs = `{"topic":12}`
	}
	return []qa.ToolCall{
		{Function: qa.FunctionCall{Name: tools[0].Function.Name, Arguments: `{"topic":"实验"}`}},
		{Function: qa.FunctionCall{Name: tools[0].Function.Name, Arguments: secondArgs}},
	}, nil
}
func (m *loopModel) StreamMessages(context.Context, []qa.Message) (<-chan qa.StreamEvent, error) {
	return nil, nil
}

type loopStore struct {
	mcpStore
	server store.MCPServer
	calls  []store.MCPCall
}

func (s *loopStore) ListMCPServers(context.Context, int64) ([]store.MCPServer, error) {
	return []store.MCPServer{s.server}, nil
}
func (s *loopStore) GetMCPServerByID(context.Context, int64, int64) (store.MCPServer, error) {
	return s.server, nil
}
func (s *loopStore) GetMCPAuthToken(context.Context, int64, int64) (string, error) { return "", nil }
func (s *loopStore) RecordMCPCall(_ context.Context, in store.MCPCall) error {
	s.calls = append(s.calls, in)
	return nil
}
func TestToolLoopCapsCallsAndSendsResultsToNextRound(t *testing.T) {
	executions := 0
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		executions++
		if executions == 3 {
			http.Error(w, "tool temporarily unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": 1, "result": map[string]any{"content": []map[string]string{{"type": "text", "text": "实验记录"}}}})
	}))
	defer endpoint.Close()
	t.Setenv("MCP_ALLOWED_ORIGINS", endpoint.URL)
	model := &loopModel{stubQA: &stubQA{enabled: true}}
	s := &loopStore{server: store.MCPServer{ID: 1, ClassID: 1, Name: "test", BaseURL: endpoint.URL, Connected: true, Tools: []store.MCPTool{{Name: "formula_hint", InputSchema: map[string]any{"type": "object", "properties": map[string]any{"topic": map[string]any{"type": "string"}}, "required": []any{"topic"}}}}}}
	server := &Server{qa: model, mcp: s}
	out := askContext{Active: skill.Active{Enabled: true, ToolRefs: []string{"formula_hint@test"}}}
	server.planTools(t.Context(), auth.Claims{ClassID: 1, UserID: 1}, "q", toolSession{ID: "test", Turn: 42}, &out)
	if model.rounds != 2 || !model.receivedResult || executions != 3 || len(s.calls) != 4 {
		t.Fatalf("rounds=%d result=%v executions=%d calls=%v", model.rounds, model.receivedResult, executions, s.calls)
	}
	want := []string{"ok", "ok", "error", "denied"}
	for i, c := range s.calls {
		if c.ConversationID != "test" || c.TurnID != 42 || c.Round != i/2+1 || c.Result != want[i] || out.ToolCalls[i].Result != want[i] {
			t.Fatalf("MC6.2/MC6.3 log %+v", c)
		}
	}
}
