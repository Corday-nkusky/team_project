package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestH5OriginsKeepBusinessAuthentication(t *testing.T) {
	s := newTestServer(nil)
	const allowed = "https://h5.example"
	s.cfg.H5Origins = map[string]bool{allowed: true}
	for _, tc := range []struct {
		origin, method, requested, headers string
		status                             int
	}{
		{allowed, "OPTIONS", "POST", "authorization, content-type", 204},
		{allowed, "GET", "", "", 401},
		{"https://other.example", "OPTIONS", "GET", "Authorization", 403},
		{allowed, "OPTIONS", "TRACE", "Authorization", 403},
		{allowed, "OPTIONS", "POST", "Unexpected-Header", 403},
		{"https://other.example", "GET", "", "", 401},
	} {
		req := httptest.NewRequest(tc.method, "/api/me", nil)
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Access-Control-Request-Method", tc.requested)
		req.Header.Set("Access-Control-Request-Headers", tc.headers)
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, req)
		if w.Code != tc.status || (w.Header().Get("Access-Control-Allow-Origin") == allowed) != (tc.origin == allowed) {
			t.Errorf("CD2.3 %s %s %s: %d", tc.origin, tc.method, tc.headers, w.Code)
		}
	}
}
