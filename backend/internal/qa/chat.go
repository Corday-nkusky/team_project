package qa

import (
	"context"
	"github.com/Corday-nkusky/team_project/backend/internal/llm"
)

type Message = llm.Message
type Tool = llm.Tool
type Function = llm.Function
type ToolCall = llm.ToolCall
type FunctionCall = llm.FunctionCall

func (s *Service) DecideTools(ctx context.Context, m []Message, t []Tool) ([]ToolCall, error) {
	return s.llm.DecideTools(ctx, m, t)
}
func (s *Service) StreamMessages(ctx context.Context, m []Message) (<-chan StreamEvent, error) {
	return s.llm.StreamMessages(ctx, m)
}
