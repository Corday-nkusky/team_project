package retrieval

import "testing"

func TestOffsetsUseOriginalUnicodeText(t *testing.T) {
	src := "# 标题\r\n\r\n🧭同一段文字。\r\n\r\n🧭同一段文字。\n尾部。"
	chunks := SplitDocument("测试", src, 9, 3)
	if len(chunks) < 2 {
		t.Fatal("expected overlapping chunks")
	}
	for _, c := range chunks {
		if c.Start < 0 || c.End > len([]rune(src)) || string([]rune(src)[c.Start:c.End]) != c.Text {
			t.Fatalf("range %d..%d: %q", c.Start, c.End, c.Text)
		}
	}
}
