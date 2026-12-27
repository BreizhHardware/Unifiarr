package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/web"
)

// denyAll stands for a visitor without a session.
type denyAll struct{}

func (denyAll) Register(*http.ServeMux) {}

func (denyAll) Require(http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	})
}

func TestCrossSiteWritesAreRefused(t *testing.T) {
	handler := New(fstest.MapFS{}, denyAll{}, http.NotFoundHandler(), http.NotFoundHandler(), http.NotFoundHandler())
	request := httptest.NewRequest(http.MethodPost, "/api/anything", nil)
	request.Header.Set("Sec-Fetch-Site", "cross-site")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, request)
	if rec.Code != http.StatusForbidden {
		t.Errorf("got %d", rec.Code)
	}
}

func TestRoutes(t *testing.T) {
	assets := fstest.MapFS{
		"index.html":    {Data: []byte("<h1>app</h1>")},
		"assets/app.js": {Data: []byte("console.log(1)")},
	}
	handler := New(assets, denyAll{}, http.NotFoundHandler(), http.NotFoundHandler(), http.NotFoundHandler())

	for _, tc := range []struct {
		path   string
		status int
		body   string
	}{
		{"/api/health", http.StatusOK, `{"status":"ok"}`},
		{"/api/unknown", http.StatusUnauthorized, ""},
		{"/", http.StatusOK, "<h1>app</h1>"},
		{"/series/12", http.StatusOK, "<h1>app</h1>"},
		{"/assets", http.StatusOK, "<h1>app</h1>"},
		{"/assets/app.js", http.StatusOK, "console.log(1)"},
	} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))

		if rec.Code != tc.status || !strings.Contains(rec.Body.String(), tc.body) {
			t.Errorf("GET %s = %d %q, want %d containing %q", tc.path, rec.Code, rec.Body, tc.status, tc.body)
		}
		if rec.Header().Get("Content-Security-Policy") == "" {
			t.Errorf("GET %s: missing security headers", tc.path)
		}
	}
}

func TestEmbeddedAssets(t *testing.T) {
	if web.FS() == nil {
		t.Fatal("no embedded filesystem")
	}
}
