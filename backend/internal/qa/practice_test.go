package qa

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/Corday-nkusky/team_project/backend/internal/llm"
)

func TestGradeRequiresBoundedScoreAndExactQuote(t *testing.T) {
	source := "使用前校准三次"
	for _, raw := range []string{`{"score":11,"evidence":"校准"}`, `{"score":2,"evidence":"未出现"}`, `{"score":2.5,"evidence":"校准"}`, `{}`} {
		if _, _, _, ok := parseGrade(raw, source); ok {
			t.Fatal("MP3.2 accepted invalid grade", raw)
		}
	}
	n, q, c, ok := parseGrade(`{"score":0,"evidence":"校准三次","concept":"校准"}`, source)
	if !ok || n != 0 || q != "校准三次" || c != "校准" {
		t.Fatal("valid zero score")
	}
}

func TestPracticeHintRetriesMalformedTextAndKeepsOnlyQuestion(t *testing.T) {
	var count atomic.Int32
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		text := "只给出了说明。"
		if count.Add(1) == 2 {
			text = "学习提示。\n**“你能找出校准前缺少的步骤吗？”**\n多余解释。"
		}
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": text}}}})
	}))
	defer gateway.Close()
	s := Service{llm: llm.New(gateway.URL, "fixture", "chat", "embed")}
	hint, ok := s.PracticeHint(context.Background(), "引导", "怎样校准？", "读数", "应先校准", "")
	if !ok || hint != "你能找出校准前缺少的步骤吗？" || count.Load() != 2 {
		t.Fatalf("hint=%q, used=%v, requests=%d", hint, ok, count.Load())
	}
	for _, invalid := range []string{"没有问题", "？", strings.Repeat("长", 180) + "？"} {
		if hintQuestion(invalid) != "" {
			t.Fatal("MP4.1 invalid question")
		}
	}
}
