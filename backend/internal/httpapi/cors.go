package httpapi

import (
	"net/http"
	"strings"
)

// h5CORS handles browser preflights. Actual requests always pass through the normal auth chain.
func (s *Server) h5CORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Add("Vary", "Origin")
		origin := r.Header.Get("Origin")
		allowed := origin != "" && s.cfg.H5Origins[origin]
		if allowed {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Expose-Headers", "X-Request-ID")
		}
		method := r.Header.Get("Access-Control-Request-Method")
		if r.Method != http.MethodOptions || origin == "" || method == "" {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Add("Vary", "Access-Control-Request-Method")
		w.Header().Add("Vary", "Access-Control-Request-Headers")
		if !allowed || !h5Method(method) || !h5Headers(r.Header.Values("Access-Control-Request-Headers")) {
			writeErr(w, http.StatusForbidden, "cors_denied", "不允许此页面来源或请求方式")
			return
		}
		w.Header().Set("Access-Control-Allow-Methods", method)
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, X-Request-ID")
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
	})
}

func h5Method(method string) bool {
	switch method {
	case http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	}
	return false
}

func h5Headers(values []string) bool {
	for _, value := range values {
		for _, entry := range strings.Split(value, ",") {
			switch strings.ToLower(strings.TrimSpace(entry)) {
			case "", "accept", "authorization", "content-type", "x-request-id":
			default:
				return false
			}
		}
	}
	return true
}
