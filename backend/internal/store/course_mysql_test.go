//go:build mysqlintegration

package store_test

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	schema "github.com/Corday-nkusky/team_project/backend/internal/db"
	"github.com/Corday-nkusky/team_project/backend/internal/store"
)

// The caller creates an isolated migrated database, so failure injection cannot touch a live class.
func checkCourseTransactions(t *testing.T, ctx context.Context, db *sql.DB, class, user, material int64) {
	t.Helper()
	s := store.New(db)
	run := func(q string, args ...any) {
		t.Helper()
		if _, err := db.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	run("INSERT INTO chunks(class_id,material_id,seq,text) VALUES(?,?,0,'old')", class, material)
	must(schema.Migrate(ctx, db))
	must(schema.Migrate(ctx, db))
	var backfills int
	must(db.QueryRowContext(ctx, "SELECT COUNT(*) FROM index_tasks WHERE class_id=? AND material_id=? AND request_id='chunk-range-upgrade'", class, material).Scan(&backfills))
	if backfills != 1 {
		t.Fatal("KS1.1 old chunk migration enqueued", backfills)
	}
	run("ALTER TABLE material_files ADD CONSTRAINT reject_original CHECK (filename <> 'rejected.pdf')")
	_, _, errOriginal := s.CreateMaterialWithOriginal(ctx, class, user, "rollback-original", "checksum", "file-rollback", &store.MaterialFile{Name: "rejected.pdf", MediaType: "application/pdf", Bytes: []byte("fixture")})
	if errOriginal == nil {
		t.Fatal("MR3.3 expected file insertion failure")
	}
	var remnants int
	must(db.QueryRowContext(ctx, `SELECT (SELECT COUNT(*) FROM materials WHERE class_id=? AND title='rollback-original')+
  (SELECT COUNT(*) FROM material_files WHERE class_id=? AND filename='rejected.pdf')+
  (SELECT COUNT(*) FROM index_tasks WHERE class_id=? AND request_id='file-rollback')`, class, class, class).Scan(&remnants))
	if remnants != 0 {
		t.Fatal("MR3.3 partial file upload", remnants)
	}
	run("ALTER TABLE material_files DROP CHECK reject_original")
	run("UPDATE materials SET index_status='ready' WHERE class_id=? AND id=?", class, material)
	student, err := db.ExecContext(ctx, "INSERT INTO users(username,password_hash,role,class_id,display_name) VALUES('course_student','','student',?,'Student')", class)
	must(err)
	uid, err := student.LastInsertId()
	must(err)
	p := store.Practice{MaterialID: material, Excerpt: "test material", Question: "Q?", Rubric: "R", Deadline: time.Now().UTC().Add(time.Hour)}
	pid, err := s.PublishPractice(ctx, class, user, p)
	must(err)
	run("ALTER TABLE practice_grading_jobs ADD CONSTRAINT reject_test_job CHECK (status <> 'pending')")
	if _, _, err := s.SubmitPractice(ctx, class, uid, pid, "original"); err == nil {
		t.Fatal("MP2.2 expected rejected job")
	}
	var n int
	must(db.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_submissions WHERE class_id=?", class).Scan(&n))
	if n != 0 {
		t.Fatal("partial submission")
	}
	run("ALTER TABLE practice_grading_jobs DROP CHECK reject_test_job")
	sid, job, err := s.SubmitPractice(ctx, class, uid, pid, "original")
	must(err)
	run("UPDATE practices SET deadline=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE class_id=? AND id=?", class, pid)
	replay, original, err := s.SubmitPractice(ctx, class, uid, pid, "original")
	must(err)
	if sid != replay || job != original {
		t.Fatal("MP2.2 accepted receipt changed")
	}
	if _, _, err = s.SubmitPractice(ctx, class, user, pid, "first after deadline"); !errors.Is(err, store.ErrPracticeConflict) {
		t.Fatal("MP2.2 late first submission", err)
	}
	hidden, err := s.Submissions(ctx, class, user, false, 0, sid, job, false, 0)
	must(err)
	if len(hidden) != 0 {
		t.Fatal("MP2.3 other member read answer")
	}
	first, ok, err := s.ClaimGrade(ctx)
	must(err)
	if !ok {
		t.Fatal("MP3 no job")
	}
	run("UPDATE practice_grading_jobs SET lease_until=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE task_id=?", job)
	second, ok, err := s.ClaimGrade(ctx)
	must(err)
	if !ok || first.Token == second.Token {
		t.Fatal("MP3.2 no new lease")
	}
	score := 4
	if err = s.FinishGrade(ctx, first, "succeeded", &score, "test", "test", "practice_grade", 1); !errors.Is(err, store.ErrPracticeConflict) {
		t.Fatal("stale grade", err)
	}
	must(s.Score(ctx, class, user, sid, "reviewer", 0, 8))
	must(s.FinishGrade(ctx, second, "succeeded", &score, "test", "test", "practice_grade", 1))
	subs, err := s.Submissions(ctx, class, uid, false, 0, sid, "", false, 0)
	must(err)
	if len(subs) != 1 || *subs[0].Effective != 8 || *subs[0].Machine != 4 {
		t.Fatal("MP3.1 teacher score lost")
	}
	name := "test-agent"
	a, err := s.SaveAgent(ctx, class, 0, store.AgentChange{Name: &name})
	must(err)
	thread, err := s.CreateThread(ctx, class, uid, a.ID)
	must(err)
	_, firstTurn, err := s.BeginTurn(ctx, class, uid, thread.ID, "key", "q")
	must(err)
	if _, _, err = s.BeginTurn(ctx, class, uid, thread.ID, "another", "different"); !errors.Is(err, store.ErrTurnConflict) {
		t.Fatal("H4.4 competing send", err)
	}
	must(s.AbortTurn(ctx, class, thread.ID, firstTurn))
	_, again, err := s.BeginTurn(ctx, class, uid, thread.ID, "key", "q")
	must(err)
	firstTurn.Answer = "stale"
	firstTurn.Meta = []byte("{}")
	if err = s.FinishTurn(ctx, class, uid, thread.ID, firstTurn, "stale"); !errors.Is(err, store.ErrTurnConflict) {
		t.Fatal("H4.4 stale response", err)
	}
	again.Answer = "complete"
	again.Meta = []byte("{}")
	must(s.FinishTurn(ctx, class, uid, thread.ID, again, "q"))
	turns, err := s.Turns(ctx, class, uid, thread.ID, 0, 10)
	must(err)
	if len(turns) != 1 || turns[0].Answer != "complete" {
		t.Fatal("H4.4 history")
	}
	must(s.SetCredentialKey(strings.Repeat("k", 32)))
	run("INSERT INTO mcp_servers(class_id,owner_id,name,base_url,auth_token,token_configured) VALUES(?,?,'legacy','http://mcp-server:8090','migration-dummy',1)", class, user)
	must(s.UpgradeCredentials(ctx))
	must(s.UpgradeCredentials(ctx))
	var raw string
	var blob []byte
	var server int64
	must(db.QueryRowContext(ctx, "SELECT id,auth_token,sealed_token FROM mcp_servers WHERE class_id=? AND name='legacy'", class).Scan(&server, &raw, &blob))
	recovered, err := s.GetMCPAuthToken(ctx, class, server)
	must(err)
	if raw != "" || len(blob) == 0 || strings.Contains(string(blob), "migration-dummy") || recovered != "migration-dummy" {
		t.Fatal("CD2.2 credential migration")
	}
	_, err = s.UpsertMCPServer(ctx, store.MCPServer{ClassID: class, OwnerID: user, Name: "legacy", BaseURL: "https://other.example"})
	must(err)
	recovered, err = s.GetMCPAuthToken(ctx, class, server)
	must(err)
	if recovered != "" {
		t.Fatal("credential reused for changed destination")
	}
}
