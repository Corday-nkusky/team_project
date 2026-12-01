package httpapi

import (
	"context"
	"errors"
	"github.com/Corday-nkusky/team_project/backend/internal/auth"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

func practiceErr(w http.ResponseWriter, r *http.Request, e error) {
	switch {
	case errors.Is(e, store.ErrNotFound):
		writeErr(w, 404, "not_found", "记录不存在")
	case errors.Is(e, store.ErrInvalidPractice):
		writeErr(w, 400, "invalid_source", "请核对就绪讲义、原文位置和截止时间")
	case errors.Is(e, store.ErrPracticeConflict):
		writeErr(w, 409, "conflict", "已截止、内容冲突或版本已更新，请刷新记录")
	default:
		logServerError(r, "practice", e)
		writeErr(w, 503, "unavailable", "作业服务暂不可用")
	}
}
func validText(s string, max int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= max
}
func (s *Server) handlePublishPractice(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	var p store.Practice
	if e := decodeJSON(r, &p); e != nil {
		writeDecodeErr(w, e, "题目格式无效")
		return
	}
	if p.MaterialID <= 0 || !validText(p.Excerpt, 4000) || !validText(p.Question, 2000) || !validText(p.Rubric, 2000) {
		writeErr(w, 400, "bad_request", "请选择原文并填写题目、评分要点和截止时间")
		return
	}
	id, e := s.st.PublishPractice(r.Context(), c.ClassID, c.UserID, p)
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	p.ID = id
	writeJSON(w, 201, p)
}
func (s *Server) handlePractices(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	var id int64
	if r.PathValue("id") != "" {
		var ok bool
		id, ok = apiID(w, r)
		if !ok {
			return
		}
	}
	before, ok := pageBefore(w, r)
	if !ok {
		return
	}
	items, e := s.st.Practices(r.Context(), c.ClassID, c.Role == "teacher", id, before)
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	if id > 0 {
		if len(items) == 0 {
			practiceErr(w, r, store.ErrNotFound)
			return
		}
		writeJSON(w, 200, items[0])
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}
func studentOnly(w http.ResponseWriter, c auth.Claims) bool {
	if c.Role == "student" {
		return true
	}
	writeErr(w, 403, "forbidden", "此操作需要学生身份")
	return false
}
func (s *Server) handleSubmitPractice(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	if !studentOnly(w, c) {
		return
	}
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	var in struct {
		Answer string `json:"answer"`
	}
	if e := decodeJSON(r, &in); e != nil {
		writeDecodeErr(w, e, "原答格式无效")
		return
	}
	if !validText(in.Answer, 8000) {
		writeErr(w, 400, "bad_request", "请提交 1–8000 字原答")
		return
	}
	sid, job, e := s.st.SubmitPractice(r.Context(), c.ClassID, c.UserID, id, strings.TrimSpace(in.Answer))
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	writeJSON(w, 202, map[string]any{"submission_id": sid, "task_id": job, "status_url": "/api/practice-jobs/" + job})
}
func (s *Server) handleSubmissions(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	before, ok := pageBefore(w, r)
	if !ok {
		return
	}
	var practice, id int64
	var wrong bool
	task := r.PathValue("task_id")
	teacher := c.Role == "teacher"
	if task != "" && len(task) != 32 {
		writeErr(w, 400, "bad_request", "任务标识无效")
		return
	}
	switch {
	case strings.HasPrefix(r.URL.Path, "/api/practice-submissions/"):
		id, ok = apiID(w, r)
	case strings.HasPrefix(r.URL.Path, "/api/practices/"):
		practice, ok = apiID(w, r)
		if !ok {
			return
		}
		items, e := s.st.Practices(r.Context(), c.ClassID, teacher, practice, 0)
		if e != nil {
			practiceErr(w, r, e)
			return
		}
		if len(items) == 0 {
			practiceErr(w, r, store.ErrNotFound)
			return
		}
	case strings.HasPrefix(r.URL.Path, "/api/me/"):
		teacher = false
		if value := r.URL.Query().Get("needs_correction"); value != "" {
			var e error
			wrong, e = strconv.ParseBool(value)
			if e != nil {
				writeErr(w, 400, "bad_request", "订正筛选无效")
				return
			}
		}
	}
	if !ok {
		return
	}
	items, e := s.st.Submissions(r.Context(), c.ClassID, c.UserID, teacher, practice, id, task, wrong, before)
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	if id > 0 || task != "" {
		if len(items) == 0 {
			practiceErr(w, r, store.ErrNotFound)
			return
		}
		if task != "" {
			writeJSON(w, 200, map[string]any{"task_id": task, "status": items[0].Status, "submission_id": items[0].ID})
			return
		}
		writeJSON(w, 200, items[0])
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}
func (s *Server) handleScore(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	var in struct {
		Score   *int `json:"score"`
		Version *int `json:"version"`
	}
	if e := decodeJSON(r, &in); e != nil {
		writeDecodeErr(w, e, "改分格式无效")
		return
	}
	if in.Score == nil || *in.Score < 0 || *in.Score > 10 || in.Version == nil || *in.Version < 0 {
		writeErr(w, 400, "bad_request", "请输入 0–10 的整数成绩和复核版本")
		return
	}
	if e := s.st.Score(r.Context(), c.ClassID, c.UserID, id, c.Name, *in.Version, *in.Score); e != nil {
		practiceErr(w, r, e)
		return
	}
	writeJSON(w, 200, map[string]any{"score": *in.Score, "version": *in.Version + 1})
}
func (s *Server) handleCorrect(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	if !studentOnly(w, c) {
		return
	}
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	var in struct {
		Text string `json:"correction"`
	}
	if e := decodeJSON(r, &in); e != nil {
		writeDecodeErr(w, e, "订正格式无效")
		return
	}
	if !validText(in.Text, 8000) {
		writeErr(w, 400, "bad_request", "请填写订正内容")
		return
	}
	if e := s.st.Correct(r.Context(), c.ClassID, c.UserID, id, strings.TrimSpace(in.Text)); e != nil {
		practiceErr(w, r, e)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}
func (s *Server) handlePracticeHint(w http.ResponseWriter, r *http.Request) {
	c, _ := claimsFrom(r.Context())
	if !studentOnly(w, c) {
		return
	}
	id, ok := apiID(w, r)
	if !ok {
		return
	}
	items, e := s.st.Submissions(r.Context(), c.ClassID, c.UserID, false, 0, id, "", false, 0)
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	if len(items) == 0 {
		practiceErr(w, r, store.ErrNotFound)
		return
	}
	sub := items[0]
	if sub.Effective == nil || *sub.Effective >= 10 {
		practiceErr(w, r, store.ErrPracticeConflict)
		return
	}
	ps, e := s.st.Practices(r.Context(), c.ClassID, false, sub.PracticeID, 0)
	if e != nil {
		practiceErr(w, r, e)
		return
	}
	if len(ps) == 0 {
		practiceErr(w, r, store.ErrNotFound)
		return
	}
	p := ps[0]
	text := "回到出题原文，你能指出原答中哪一步需要补充依据吗？"
	start := time.Now()
	used := false
	kind := "mistake_hint"
	sk, e := s.st.ActivitySkill(r.Context(), c.ClassID, kind)
	if e != nil && !errors.Is(e, store.ErrNotFound) {
		practiceErr(w, r, e)
		return
	}
	result := "skipped"
	if e == nil && s.qa.LLMEnabled() {
		result = "error"
		kind += ":v" + strconv.Itoa(sk.Version)
		if svc, ok := s.qa.(interface {
			PracticeHint(context.Context, string, string, string, string, string) (string, bool)
		}); ok {
			if t, valid := svc.PracticeHint(r.Context(), sk.Instruction, p.Question, sub.Answer, p.Excerpt, sub.Concept); valid {
				text = t
				used = true
			}
		}
	}
	if used {
		result = "ok"
	}
	if e = s.st.WriteAuditEvent(r.Context(), store.AuditEvent{ClassID: &c.ClassID, ActorID: &c.UserID, ActorName: c.Name, Action: "mistake_hint", Result: result, SkillName: kind, UsageCount: 1, DurationMS: time.Since(start).Milliseconds(), ObjectType: "submission", ObjectID: strconv.FormatInt(id, 10)}); e != nil {
		logServerError(r, "hint_audit", e)
	}
	writeJSON(w, 200, map[string]any{"hint": text, "concept": sub.Concept, "model_used": used, "material_id": p.MaterialID, "char_start": p.Start, "excerpt": p.Excerpt})
}
