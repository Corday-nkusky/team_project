package store

import (
	"strings"
	"testing"
)

func TestCredentialBoundToClassAndName(t *testing.T) {
	s := new(Store)
	if s.SetCredentialKey("short") == nil {
		t.Fatal("short key")
	}
	if e := s.SetCredentialKey(strings.Repeat("k", 32)); e != nil {
		t.Fatal(e)
	}
	a, e := s.sealToken(1, "one", "test-value")
	if e != nil {
		t.Fatal(e)
	}
	b, e := s.sealToken(1, "one", "test-value")
	if e != nil || string(a) == string(b) {
		t.Fatal("nonces must differ")
	}
	if _, e = s.openToken(2, "one", a); e == nil {
		t.Fatal("cross-class decryption")
	}
	if _, e = s.openToken(1, "two", a); e == nil {
		t.Fatal("wrong server")
	}
	a[0] ^= 1
	if _, e = s.openToken(1, "one", a); e == nil {
		t.Fatal("corrupt credential")
	}
}
