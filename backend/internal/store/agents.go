package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"sort"
	"strings"
)

type Agent struct {
	ID        int64   `json:"id"`
	Name      string  `json:"name"`
	Role      string  `json:"role_prompt"`
	Enabled   bool    `json:"enabled"`
	Materials []int64 `json:"material_ids"`
	Skills    []int64 `json:"skill_ids"`
}

type AgentChange struct {
	Name      *string  `json:"name"`
	Role      *string  `json:"role_prompt"`
	Enabled   *bool    `json:"enabled"`
	Materials *[]int64 `json:"material_ids"`
	Skills    *[]int64 `json:"skill_ids"`
}

const agentSelect = `SELECT a.id,a.name,a.role_prompt,a.enabled,
 COALESCE((SELECT JSON_ARRAYAGG(material_id) FROM agent_materials b WHERE b.class_id=a.class_id AND b.agent_id=a.id),JSON_ARRAY()),
 COALESCE((SELECT JSON_ARRAYAGG(skill_id) FROM agent_skills b WHERE b.class_id=a.class_id AND b.agent_id=a.id),JSON_ARRAY())
 FROM tutor_agents a WHERE a.class_id=?`

func scanAgent(row rowScanner) (Agent, error) {
	var a Agent
	var materials, skills []byte
	err := row.Scan(&a.ID, &a.Name, &a.Role, &a.Enabled, &materials, &skills)
	if errors.Is(err, sql.ErrNoRows) {
		return a, ErrNotFound
	}
	if err != nil {
		return a, err
	}
	if err = json.Unmarshal(materials, &a.Materials); err != nil {
		return a, err
	}
	if err = json.Unmarshal(skills, &a.Skills); err != nil {
		return a, err
	}
	sort.Slice(a.Materials, func(i, j int) bool { return a.Materials[i] < a.Materials[j] })
	sort.Slice(a.Skills, func(i, j int) bool { return a.Skills[i] < a.Skills[j] })
	return a, nil
}
func (s *Store) Agent(ctx context.Context, classID, id int64) (Agent, error) {
	return scanAgent(s.DB.QueryRowContext(ctx, agentSelect+" AND a.id=?", classID, id))
}

func (s *Store) Agents(ctx context.Context, classID int64, enabledOnly bool) ([]Agent, error) {
	query := agentSelect
	if enabledOnly {
		query += " AND a.enabled=1"
	}
	rows, err := s.DB.QueryContext(ctx, query+" ORDER BY a.id DESC", classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	agents := []Agent{}
	for rows.Next() {
		a, err := scanAgent(rows)
		if err != nil {
			return nil, err
		}
		agents = append(agents, a)
	}
	return agents, rows.Err()
}

func (s *Store) SaveAgent(ctx context.Context, classID, id int64, in AgentChange) (Agent, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Agent{}, err
	}
	defer tx.Rollback()
	a := Agent{Enabled: true}
	if id > 0 {
		err = tx.QueryRowContext(ctx, `SELECT name,role_prompt,enabled FROM tutor_agents WHERE class_id=? AND id=? FOR UPDATE`, classID, id).Scan(&a.Name, &a.Role, &a.Enabled)
		if errors.Is(err, sql.ErrNoRows) {
			err = ErrNotFound
		}
		if err != nil {
			return a, err
		}
	}
	if in.Name != nil {
		a.Name = *in.Name
	}
	if in.Role != nil {
		a.Role = *in.Role
	}
	if in.Enabled != nil {
		a.Enabled = *in.Enabled
	}
	if id == 0 {
		result, e := tx.ExecContext(ctx, `INSERT INTO tutor_agents(class_id,name,role_prompt,enabled) VALUES(?,?,?,?)`, classID, a.Name, a.Role, a.Enabled)
		if e != nil {
			return a, e
		}
		id, err = result.LastInsertId()
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE tutor_agents SET name=?,role_prompt=?,enabled=? WHERE class_id=? AND id=?`, a.Name, a.Role, a.Enabled, classID, id)
	}
	if err != nil {
		return a, err
	}
	if err = replaceAgentLinks(ctx, tx, classID, id, "material", in.Materials); err != nil {
		return a, err
	}
	if err = replaceAgentLinks(ctx, tx, classID, id, "skill", in.Skills); err != nil {
		return a, err
	}
	a, err = scanAgent(tx.QueryRowContext(ctx, agentSelect+" AND a.id=?", classID, id))
	if err != nil {
		return a, err
	}
	return a, tx.Commit()
}

// kind comes only from the two literal calls above. Replacing the binding set is one transaction.
func replaceAgentLinks(ctx context.Context, tx *sql.Tx, classID, agentID int64, kind string, ids *[]int64) error {
	if ids == nil {
		return nil
	}
	table := "agent_" + kind + "s"
	if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE class_id=? AND agent_id=?", classID, agentID); err != nil {
		return err
	}
	if len(*ids) == 0 {
		return nil
	}
	args := []any{agentID, classID}
	for _, id := range *ids {
		args = append(args, id)
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(*ids)), ",")
	res, err := tx.ExecContext(ctx, "INSERT INTO "+table+"(class_id,agent_id,"+kind+"_id) SELECT class_id,?,id FROM "+kind+"s WHERE class_id=? AND id IN ("+marks+")", args...)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && int(n) != len(*ids) {
		return ErrNotFound
	}
	return err
}
