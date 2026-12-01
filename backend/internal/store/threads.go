package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
)

var ErrTurnConflict = errors.New("会话正在生成或消息标识冲突")
var ErrAgentDisabled = errors.New("助手已停用")

type Thread struct {
	ID        int64  `json:"id"`
	AgentID   int64  `json:"agent_id"`
	AgentName string `json:"agent_name"`
	Enabled   bool   `json:"enabled"`
	Title     string `json:"title"`
}
type Turn struct {
	ID       int64           `json:"id"`
	Question string          `json:"question"`
	Answer   string          `json:"answer"`
	Meta     json.RawMessage `json:"meta"`
	Lease    string          `json:"-"`
}

const threadSelect = `SELECT t.id,t.agent_id,a.name,a.enabled,t.title FROM qa_threads t
 JOIN tutor_agents a ON a.class_id=t.class_id AND a.id=t.agent_id WHERE t.class_id=? AND t.user_id=?`

func scanThread(row rowScanner) (Thread, error) {
	var t Thread
	err := row.Scan(&t.ID, &t.AgentID, &t.AgentName, &t.Enabled, &t.Title)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return t, err
}
func (s *Store) CreateThread(ctx context.Context, classID, userID, agentID int64) (Thread, error) {
	res, err := s.DB.ExecContext(ctx, `INSERT INTO qa_threads(class_id,user_id,agent_id)
 SELECT class_id,?,id FROM tutor_agents WHERE class_id=? AND id=? AND enabled=1`, userID, classID, agentID)
	if err != nil {
		return Thread{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return Thread{}, err
	}
	if n == 0 {
		return Thread{}, ErrNotFound
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Thread{}, err
	}
	return s.Thread(ctx, classID, userID, id)
}
func (s *Store) Thread(ctx context.Context, classID, userID, id int64) (Thread, error) {
	return scanThread(s.DB.QueryRowContext(ctx, threadSelect+" AND t.id=?", classID, userID, id))
}
func (s *Store) Threads(ctx context.Context, classID, userID, before int64) ([]Thread, error) {
	rows, err := s.DB.QueryContext(ctx, threadSelect+" AND (?=0 OR t.id<?) ORDER BY t.id DESC LIMIT 50", classID, userID, before, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Thread{}
	for rows.Next() {
		t, e := scanThread(rows)
		if e != nil {
			return nil, e
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
func (s *Store) Turns(ctx context.Context, classID, userID, id, before int64, limit int) ([]Turn, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT m.id,m.question,m.answer,m.meta FROM qa_turns m
 JOIN qa_threads t ON t.class_id=m.class_id AND t.id=m.thread_id
 WHERE t.class_id=? AND t.user_id=? AND t.id=? AND m.state='complete' AND (?=0 OR m.id<?) ORDER BY m.id DESC LIMIT ?`, classID, userID, id, before, before, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Turn{}
	for rows.Next() {
		var v Turn
		if err := rows.Scan(&v.ID, &v.Question, &v.Answer, &v.Meta); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	slices.Reverse(out)
	return out, rows.Err()
}

// BeginTurn locks the owner-scoped thread only for reservation. A lease fences late completions after a retry.
func (s *Store) BeginTurn(ctx context.Context, classID, userID, id int64, key, question string) (Thread, Turn, error) {
	var turn Turn
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Thread{}, turn, err
	}
	defer tx.Rollback()
	t, err := scanThread(tx.QueryRowContext(ctx, threadSelect+" AND t.id=? FOR UPDATE", classID, userID, id))
	if err != nil {
		return t, turn, err
	}
	if !t.Enabled {
		return t, turn, ErrAgentDisabled
	}
	var state string
	err = tx.QueryRowContext(ctx, `SELECT id,question,COALESCE(answer,''),COALESCE(meta,JSON_OBJECT()),state FROM qa_turns
 WHERE class_id=? AND thread_id=? AND client_message_id=?`, classID, id, key).Scan(&turn.ID, &turn.Question, &turn.Answer, &turn.Meta, &state)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return t, turn, err
	}
	if turn.ID != 0 {
		if turn.Question != question {
			return t, turn, ErrTurnConflict
		}
		if state == "complete" {
			return t, turn, tx.Commit()
		}
	}
	var busy bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM qa_turns WHERE class_id=? AND thread_id=? AND
 ((state='running' AND lease_until>NOW()) OR (?<>0 AND id>? AND state='complete')))`, classID, id, turn.ID, turn.ID).Scan(&busy)
	if err != nil {
		return t, turn, err
	}
	if busy {
		return t, turn, ErrTurnConflict
	}
	turn.Lease = newTaskID()
	if turn.ID == 0 {
		res, e := tx.ExecContext(ctx, `INSERT INTO qa_turns(class_id,thread_id,client_message_id,question,lease_token,lease_until,state)
   VALUES(?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE),'running')`, classID, id, key, question, turn.Lease)
		if e != nil {
			return t, turn, e
		}
		turn.ID, err = res.LastInsertId()
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE qa_turns SET state='running',lease_token=?,lease_until=DATE_ADD(NOW(),INTERVAL 5 MINUTE)
   WHERE class_id=? AND thread_id=? AND id=?`, turn.Lease, classID, id, turn.ID)
	}
	if err != nil {
		return t, turn, err
	}
	return t, turn, tx.Commit()
}

func (s *Store) FinishTurn(ctx context.Context, classID, userID, threadID int64, turn Turn, title string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Lock order matches BeginTurn, so publishing a reply and setting the first title are atomic.
	if _, err = scanThread(tx.QueryRowContext(ctx, threadSelect+" AND t.id=? FOR UPDATE", classID, userID, threadID)); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `UPDATE qa_turns SET state='complete',answer=?,meta=? WHERE class_id=? AND thread_id=? AND id=? AND lease_token=? AND state='running' AND lease_until>NOW()`, turn.Answer, string(turn.Meta), classID, threadID, turn.ID, turn.Lease)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrTurnConflict
	}
	_, err = tx.ExecContext(ctx, `UPDATE qa_threads SET title=? WHERE class_id=? AND user_id=? AND id=? AND title=''`, title, classID, userID, threadID)
	if err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) AbortTurn(ctx context.Context, classID, threadID int64, turn Turn) error {
	_, err := s.DB.ExecContext(ctx, `UPDATE qa_turns SET state='aborted' WHERE class_id=? AND thread_id=? AND id=? AND lease_token=? AND state='running'`, classID, threadID, turn.ID, turn.Lease)
	return err
}
