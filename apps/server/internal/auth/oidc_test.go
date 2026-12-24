package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

// provider is a fake OpenID provider.
type provider struct {
	*httptest.Server
	key *rsa.PrivateKey
	// claims override the ID token claims; info is the user info answer.
	claims, info map[string]any
	nonce        string
	challenge    string
}

func newProvider(t *testing.T) *provider {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := &provider{key: key, claims: map[string]any{}, info: map[string]any{}}
	mux := http.NewServeMux()
	answer := func(w http.ResponseWriter, value any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(value)
	}
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, map[string]any{
			"issuer": p.URL, "authorization_endpoint": p.URL + "/authorize", "token_endpoint": p.URL + "/token",
			"jwks_uri": p.URL + "/keys", "userinfo_endpoint": p.URL + "/userinfo",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, map[string]any{"keys": []any{map[string]string{
			"kty": "RSA", "alg": "RS256", "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": "AQAB",
		}}})
	})
	mux.HandleFunc("/userinfo", func(w http.ResponseWriter, _ *http.Request) { answer(w, p.info) })
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
		if r.FormValue("code") != "good" || base64.RawURLEncoding.EncodeToString(sum[:]) != p.challenge {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		claims := map[string]any{
			"iss": p.URL, "aud": "unifiarr", "sub": "1234", "nonce": p.nonce,
			"exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix(),
		}
		for name, value := range p.claims {
			claims[name] = value
		}
		answer(w, map[string]any{"access_token": "access", "token_type": "Bearer", "id_token": p.sign(t, claims)})
	})
	p.Server = httptest.NewServer(mux)
	t.Cleanup(p.Close)
	return p
}

func (p *provider) sign(t *testing.T, claims map[string]any) string {
	t.Helper()
	payload, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	encode := base64.RawURLEncoding.EncodeToString
	signed := encode([]byte(`{"alg":"RS256"}`)) + "." + encode(payload)
	sum := sha256.Sum256([]byte(signed))
	signature, err := rsa.SignPKCS1v15(nil, p.key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return signed + "." + encode(signature)
}

func ssoService(t *testing.T, issuer string) (*Service, http.Handler) {
	t.Helper()
	db, err := store.Open(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	service, err := New(context.Background(), db, Options{OIDC: &config.OIDC{
		Issuer: issuer, ClientID: "unifiarr", ClientSecret: "secret",
		RedirectURL:  "http://unifiarr.test/api/auth/oidc/callback",
		AllowedUsers: []string{"alice@example.test", "bob"}, AllowedGroups: []string{"media"}, GroupsClaim: "groups",
	}})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	service.Register(mux)
	return service, mux
}

func get(handler http.Handler, path string, cookies ...*http.Cookie) *http.Response {
	request := httptest.NewRequest(http.MethodGet, path, nil)
	for _, cookie := range cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder.Result()
}

// begin starts a sign-in and returns the state and its cookie.
func begin(t *testing.T, p *provider, handler http.Handler) (string, *http.Cookie) {
	t.Helper()
	response := get(handler, "/api/auth/oidc/login")
	target, err := url.Parse(response.Header.Get("Location"))
	if err != nil || response.StatusCode != http.StatusFound || !strings.HasPrefix(target.String(), p.URL+"/authorize") {
		t.Fatalf("login: %d %s %v", response.StatusCode, target, err)
	}
	query := target.Query()
	if query.Get("code_challenge_method") != "S256" || query.Get("nonce") == "" {
		t.Fatalf("authorization request: %v", query)
	}
	p.nonce, p.challenge = query.Get("nonce"), query.Get("code_challenge")
	return query.Get("state"), response.Cookies()[0]
}

func TestSingleSignOn(t *testing.T) {
	p := newProvider(t)
	_, handler := ssoService(t, p.URL)

	for name, tc := range map[string]struct {
		claims, info map[string]any
		want         string
	}{
		"verified email":     {claims: map[string]any{"email": "alice@example.test", "email_verified": true}, want: "/"},
		"username":           {claims: map[string]any{"preferred_username": "bob"}, want: "/"},
		"group":              {claims: map[string]any{"groups": []string{"other", "media"}}, want: "/"},
		"group in user info": {info: map[string]any{"sub": "1234", "groups": []string{"media"}}, want: "/"},
		"foreign user info":  {info: map[string]any{"sub": "other", "groups": []string{"media"}}, want: "/?error=oidc_denied"},
		"unverified email":   {claims: map[string]any{"email": "alice@example.test"}, want: "/?error=oidc_denied"},
		"stranger":           {claims: map[string]any{"preferred_username": "eve"}, want: "/?error=oidc_denied"},
		"wrong nonce":        {claims: map[string]any{"nonce": "replayed", "preferred_username": "bob"}, want: "/?error=oidc_failed"},
		"wrong audience":     {claims: map[string]any{"aud": "other", "preferred_username": "bob"}, want: "/?error=oidc_failed"},
		"expired":            {claims: map[string]any{"exp": 1, "preferred_username": "bob"}, want: "/?error=oidc_failed"},
	} {
		p.claims, p.info = tc.claims, tc.info
		if p.info == nil {
			p.info = map[string]any{"sub": "1234"}
		}
		state, cookie := begin(t, p, handler)
		response := get(handler, "/api/auth/oidc/callback?code=good&state="+state, cookie)
		if got := response.Header.Get("Location"); got != tc.want {
			t.Errorf("%s: redirected to %s, want %s", name, got, tc.want)
		}
		signedIn := false
		for _, c := range response.Cookies() {
			signedIn = signedIn || (c.Name == cookieName && c.Value != "")
		}
		if signedIn != (tc.want == "/") {
			t.Errorf("%s: session opened: %v", name, signedIn)
		}
	}
}

func TestSingleSignOnRefusesForgedAnswers(t *testing.T) {
	p := newProvider(t)
	p.claims = map[string]any{"preferred_username": "bob"}
	service, handler := ssoService(t, p.URL)
	failed := func(name, path string, cookies ...*http.Cookie) {
		t.Helper()
		if got := get(handler, path, cookies...).Header.Get("Location"); got != "/?error=oidc_failed" {
			t.Errorf("%s: redirected to %s", name, got)
		}
	}
	callback := "/api/auth/oidc/callback?code=good&state="

	state, cookie := begin(t, p, handler)
	failed("no cookie", callback+state)
	failed("other browser", callback+state, &http.Cookie{Name: stateCookie, Value: "other"})
	failed("provider error", callback+state+"&error=access_denied", cookie)
	failed("replayed state", callback+state, cookie)

	state, cookie = begin(t, p, handler)
	failed("bad code", "/api/auth/oidc/callback?code=bad&state="+state, cookie)

	state, cookie = begin(t, p, handler)
	service.sso.pending[state] = flow{expires: time.Now().Add(-time.Second)}
	failed("expired state", callback+state, cookie)

	for index := range maxPending {
		service.sso.pending[strings.Repeat("x", index+1)] = flow{expires: time.Now().Add(time.Hour)}
	}
	failed("too many pending", "/api/auth/oidc/login")
	service.sso.pending = map[string]flow{}

	state, cookie = begin(t, p, handler)
	if _, err := service.db.Exec("DROP TABLE sessions"); err != nil {
		t.Fatal(err)
	}
	failed("database failure", callback+state, cookie)
}

func TestSingleSignOnWithoutProvider(t *testing.T) {
	_, handler := ssoService(t, "http://127.0.0.1:1")
	response := get(handler, "/api/auth/oidc/login")
	if got := response.Header.Get("Location"); got != "/?error=oidc_failed" {
		t.Errorf("redirected to %s", got)
	}
}
