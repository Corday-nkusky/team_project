package store

import (
	"context"
	"database/sql"
	"errors"
)

type GradeWork struct {
	Task, Token, Question, Excerpt, Rubric, Answer string
	ClassID, Submission, Student                   int64
	Attempts                                       int
}

func (s *Store) ClaimGrade(ctx context.Context) (GradeWork, bool, error) {
	var g GradeWork
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return g, false, e
	}
	defer tx.Rollback()
	e = tx.QueryRowContext(ctx, `SELECT task_id,class_id,submission_id,attempts FROM practice_grading_jobs
 WHERE (status='pending' AND run_at<=NOW(3)) OR (status='running' AND lease_until<NOW(3))
 ORDER BY run_at,task_id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&g.Task, &g.ClassID, &g.Submission, &g.Attempts)
	if errors.Is(e, sql.ErrNoRows) {
		return g, false, nil
	}
	if e != nil {
		return g, false, e
	}
	g.Token = newTaskID()
	g.Attempts++
	_, e = tx.ExecContext(ctx, `UPDATE practice_grading_jobs SET status='running',attempts=?,lease_token=?,lease_until=DATE_ADD(NOW(3),INTERVAL 3 MINUTE) WHERE class_id=? AND task_id=?`, g.Attempts, g.Token, g.ClassID, g.Task)
	if e != nil {
		return g, false, e
	}
	e = tx.QueryRowContext(ctx, `SELECT p.question,p.excerpt,p.rubric,s.answer,s.student_id FROM practice_submissions s
 JOIN practices p ON p.class_id=s.class_id AND p.id=s.practice_id WHERE s.class_id=? AND s.id=?`, g.ClassID, g.Submission).Scan(&g.Question, &g.Excerpt, &g.Rubric, &g.Answer, &g.Student)
	if e != nil {
		return g, false, e
	}
	return g, true, tx.Commit()
}
func (s *Store) FinishGrade(ctx context.Context, g GradeWork, state string, score *int, evidence, concept, skill string, elapsed int64) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	res, e := tx.ExecContext(ctx, `UPDATE practice_grading_jobs SET status=?,lease_until=NULL,lease_token=NULL,run_at=DATE_ADD(NOW(3),INTERVAL 2 SECOND)
 WHERE class_id=? AND task_id=? AND lease_token=? AND status='running' AND lease_until>=NOW(3)`, state, g.ClassID, g.Task, g.Token)
	if e != nil {
		return e
	}
	n, e := res.RowsAffected()
	if e != nil {
		return e
	}
	if n != 1 {
		return ErrPracticeConflict
	}
	if state == "succeeded" {
		_, e = tx.ExecContext(ctx, `UPDATE practice_submissions SET machine_score=?,evidence=?,concept=? WHERE class_id=? AND id=?`, score, evidence, concept, g.ClassID, g.Submission)
		if e != nil {
			return e
		}
	}
	result := "ok"
	if state == "failed" || state == "pending" {
		result = "fail"
	} else if state == "skipped" {
		result = "skipped"
	}
	_, e = tx.ExecContext(ctx, `INSERT INTO audit_logs(class_id,actor_id,actor_name,action,result,skill_name,object_type,object_id,duration_ms,usage_count)
 SELECT ?,id,display_name,'practice_grade',?,?,'submission',?,?,1 FROM users WHERE class_id=? AND id=?`, g.ClassID, result, skill, g.Submission, elapsed, g.ClassID, g.Student)
	if e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Store) ActivitySkill(ctx context.Context, classID int64, kind string) (Skill, error) {
	return scanSkill(s.DB.QueryRowContext(ctx, `SELECT id,class_id,owner_id,name,kind,enabled,instruction,applies_when,tool_refs,version,
 DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT(updated_at,'%Y-%m-%dT%H:%i:%sZ')
 FROM skills WHERE class_id=? AND kind=? AND enabled=1 ORDER BY id LIMIT 1`, classID, kind))
}
