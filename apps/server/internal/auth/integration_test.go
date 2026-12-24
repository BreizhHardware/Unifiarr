//go:build integration

// Signs in through the disposable Dex provider of .devcontainer.
package auth

import (
	"context"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"testing"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func TestDisposableProvider(t *testing.T) {
	const issuer = "http://localhost:5556/dex"
	ready := false
	for range 60 {
		response, err := http.Get(issuer + "/.well-known/openid-configuration")
		if err == nil {
			_ = response.Body.Close()
			ready = response.StatusCode == http.StatusOK
		}
		if ready {
			break
		}
		time.Sleep(time.Second)
	}
	if !ready {
		t.Fatal("Dex does not answer")
	}

	db, err := store.Open(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	service, err := New(context.Background(), db, Options{OIDC: &config.OIDC{
		Issuer: issuer, ClientID: "unifiarr", ClientSecret: "disposable-client-secret",
		RedirectURL:  "http://localhost:8080/api/auth/oidc/callback",
		AllowedUsers: []string{"alice@example.test"}, GroupsClaim: "groups",
	}})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	service.Register(mux)

	begin := get(mux, "/api/auth/oidc/login")
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	// Follow Dex's redirects, but not the one back to Unifiarr.
	client := &http.Client{Jar: jar, CheckRedirect: func(r *http.Request, _ []*http.Request) error {
		if r.URL.Host == "localhost:8080" {
			return http.ErrUseLastResponse
		}
		return nil
	}}
	page, err := client.Get(begin.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	_ = page.Body.Close()
	answer, err := client.PostForm(page.Request.URL.String(),
		url.Values{"login": {"alice@example.test"}, "password": {"disposable-password"}})
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(answer.Body)
	_ = answer.Body.Close()
	callback, err := url.Parse(answer.Header.Get("Location"))
	if err != nil || callback.Path != "/api/auth/oidc/callback" {
		t.Fatalf("Dex answered %d %s %s", answer.StatusCode, callback, body)
	}

	response := get(mux, callback.RequestURI(), begin.Cookies()...)
	if got := response.Header.Get("Location"); got != "/" {
		t.Fatalf("redirected to %s", got)
	}
}
