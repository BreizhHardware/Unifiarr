// Package auth protects the API: the local account, single sign-on and the sessions.
package auth

import (
	"cmp"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"net/netip"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const (
	cookieName      = "unifiarr_session"
	sessionLifetime = 30 * 24 * time.Hour
	minPassword     = 12
	maxPassword     = 1024
	maxUsername     = 64
	maxBody         = 8 << 10
	// Hashing is memory hungry: bound how many run at once.
	concurrentHashes = 4
)

// Options configures the service.
type Options struct {
	// SetupCode protects the creation of the first account. Random when empty.
	SetupCode string
	// Proxies are trusted to report the client address in X-Forwarded-For.
	Proxies []netip.Prefix
	// Demo creates the given account at start and tells the interface about it.
	Demo *Account
	// OIDC enables single sign-on when set.
	OIDC *config.OIDC
}

// Service authenticates the users of Unifiarr.
type Service struct {
	db      *sql.DB
	options Options
	limiter *limiter
	hashing chan struct{}
	// decoy is verified for unknown users, so that they cost as much as known ones.
	decoy string
	sso   *sso
}

// Account is a name and its password.
type Account struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// User is the signed in user.
type User struct {
	Name string `json:"name"`
	// Method is how the session was opened.
	Method string `json:"method"`
}

// New returns the service. While no account exists, it logs the setup code.
func New(ctx context.Context, db *sql.DB, options Options) (*Service, error) {
	if options.SetupCode != "" && len(options.SetupCode) < 16 {
		return nil, errors.New("the setup code must have at least 16 characters")
	}
	s := &Service{
		db: db, limiter: newLimiter(), hashing: make(chan struct{}, concurrentHashes),
		decoy: hashPassword(rand.Text()),
	}
	if options.OIDC != nil {
		s.sso = newSSO(*options.OIDC)
	}
	// Single sign-on users sign in again, so that a changed allow-list applies.
	if _, err := db.ExecContext(ctx, "DELETE FROM sessions WHERE method = 'oidc'"); err != nil {
		return nil, err
	}
	if account := options.Demo; account != nil {
		if _, err := db.ExecContext(ctx, "INSERT INTO users VALUES (?, ?)", account.Username, hashPassword(account.Password)); err != nil {
			return nil, err
		}
	}
	setup, err := s.setupRequired(ctx)
	if err != nil {
		return nil, err
	}
	generated := options.SetupCode == ""
	options.SetupCode = cmp.Or(options.SetupCode, rand.Text())
	s.options = options
	if setup && generated {
		slog.Warn("no account yet: open Unifiarr and create it with this setup code", "code", options.SetupCode)
	}
	return s, nil
}

// Reset removes the local accounts and closes every session.
func Reset(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users; DELETE FROM sessions"); err != nil {
		return fmt.Errorf("reset the accounts: %w", err)
	}
	return nil
}

// Register adds the authentication routes.
func (s *Service) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/auth/session", s.session)
	mux.HandleFunc("POST /api/auth/setup", s.setup)
	mux.HandleFunc("POST /api/auth/login", s.login)
	mux.HandleFunc("POST /api/auth/logout", s.logout)
	if s.sso != nil {
		mux.HandleFunc("GET /api/auth/oidc/login", s.oidcLogin)
		mux.HandleFunc("GET /api/auth/oidc/callback", s.oidcCallback)
	}
}

type userKey struct{}

// SignedIn reports whether the request still has a session.
func (s *Service) SignedIn(r *http.Request) bool {
	user, err := s.current(r)
	return err == nil && user != nil
}

// Require only lets signed in users through.
func (s *Service) Require(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, err := s.current(r)
		switch {
		case err != nil:
			internalError(w, err)
		case user == nil:
			writeError(w, http.StatusUnauthorized, "unauthenticated")
		default:
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, *user)))
		}
	})
}

func (s *Service) setupRequired(ctx context.Context) (bool, error) {
	var count int
	err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM users").Scan(&count)
	return count == 0, err
}

func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// current returns the user of the session cookie, or nil.
func (s *Service) current(r *http.Request) (*User, error) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil, nil
	}
	var user User
	err = s.db.QueryRowContext(r.Context(),
		"SELECT username, method FROM sessions WHERE token_hash = ? AND expires_at > ?",
		tokenHash(cookie.Value), time.Now().Unix()).Scan(&user.Name, &user.Method)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// open creates a session and sets its cookie.
