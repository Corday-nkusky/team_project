package httpapi

import (
	"errors"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"
)

func apiID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, 400, "bad_request", "标识不合法")
		return 0, false
	}
	return id, true
}

func (s *Server) handleAgents(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	student := c.Role != "teacher"
	agents, err := s.st.Agents(r.Context(), c.ClassID, student)
	if err != nil {
		logServerError(r, "agents", err)
		writeErr(w, 503, "unavailable", "读取助手失败")
		return
	}
	if student {
		items := make([]map[string]any, 0, len(agents))
		for _, a := range agents {
			items = append(items, map[string]any{"id": a.ID, "name": a.Name})
		}
		writeJSON(w, 200, map[string]any{"items": items})
		return
	}
	writeJSON(w, 200, map[string]any{"items": agents})
}

func (s *Server) handleSaveAgent(w http.ResponseWriter, r *http.Request) {
	var id int64
	if r.Method == http.MethodPatch {
		var ok bool
		id, ok = apiID(w, r)
		if !ok {
			return
		}
	}
	var in store.AgentChange
	if err := decodeJSON(r, &in); err != nil {
		writeDecodeErr(w, err, "配置无效")
		return
	}
	if in.Name != nil {
		*in.Name = strings.TrimSpace(*in.Name)
	}
	if (id == 0 && in.Name == nil) || (in.Name != nil && (*in.Name == "" || utf8.RuneCountInString(*in.Name) > 64)) || (in.Role != nil && utf8.RuneCountInString(*in.Role) > 4000) {
		writeErr(w, 400, "bad_request", "助手名称必须为 1–64 字，角色提示词最多 4000 字")
		return
	}
	for _, ids := range []*[]int64{in.Materials, in.Skills} {
		if ids == nil {
			continue
		}
		seen := map[int64]bool{}
		if len(*ids) > 500 {
			writeErr(w, 400, "bad_request", "绑定条目过多")
			return
		}
		for _, v := range *ids {
			if v <= 0 || seen[v] {
				writeErr(w, 400, "bad_request", "绑定标识无效或重复")
				return
			}
			seen[v] = true
		}
	}
	c, _ := claimsFrom(r.Context())
	a, err := s.st.SaveAgent(r.Context(), c.ClassID, id, in)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, 404, "not_found", "助手或绑定对象不存在")
		return
	}
	if err != nil {
		logServerError(r, "save_agent", err)
		writeErr(w, 503, "unavailable", "保存助手失败")
		return
	}
	status := http.StatusOK
	if id == 0 {
		status = http.StatusCreated
	}
	writeJSON(w, status, a)
}
