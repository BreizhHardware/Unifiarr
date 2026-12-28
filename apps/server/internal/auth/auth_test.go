package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

const (
	code     = "setup-code-for-tests"
	password = "correct horse battery"
)

type browser struct {
	t       *testing.T
	handler http.Handler
	cookie  *http.Cookie
}

func (b *browser) do(method, path, body string) (*http.Response, string) {
	b.t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	if b.cookie != nil {
		request.AddCookie(b.cookie)
	}
	recorder := httptest.NewRecorder()
	b.handler.ServeHTTP(recorder, request)
	response := recorder.Result()
	for _, cookie := range response.Cookies() {
		b.cookie = cookie
	}
	return response, recorder.Body.String()
}

func (b *browser) expect(method, path, body string, status int, contains string) {
	b.t.Helper()
	response, got := b.do(method, path, body)
	if response.StatusCode != status || !strings.Contains(got, contains) {
		b.t.Errorf("%s %s %s = %d %q, want %d containing %q", method, path, body, response.StatusCode, got, status, contains)
	}
}

func setupService(t *testing.T) (*Service, *browser) {
	t.Helper()
	db, err := store.Open(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	service, err := New(context.Background(), db, Options{SetupCode: code})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	service.Register(mux)
	mux.Handle("/private", service.Require(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, _ := r.Context().Value(userKey{}).(User)
		_, _ = w.Write([]byte("hello " + user.Name))
	})))
	return service, &browser{t: t, handler: mux}
}

func account(code, username, password string) string {
	return `{"code":"` + code + `","username":"` + username + `","password":"` + password + `"}`
}

func TestAccountLifecycle(t *testing.T) {
	service, b := setupService(t)

	b.expect("GET", "/private", "", 401, "unauthenticated")
	b.expect("GET", "/api/auth/session", "", 200, `"setupRequired":true,"user":null`)
	b.expect("POST", "/api/auth/setup", "not json", 400, "invalid_request")
	b.expect("POST", "/api/auth/setup", account("wrong", "admin", password), 403, "invalid_setup_code")
	b.expect("POST", "/api/auth/setup", account(code, " ", password), 400, "invalid_username")
	b.expect("POST", "/api/auth/setup", account(code, "admin", "short"), 400, "invalid_password")
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 200, `"name":"admin"`)

	if !b.cookie.HttpOnly || b.cookie.Secure || b.cookie.SameSite != http.SameSiteLaxMode {
		t.Errorf("cookie attributes: %+v", b.cookie)
	}
	b.expect("GET", "/private", "", 200, "hello admin")
	signed := httptest.NewRequest("GET", "/", nil)
	signed.AddCookie(b.cookie)
	if !service.SignedIn(signed) || service.SignedIn(httptest.NewRequest("GET", "/", nil)) {
		t.Error("SignedIn is wrong")
	}
	b.expect("GET", "/api/auth/session", "", 200, `"setupRequired":false`)
	b.expect("POST", "/api/auth/setup", account(code, "other", password), 409, "already_set_up")

	session := b.cookie
	b.expect("POST", "/api/auth/logout", "", 204, "")
	b.cookie = session
	b.expect("GET", "/private", "", 401, "unauthenticated")

	b.expect("POST", "/api/auth/login", "{", 400, "invalid_request")
	b.expect("POST", "/api/auth/login", account("", "admin", "wrong password!"), 401, "invalid_credentials")
	b.expect("POST", "/api/auth/login", account("", "nobody", password), 401, "invalid_credentials")
	b.expect("POST", "/api/auth/login", account("", "admin", password), 200, `"method":"local"`)

	if err := Reset(context.Background(), service.db); err != nil {
		t.Fatal(err)
	}
	b.expect("GET", "/private", "", 401, "unauthenticated")
}

func TestLoginIsRateLimited(t *testing.T) {
	service, b := setupService(t)
	now := time.Now()
	service.limiter.now = func() time.Time { return now }
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 200, "admin")

	for range accountAttempts {
		b.expect("POST", "/api/auth/login", account("", "admin", "wrong password!"), 401, "")
	}
	b.expect("POST", "/api/auth/login", account("", "admin", password), 429, "too_many_attempts")

	now = now.Add(window)
	b.expect("POST", "/api/auth/login", account("", "admin", password), 200, "admin")

	for index := range addressAttempts {
		b.do("POST", "/api/auth/login", account("", strings.Repeat("x", index+1), "wrong password!"))
	}
	b.expect("POST", "/api/auth/login", account("", "admin", password), 429, "too_many_attempts")
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 429, "too_many_attempts")
}

