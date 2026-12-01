package db

var practiceSchema = []string{
	`CREATE TABLE IF NOT EXISTS practices(
 id BIGINT PRIMARY KEY AUTO_INCREMENT,class_id BIGINT NOT NULL,teacher_id BIGINT NOT NULL,material_id BIGINT NOT NULL,
 char_start INT NOT NULL,excerpt TEXT NOT NULL,question TEXT NOT NULL,rubric TEXT NOT NULL,deadline DATETIME(3) NOT NULL,
 KEY ix_practice(class_id,id),FOREIGN KEY(material_id) REFERENCES materials(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS practice_submissions(
 id BIGINT PRIMARY KEY AUTO_INCREMENT,class_id BIGINT NOT NULL,practice_id BIGINT NOT NULL,student_id BIGINT NOT NULL,
 answer TEXT NOT NULL,machine_score TINYINT NULL,teacher_score TINYINT NULL,evidence TEXT NULL,concept VARCHAR(180) NOT NULL DEFAULT '',
 correction TEXT NULL,version INT NOT NULL DEFAULT 0,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_attempt(class_id,practice_id,student_id),KEY ix_student(class_id,student_id,id),FOREIGN KEY(practice_id) REFERENCES practices(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS practice_grading_jobs(
 task_id CHAR(32) PRIMARY KEY,class_id BIGINT NOT NULL,submission_id BIGINT NOT NULL,
 status ENUM('pending','running','succeeded','skipped','failed') NOT NULL DEFAULT 'pending',
 attempts INT NOT NULL DEFAULT 0,lease_token CHAR(32) NULL,lease_until DATETIME(3) NULL,
 run_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_submission_job(class_id,submission_id),KEY ix_grade_claim(status,run_at,lease_until),
 FOREIGN KEY(submission_id) REFERENCES practice_submissions(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
}
