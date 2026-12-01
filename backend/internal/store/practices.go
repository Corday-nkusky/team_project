package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

var ErrInvalidPractice = errors.New("题目来源或截止时间无效")
var ErrPracticeConflict = errors.New("作业已截止、版本已变更或已提交不同内容")

type Practice struct {
	ID         int64     `json:"id"`
	MaterialID int64     `json:"material_id"`
	Start      int       `json:"char_start"`
	Excerpt    string    `json:"excerpt"`
	Question   string    `json:"question"`
	Rubric     string    `json:"rubric,omitempty"`
	Deadline   time.Time `json:"deadline"`
}
type Submission struct {
	ID         int64  `json:"id"`
	PracticeID int64  `json:"practice_id"`
	StudentID  int64  `json:"student_id"`
	Student    string `json:"student"`
	Answer     string `json:"answer"`
	Machine    *int   `json:"machine_score"`
	Teacher    *int   `json:"teacher_score"`
	Effective  *int   `json:"score"`
	Version    int    `json:"version"`
	Evidence   string `json:"evidence"`
	Concept    string `json:"concept"`
	Correction string `json:"correction"`
	Task       string `json:"task_id"`
	Status     string `json:"status"`
}

func (s *Store) PublishPractice(ctx context.Context, classID, userID int64, p Practice) (int64, error) {
	m, err := s.GetMaterial(ctx, p.MaterialID, classID)
	if err != nil {
		return 0, err
	}
	chars := []rune(m.Content)
	end := p.Start + len([]rune(p.Excerpt))
	if m.IndexStatus != "ready" || p.Start < 0 || end < p.Start || end > len(chars) || string(chars[p.Start:end]) != p.Excerpt || !p.Deadline.After(time.Now()) {
		return 0, ErrInvalidPractice
	}
	res, err := s.DB.ExecContext(ctx, `INSERT INTO practices(class_id,teacher_id,material_id,char_start,excerpt,question,rubric,deadline)
 VALUES(?,?,?,?,?,?,?,?)`, classID, userID, p.MaterialID, p.Start, p.Excerpt, p.Question, p.Rubric, p.Deadline.UTC())
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}
func (s *Store) Practices(ctx context.Context, classID int64, teacher bool, id, before int64) ([]Practice, error) {
	rows, e := s.DB.QueryContext(ctx, `SELECT id,material_id,char_start,excerpt,question,IF(?,rubric,''),deadline FROM practices
 WHERE class_id=? AND (?=0 OR id=?) AND (?=0 OR id<?) ORDER BY id DESC LIMIT 50`, teacher, classID, id, id, before, before)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Practice{}
	for rows.Next() {
		var p Practice
		if e = rows.Scan(&p.ID, &p.MaterialID, &p.Start, &p.Excerpt, &p.Question, &p.Rubric, &p.Deadline); e != nil {
			return nil, e
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SubmitPractice(ctx context.Context, classID, userID, id int64, answer string) (int64, string, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return 0, "", e
	}
	defer tx.Rollback()
	var open bool
	e = tx.QueryRowContext(ctx, `SELECT deadline>UTC_TIMESTAMP(3) FROM practices WHERE class_id=? AND id=? FOR UPDATE`, classID, id).Scan(&open)
	if errors.Is(e, sql.ErrNoRows) {
		e = ErrNotFound
	}
	if e != nil {
		return 0, "", e
	}
	var sid int64
	var previous, task string
	e = tx.QueryRowContext(ctx, `SELECT s.id,s.answer,j.task_id FROM practice_submissions s JOIN practice_grading_jobs j ON j.class_id=s.class_id AND j.submission_id=s.id WHERE s.class_id=? AND s.practice_id=? AND s.student_id=?`, classID, id, userID).Scan(&sid, &previous, &task)
	if e == nil {
		if answer != previous {
			return 0, "", ErrPracticeConflict
		}
		return sid, task, tx.Commit()
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return 0, "", e
	}
	if !open {
		return 0, "", ErrPracticeConflict
	}
	res, e := tx.ExecContext(ctx, `INSERT INTO practice_submissions(class_id,practice_id,student_id,answer) VALUES(?,?,?,?)`, classID, id, userID, answer)
	if e != nil {
		return 0, "", e
	}
	sid, e = res.LastInsertId()
	if e != nil {
		return 0, "", e
	}
	task = newTaskID()
	_, e = tx.ExecContext(ctx, `INSERT INTO practice_grading_jobs(task_id,class_id,submission_id) VALUES(?,?,?)`, task, classID, sid)
	if e != nil {
		return 0, "", e
	}
	_, e = tx.ExecContext(ctx, `INSERT INTO audit_logs(class_id,actor_id,actor_name,action,result,object_type,object_id,usage_count)
 SELECT class_id,id,display_name,'submit_practice','ok','submission',?,1 FROM users WHERE class_id=? AND id=?`, sid, classID, userID)
	if e != nil {
		return 0, "", e
	}
	return sid, task, tx.Commit()
}

func (s *Store) Submissions(ctx context.Context, classID, userID int64, teacher bool, practice, id int64, job string, wrong bool, before int64) ([]Submission, error) {
	rows, e := s.DB.QueryContext(ctx, `SELECT s.id,s.practice_id,s.student_id,u.display_name,s.answer,s.machine_score,s.teacher_score,s.version,
 COALESCE(s.evidence,''),s.concept,COALESCE(s.correction,''),j.task_id,j.status FROM practice_submissions s
 JOIN practice_grading_jobs j ON j.class_id=s.class_id AND j.submission_id=s.id JOIN users u ON u.class_id=s.class_id AND u.id=s.student_id
 WHERE s.class_id=? AND (? OR s.student_id=?) AND (?=0 OR s.practice_id=?) AND (?=0 OR s.id=?) AND (?='' OR j.task_id=?)
 AND (NOT ? OR COALESCE(s.teacher_score,s.machine_score)<10) AND (?=0 OR s.id<?) ORDER BY s.id DESC LIMIT 50`, classID, teacher, userID, practice, practice, id, id, job, job, wrong, before, before)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Submission{}
	for rows.Next() {
		var v Submission
		if e = rows.Scan(&v.ID, &v.PracticeID, &v.StudentID, &v.Student, &v.Answer, &v.Machine, &v.Teacher, &v.Version, &v.Evidence, &v.Concept, &v.Correction, &v.Task, &v.Status); e != nil {
			return nil, e
		}
		v.Effective = v.Teacher
		if v.Effective == nil {
			v.Effective = v.Machine
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s *Store) Score(ctx context.Context, classID, actorID, id int64, actor string, version, score int) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var cur int
	e = tx.QueryRowContext(ctx, `SELECT version FROM practice_submissions WHERE class_id=? AND id=? FOR UPDATE`, classID, id).Scan(&cur)
	if errors.Is(e, sql.ErrNoRows) {
		return ErrNotFound
	}
	if e != nil {
		return e
	}
	if cur != version {
		return ErrPracticeConflict
	}
	_, e = tx.ExecContext(ctx, `UPDATE practice_submissions SET teacher_score=?,version=version+1 WHERE class_id=? AND id=?`, score, classID, id)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, `INSERT INTO audit_logs(class_id,actor_id,actor_name,action,result,object_type,object_id,detail) VALUES(?,?,?,'grade_review','ok','submission',?,?)`, classID, actorID, actor, id, fmt.Sprintf("教师复核 v%d，%d 分", cur+1, score))
	if e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Store) Correct(ctx context.Context, classID, userID, id int64, text string) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var old sql.NullString
	var score sql.NullInt64
	e = tx.QueryRowContext(ctx, `SELECT correction,COALESCE(teacher_score,machine_score) FROM practice_submissions WHERE class_id=? AND student_id=? AND id=? FOR UPDATE`, classID, userID, id).Scan(&old, &score)
	if errors.Is(e, sql.ErrNoRows) {
		return ErrNotFound
	}
	if e != nil {
		return e
	}
	if old.Valid {
		if old.String == text {
			return tx.Commit()
		}
		return ErrPracticeConflict
	}
	if !score.Valid || score.Int64 >= 10 {
		return ErrPracticeConflict
	}
	_, e = tx.ExecContext(ctx, `UPDATE practice_submissions SET correction=? WHERE class_id=? AND student_id=? AND id=?`, text, classID, userID, id)
	if e != nil {
		return e
	}
	return tx.Commit()
}
