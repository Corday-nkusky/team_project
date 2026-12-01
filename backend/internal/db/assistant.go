package db

import (
	"context"
	"database/sql"
	"fmt"
)

var assistantSchema = []string{
	`CREATE TABLE IF NOT EXISTS material_files (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, class_id BIGINT NOT NULL, material_id BIGINT NOT NULL,
 filename VARCHAR(255) NOT NULL, media_type VARCHAR(100) NOT NULL, digest CHAR(64) NOT NULL,
 original LONGBLOB NOT NULL, UNIQUE KEY uk_original(class_id,material_id,digest),
 FOREIGN KEY(material_id) REFERENCES materials(id) ON DELETE CASCADE
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS tutor_agents (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, class_id BIGINT NOT NULL, name VARCHAR(64) NOT NULL,
 role_prompt TEXT NOT NULL, enabled BOOLEAN NOT NULL, KEY ix_agent_class(class_id,id),
 FOREIGN KEY(class_id) REFERENCES classes(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS agent_materials (
 class_id BIGINT NOT NULL, agent_id BIGINT NOT NULL, material_id BIGINT NOT NULL,
 PRIMARY KEY(class_id,agent_id,material_id), FOREIGN KEY(agent_id) REFERENCES tutor_agents(id) ON DELETE CASCADE,
 FOREIGN KEY(material_id) REFERENCES materials(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`,
	`CREATE TABLE IF NOT EXISTS agent_skills (
 class_id BIGINT NOT NULL, agent_id BIGINT NOT NULL, skill_id BIGINT NOT NULL,
 PRIMARY KEY(class_id,agent_id,skill_id), FOREIGN KEY(agent_id) REFERENCES tutor_agents(id) ON DELETE CASCADE,
 FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`,
	`CREATE TABLE IF NOT EXISTS qa_threads (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, class_id BIGINT NOT NULL, user_id BIGINT NOT NULL, agent_id BIGINT NOT NULL,
 title VARCHAR(128) NOT NULL DEFAULT '', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY ix_thread_owner(class_id,user_id,id), FOREIGN KEY(agent_id) REFERENCES tutor_agents(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS qa_turns (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, class_id BIGINT NOT NULL, thread_id BIGINT NOT NULL,
 client_message_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, question TEXT NOT NULL,
 lease_token CHAR(32) NOT NULL, lease_until DATETIME NOT NULL, state ENUM('running','complete','aborted') NOT NULL,
 answer MEDIUMTEXT NULL, meta JSON NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_turn(class_id,thread_id,client_message_id), KEY ix_history(class_id,thread_id,state,id),
 FOREIGN KEY(thread_id) REFERENCES qa_threads(id) ON DELETE CASCADE
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
}

func migrateAssistant(ctx context.Context, conn *sql.DB) error {
	for _, ddl := range append(append([]string{}, assistantSchema...), practiceSchema...) {
		if _, err := conn.ExecContext(ctx, ddl); err != nil {
			return fmt.Errorf("创建材料与助手表: %w", err)
		}
	}
	for _, c := range []struct{ table, name, definition string }{
		{"chunks", "char_start", "INT NULL"}, {"chunks", "char_end", "INT NULL"},
		{"skills", "applies_when", "VARCHAR(500) NOT NULL DEFAULT ''"},
		{"mcp_tool_calls", "turn_id", "BIGINT NULL"},
		{"mcp_servers", "sealed_token", "BLOB NULL"},
		{"conversations", "tool_session_id", "VARCHAR(80) NULL"},
	} {
		exists, err := columnExists(ctx, conn, c.table, c.name)
		if err != nil {
			return err
		}
		if !exists {
			if _, err = conn.ExecContext(ctx, "ALTER TABLE "+c.table+" ADD COLUMN "+c.name+" "+c.definition); err != nil {
				return err
			}
		}
	}
	_, err := conn.ExecContext(ctx, `INSERT INTO index_tasks(task_id,class_id,material_id,kind,status,idempotency_key,request_id)
 SELECT MD5(CONCAT('range-v1:',m.id)),m.class_id,m.id,'reindex','pending',CONCAT('range-v1:',m.id),'chunk-range-upgrade' FROM materials m
 WHERE EXISTS (SELECT 1 FROM chunks c WHERE c.class_id=m.class_id AND c.material_id=m.id AND c.char_start IS NULL)
 ON DUPLICATE KEY UPDATE idempotency_key=index_tasks.idempotency_key`)
	return err
}