func TestExpiredSessionsAreRefused(t *testing.T) {
	service, b := setupService(t)
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 200, "admin")
	if _, err := service.db.Exec("UPDATE sessions SET expires_at = 1"); err != nil {
		t.Fatal(err)
	}
	b.expect("GET", "/private", "", 401, "unauthenticated")
}

func TestDatabaseFailures(t *testing.T) {
	service, b := setupService(t)
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 200, "admin")

	// Without the sessions table, then without the users one.
	if _, err := service.db.Exec("DROP TABLE sessions"); err != nil {
		t.Fatal(err)
	}
	b.expect("GET", "/private", "", 500, "internal")
	b.expect("GET", "/api/auth/session", "", 500, "internal")
	b.expect("POST", "/api/auth/logout", "", 500, "internal")
	b.cookie = nil
	b.expect("POST", "/api/auth/login", account("", "admin", password), 500, "internal")
	if _, err := service.db.Exec("DROP TABLE users"); err != nil {
		t.Fatal(err)
	}
	b.expect("GET", "/api/auth/session", "", 500, "internal")
	b.expect("POST", "/api/auth/login", account("", "admin", password), 500, "internal")
	b.expect("POST", "/api/auth/setup", account(code, "admin", password), 500, "internal")
	if _, err := New(context.Background(), service.db, Options{}); err == nil {
		t.Error("New must fail without its table")
	}
	if err := Reset(context.Background(), service.db); err == nil {
		t.Error("Reset must fail without its tables")
	}
}

func TestSetupCode(t *testing.T) {
	service, _ := setupService(t)
	if _, err := New(context.Background(), service.db, Options{SetupCode: "short"}); err == nil {
		t.Error("a short setup code must be refused")
	}
	generated, err := New(context.Background(), service.db, Options{})
	if err != nil || len(generated.options.SetupCode) < 16 {
		t.Errorf("generated code %q, %v", generated.options.SetupCode, err)
	}
}

func TestPasswords(t *testing.T) {
	hash := hashPassword(password)
	if !verifyPassword(hash, password) || verifyPassword(hash, "other") || hash == hashPassword(password) {
		t.Error("hashing is wrong")
	}
	for _, bad := range []string{"", "$argon2id$v=19$x$y$z", "$argon2id$v=19$m=1,t=0,p=0$AA$AA", "$argon2id$v=19$m=8,t=1,p=1$!$!"} {
		if verifyPassword(bad, password) {
			t.Errorf("%q verified", bad)
		}
	}
}

func TestClientAddress(t *testing.T) {
	proxies, err := ParseProxies("10.0.0.0/8, 192.168.1.1,")
	if err != nil || len(proxies) != 2 {
		t.Fatalf("%v %v", proxies, err)
	}
	if _, err := ParseProxies("nope"); err == nil {
		t.Error("expected an error")
	}
	for _, tc := range []struct{ peer, forwarded, want string }{
		{"203.0.113.9:1", "198.51.100.1", "203.0.113.9"},
		{"10.0.0.2:1", "198.51.100.1", "198.51.100.1"},
		{"10.0.0.2:1", "6.6.6.6, 198.51.100.1, 192.168.1.1", "198.51.100.1"},
		{"10.0.0.2:1", "", "10.0.0.2"},
		{"pipe", "", "pipe"},
	} {
		request := httptest.NewRequest("GET", "/", nil)
		request.RemoteAddr = tc.peer
		if tc.forwarded != "" {
			request.Header.Set("X-Forwarded-For", tc.forwarded)
		}
		if got := clientAddress(request, proxies); got != tc.want {
			t.Errorf("%s %q: got %s, want %s", tc.peer, tc.forwarded, got, tc.want)
		}
	}
}

func TestDemoAccount(t *testing.T) {
	db, err := store.OpenMemory(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	options := Options{Demo: &Account{Username: "demo", Password: "demo-password"}}
	service, err := New(context.Background(), db, options)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	service.Register(mux)
	b := &browser{t: t, handler: mux}
	b.expect("GET", "/api/auth/session", "", 200, `"demo":{"username":"demo","password":"demo-password"}`)
	b.expect("POST", "/api/auth/login", account("", "demo", "demo-password"), 200, `"name":"demo"`)
	if _, err := New(context.Background(), db, options); err == nil {
		t.Error("the account cannot be created twice")
	}
}
