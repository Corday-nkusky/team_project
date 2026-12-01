package httpapi

import (
	"context"
	"errors"
	"github.com/Corday-nkusky/team_project/backend/internal/qa"
	"net/http"
	"strings"
	"unicode/utf8"
)

type materialSearch interface {
	Search(context.Context, int64, string, string, []int64, bool) ([]qa.Citation, qa.VectorStatus, error)
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Query string `json:"query"`
		Mode  string `json:"mode"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeDecodeErr(w, err, "检索请求不合法")
		return
	}
	req.Query = strings.TrimSpace(req.Query)
	if req.Mode == "" {
		req.Mode = "hybrid"
	}
	if req.Query == "" || utf8.RuneCountInString(req.Query) > 4000 || (req.Mode != "keyword" && req.Mode != "vector" && req.Mode != "hybrid") {
		writeErr(w, 400, "bad_request", "请输入查询内容并选择有效的检索方式")
		return
	}
	c, _ := claimsFrom(r.Context())
	service, ok := s.qa.(materialSearch)
	if !ok {
		writeErr(w, 503, "unavailable", "检索暂不可用")
		return
	}
	hits, status, err := service.Search(r.Context(), c.ClassID, req.Query, req.Mode, nil, true)
	if errors.Is(err, qa.ErrVectorUnavailable) {
		writeErr(w, 503, "vector_unavailable", "向量检索暂不可用，请尝试关键字检索")
		return
	}
	if err != nil {
		logServerError(r, "material_search", err)
		writeErr(w, 503, "unavailable", "检索暂不可用")
		return
	}
	writeJSON(w, 200, map[string]any{"mode": req.Mode, "hits": hits, "vector_retrieval": status})
}
