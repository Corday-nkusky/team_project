package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
)

type MaterialFile struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"media_type"`
	SHA256    string `json:"sha256"`
	Bytes     []byte `json:"-"`
}

func saveOriginal(ctx context.Context, tx *sql.Tx, classID, materialID int64, f *MaterialFile) error {
	if f == nil {
		return nil
	}
	digest := sha256.Sum256(f.Bytes)
	_, err := tx.ExecContext(ctx, `INSERT INTO material_files(class_id,material_id,filename,media_type,digest,original)
 VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`, classID, materialID, f.Name, f.MediaType, hex.EncodeToString(digest[:]), f.Bytes)
	return err
}

func (s *Store) MaterialFiles(ctx context.Context, classID, materialID int64) ([]MaterialFile, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,filename,media_type,digest FROM material_files WHERE class_id=? AND material_id=? ORDER BY id`, classID, materialID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MaterialFile{}
	for rows.Next() {
		var f MaterialFile
		if err = rows.Scan(&f.ID, &f.Name, &f.MediaType, &f.SHA256); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) DownloadFile(ctx context.Context, classID, matID, id int64) (MaterialFile, error) {
	var f MaterialFile
	err := s.DB.QueryRowContext(ctx, `SELECT filename,media_type,original FROM material_files WHERE class_id=? AND material_id=? AND id=?`, classID, matID, id).Scan(&f.Name, &f.MediaType, &f.Bytes)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return f, err
}
