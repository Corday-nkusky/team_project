package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

type Function struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}
type Tool struct {
	Type     string   `json:"type"`
	Function Function `json:"function"`
}
type FunctionCall struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}
type ToolCall struct {
	ID       string       `json:"id"`
	Type     string       `json:"type"`
	Function FunctionCall `json:"function"`
}
type Message struct {
	Role       string     `json:"role"`
	Content    string     `json:"content"`
	ToolCalls  []ToolCall `json:"tool_calls,omitempty"`
	ToolCallID string     `json:"tool_call_id,omitempty"`
}

func (c *Client) DecideTools(ctx context.Context, messages []Message, tools []Tool) ([]ToolCall, error) {
	if !c.Enabled() {
		return nil, ErrDisabled
	}
	catalog, err := json.Marshal(tools)
	if err != nil {
		return nil, err
	}
	planner := append([]Message{}, messages...)
	instruction := "你是本轮工具调度员，只为最后提出的问题选择工具，不回答题目。普通查讲义、无需计算时选择零个。当用户要求使用已列出的工具且适用时，请进行一次实际调用并填写正确类型的参数。当前轮已有足够工具结果即停止。优先返回原生 tool_calls。若不支持原生调用，只输出 JSON 对象 {\"calls\":[{\"name\":\"工具名\",\"arguments\":{}}]}，零次为 {\"calls\":[]}。可选工具声明如下：" + string(catalog)
	if len(planner) > 0 && planner[0].Role == "system" {
		planner[0].Content += "\n" + instruction
	}
	payload := map[string]any{"model": c.chatModel, "stream": false, "messages": planner, "tools": tools, "tool_choice": "auto"}
	raw, err := c.post(ctx, "/chat/completions", payload)
	if errors.Is(err, ErrRateLimited) {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
		raw, err = c.post(ctx, "/chat/completions", payload)
	}
	if err != nil {
		return nil, err
	}
	var out struct {
		Choices []struct {
			Message Message `json:"message"`
		} `json:"choices"`
	}
	if err = json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if len(out.Choices) == 0 {
		return nil, errors.New("网关未返回工具决策")
	}
	choice := out.Choices[0].Message
	if len(choice.ToolCalls) > 0 {
		return choice.ToolCalls, nil
	}
	contents := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(choice.Content), "```json"), "```"), "```"))
	var selection struct {
		Calls *[]struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		} `json:"calls"`
	}
	if json.Unmarshal([]byte(contents), &selection) == nil && selection.Calls != nil {
		result := []ToolCall{}
		for i, call := range *selection.Calls {
			result = append(result, ToolCall{ID: fmt.Sprintf("call_%d_%d", len(messages), i), Type: "function", Function: FunctionCall{Name: call.Name, Arguments: string(call.Arguments)}})
		}
		return result, nil
	}
	return nil, nil
}
