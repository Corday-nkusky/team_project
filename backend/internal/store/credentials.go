package store

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
)

func (s *Store) SetCredentialKey(secret string) error {
	if len(secret) < 32 {
		return errors.New("MCP 凭证密钥长度不足")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("CampusClaw MCP credentials v1"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return err
	}
	s.credentials, err = cipher.NewGCMWithRandomNonce(block)
	return err
}
func (s *Store) sealToken(classID int64, name, plain string) ([]byte, error) {
	if plain == "" {
		return nil, nil
	}
	if s.credentials == nil {
		return nil, errors.New("未配置凭证加密")
	}
	return s.credentials.Seal(nil, nil, []byte(plain), []byte(fmt.Sprintf("%d:%s", classID, name))), nil
}
func (s *Store) openToken(classID int64, name string, blob []byte) (string, error) {
	if len(blob) == 0 {
		return "", nil
	}
	if s.credentials == nil || len(blob) < s.credentials.Overhead() {
		return "", errors.New("工具凭证不可读取")
	}
	plain, err := s.credentials.Open(nil, nil, blob, []byte(fmt.Sprintf("%d:%s", classID, name)))
	if err != nil {
		return "", errors.New("工具凭证校验失败")
	}
	return string(plain), nil
}

// UpgradeCredentials locks and migrates one legacy row at a time. It can resume after an interrupted upgrade.
func (s *Store) UpgradeCredentials(ctx context.Context) error {
	for {
		tx, e := s.DB.BeginTx(ctx, nil)
		if e != nil {
			return e
		}
		var classID, id int64
		var name, plain string
		e = tx.QueryRowContext(ctx, `SELECT class_id,id,name,auth_token FROM mcp_servers WHERE auth_token<>'' LIMIT 1 FOR UPDATE`).Scan(&classID, &id, &name, &plain)
		if errors.Is(e, sql.ErrNoRows) {
			tx.Rollback()
			return nil
		}
		if e == nil {
			var blob []byte
			blob, e = s.sealToken(classID, name, plain)
			if e == nil {
				_, e = tx.ExecContext(ctx, `UPDATE mcp_servers SET auth_token='',sealed_token=? WHERE class_id=? AND id=?`, blob, classID, id)
			}
		}
		if e != nil {
			tx.Rollback()
			return e
		}
		if e = tx.Commit(); e != nil {
			return e
		}
	}
}
