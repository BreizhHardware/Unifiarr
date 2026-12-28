// Package feed serves the iCal feed of Unifiarr. Calendar applications cannot
// sign in, so its link carries a token of its own: it opens nothing else and
// can be revoked. No key of an instance is ever in it.
package feed

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
)

// The setting that holds the SHA-256 of the token: a copy of the database
// opens no feed.
const setting = "calendar_feed_token"

// Source builds the calendar.
type Source func(ctx context.Context, query url.Values) ([]byte, error)

// Service manages the token and serves the feed.
type Service struct {
	db     *sql.DB
	source Source
	mux    *http.ServeMux
}

// New returns the service. Its routes under /api/ must be behind the sign-in.
func New(db *sql.DB, source Source) *Service {
	s := &Service{db: db, source: source, mux: http.NewServeMux()}
	s.mux.HandleFunc("GET /api/calendar-feed", s.status)
	s.mux.HandleFunc("POST /api/calendar-feed", s.create)
	s.mux.HandleFunc("DELETE /api/calendar-feed", s.revoke)
	s.mux.HandleFunc("GET /feed/calendar.ics", s.calendar)
	return s
}

// ServeHTTP implements http.Handler.
func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.mux.ServeHTTP(w, r) }

func digest(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *Service) stored(ctx context.Context) (string, error) {
	var value string
	err := s.db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = ?", setting).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return value, err
}

func answer(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, err error) {
	slog.Error("calendar feed", "error", err)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusInternalServerError)
	_, _ = w.Write([]byte(`{"error":"internal"}`))
}

func (s *Service) status(w http.ResponseWriter, r *http.Request) {
	value, err := s.stored(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	answer(w, map[string]bool{"enabled": value != ""})
}

// create makes a token, which revokes the previous one. It is only shown now.
func (s *Service) create(w http.ResponseWriter, r *http.Request) {
	token := rand.Text()
	_, err := s.db.ExecContext(r.Context(),
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
		setting, digest(token))
	if err != nil {
		fail(w, err)
		return
	}
	answer(w, map[string]string{"token": token})
}

func (s *Service) revoke(w http.ResponseWriter, r *http.Request) {
	if _, err := s.db.ExecContext(r.Context(), "DELETE FROM settings WHERE key = ?", setting); err != nil {
		fail(w, err)
		return
	}
	answer(w, map[string]bool{"enabled": false})
}

func (s *Service) calendar(w http.ResponseWriter, r *http.Request) {
	value, err := s.stored(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	query := r.URL.Query()
	if value == "" || subtle.ConstantTimeCompare([]byte(value), []byte(digest(query.Get("token")))) != 1 {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	calendar, err := s.source(r.Context(), query)
	if err != nil {
		slog.Warn("calendar feed: an instance failed", "error", err)
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	_, _ = w.Write(calendar)
}
