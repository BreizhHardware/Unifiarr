// Package server exposes the HTTP API and serves the frontend.
package server

import (
	"io"
	"io/fs"
	"net/http"
	"strings"
)

// Authenticator serves the sign-in routes and protects the others.
type Authenticator interface {
	Register(mux *http.ServeMux)
	Require(next http.Handler) http.Handler
}

// New returns the root handler. Every API route but the health check and the
// sign-in ones needs a session. Unknown non-API paths serve the single page application.
func New(assets fs.FS, auth Authenticator, api, feed, mcp http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"status":"ok"}`)
	})
	auth.Register(mux)
	mux.Handle("/api/", auth.Require(api))
	mux.Handle("/api/calendar-feed", auth.Require(feed))
	// Calendar applications cannot sign in: the feed checks its own token.
	mux.Handle("GET /feed/calendar.ics", feed)
	mux.Handle("/api/mcp", auth.Require(mcp))
	// MCP clients cannot sign in: the server checks its own token.
	mux.Handle("/mcp", mcp)
	mux.Handle("/", spa(assets))
	// Refuses state changing requests coming from another site.
	return secureHeaders(http.NewCrossOriginProtection().Handler(mux))
}

func spa(assets fs.FS) http.Handler {
	files := http.FileServerFS(assets)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if info, err := fs.Stat(assets, name); err != nil || info.IsDir() {
			r = r.Clone(r.Context())
			r.URL.Path = "/"
		}
		files.ServeHTTP(w, r)
	})
}

func secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' https://image.tmdb.org; frame-ancestors 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}