func (s *Service) open(w http.ResponseWriter, r *http.Request, user User) error {
	token := rand.Text() + rand.Text()
	now := time.Now()
	if _, err := s.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE expires_at <= ?", now.Unix()); err != nil {
		return err
	}
	if _, err := s.db.ExecContext(r.Context(), "INSERT INTO sessions VALUES (?, ?, ?, ?)",
		tokenHash(token), user.Name, user.Method, now.Add(sessionLifetime).Unix()); err != nil {
		return err
	}
	setCookie(w, r, token, int(sessionLifetime.Seconds()))
	return nil
}

func setCookie(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: cookieName, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: secure(r), SameSite: http.SameSiteLaxMode,
	})
}

func (s *Service) session(w http.ResponseWriter, r *http.Request) {
	user, err := s.current(r)
	if err != nil {
		internalError(w, err)
		return
	}
	setup, err := s.setupRequired(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"setupRequired": setup, "user": user, "oidc": s.sso != nil, "demo": s.options.Demo})
}

type credentials struct {
	Code     string `json:"code"`
	Username string `json:"username"`
	Password string `json:"password"`
}

// read decodes credentials. Requiring JSON keeps plain HTML forms of other sites out.
func read(w http.ResponseWriter, r *http.Request) (credentials, bool) {
	var input credentials
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" ||
		json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(&input) != nil {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return input, false
	}
	input.Username = strings.TrimSpace(input.Username)
	return input, true
}

func (s *Service) setup(w http.ResponseWriter, r *http.Request) {
	input, ok := read(w, r)
	if !ok {
		return
	}
	address := clientAddress(r, s.options.Proxies)
	if !s.limiter.take(address, "") {
		writeError(w, http.StatusTooManyRequests, "too_many_attempts")
		return
	}
	switch length := len(input.Password); {
	case subtle.ConstantTimeCompare([]byte(input.Code), []byte(s.options.SetupCode)) != 1:
		writeError(w, http.StatusForbidden, "invalid_setup_code")
		return
	case input.Username == "" || utf8.RuneCountInString(input.Username) > maxUsername:
		writeError(w, http.StatusBadRequest, "invalid_username")
		return
	case utf8.RuneCountInString(input.Password) < minPassword || length > maxPassword:
		writeError(w, http.StatusBadRequest, "invalid_password")
		return
	}
	s.hashing <- struct{}{}
	hash := hashPassword(input.Password)
	<-s.hashing
	// The condition makes the first of two concurrent requests win.
	result, err := s.db.ExecContext(r.Context(),
		"INSERT INTO users SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)", input.Username, hash)
	if err != nil {
		internalError(w, err)
		return
	}
	if rows, _ := result.RowsAffected(); rows == 0 {
		writeError(w, http.StatusConflict, "already_set_up")
		return
	}
	s.limiter.succeeded(address, "")
	s.signIn(w, r, User{Name: input.Username, Method: "local"})
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	input, ok := read(w, r)
	if !ok {
		return
	}
	address := clientAddress(r, s.options.Proxies)
	if !s.limiter.take(address, input.Username) {
		slog.Warn("too many sign-in attempts", "address", address)
		writeError(w, http.StatusTooManyRequests, "too_many_attempts")
		return
	}
	var hash string
	err := s.db.QueryRowContext(r.Context(), "SELECT password_hash FROM users WHERE username = ?", input.Username).Scan(&hash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		internalError(w, err)
		return
	}
	known := err == nil
	s.hashing <- struct{}{}
	valid := verifyPassword(cmp.Or(hash, s.decoy), input.Password)
	<-s.hashing
	if !known || !valid {
		slog.Warn("failed sign-in", "address", address)
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	s.limiter.succeeded(address, input.Username)
	s.signIn(w, r, User{Name: input.Username, Method: "local"})
}

func (s *Service) signIn(w http.ResponseWriter, r *http.Request, user User) {
	if err := s.open(w, r, user); err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"setupRequired": false, "user": user, "oidc": s.sso != nil, "demo": s.options.Demo})
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(cookieName); err == nil {
		if _, err := s.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE token_hash = ?", tokenHash(cookie.Value)); err != nil {
			internalError(w, err)
			return
		}
	}
	setCookie(w, r, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}

func internalError(w http.ResponseWriter, err error) {
	slog.Error("authentication failed", "error", err)
	writeError(w, http.StatusInternalServerError, "internal")
}
