package llm

import (
	"context"
	"encoding/json"
	"errors"
)

func (c *Client) Complete(ctx context.Context, system, user string) (string, error) {
	if !c.Enabled() {
		return "", ErrDisabled
	}
	raw, e := c.post(ctx, "/chat/completions", map[string]any{"model": c.chatModel, "stream": false, "messages": []Message{{Role: "system", Content: system}, {Role: "user", Content: user}}})
	if e != nil {
		return "", e
	}
	var out struct {
		Choices []struct {
			Message Message `json:"message"`
		} `json:"choices"`
	}
	if e = json.Unmarshal(raw, &out); e != nil {
		return "", e
	}
	if len(out.Choices) == 0 {
		return "", errors.New("模型未返回回答")
	}
	return out.Choices[0].Message.Content, nil
}
