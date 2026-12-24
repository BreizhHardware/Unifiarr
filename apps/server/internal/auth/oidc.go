package auth

import (
	"cmp"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const (
	stateCookie   = "unifiarr_oidc"
	stateLifetime = 10 * time.Minute
	// Sign-ins in progress are kept in memory: bound their number.
	maxPending      = 1000
	providerTimeout = 15 * time.Second
)

var errNotAllowed = errors.New("the user is not in the allow-list")

// flow is one sign-in between the redirect to the provider and its return.
type flow struct {
	nonce    string
	verifier string
	expires  time.Time
}

type sso struct {
	options config.OIDC
	client  *http.Client

	mu       sync.Mutex
	provider *oidc.Provider
	pending  map[string]flow
}

func newSSO(options config.OIDC) *sso {
	return &sso{options: options, client: &http.Client{Timeout: providerTimeout}, pending: map[string]flow{}}
}

// discover reads the provider configuration on first use, so that Unifiarr
// starts while the provider is down.
func (s *sso) discover(ctx context.Context) (*oidc.Provider, oauth2.Config, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.provider == nil {
		// The provider keeps this context to refresh its keys later.
		provider, err := oidc.NewProvider(oidc.ClientContext(context.WithoutCancel(ctx), s.client), s.options.Issuer)
		if err != nil {
			return nil, oauth2.Config{}, err
		}
		s.provider = provider
	}
	return s.provider, oauth2.Config{
		ClientID:     s.options.ClientID,
		ClientSecret: s.options.ClientSecret.Reveal(),
		RedirectURL:  s.options.RedirectURL,
		Endpoint:     s.provider.Endpoint(),
		Scopes:       []string{oidc.ScopeOpenID, "profile", "email", "groups"},
	}, nil
}

func (s *sso) remember(state string, value flow) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for key, pending := range s.pending {
		if time.Now().After(pending.expires) {
			delete(s.pending, key)
		}
	}
	if len(s.pending) >= maxPending {
		return false
	}
	s.pending[state] = value
	return true
}

// take returns a pending sign-in once.
func (s *sso) take(state string) (flow, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	value, found := s.pending[state]
	delete(s.pending, state)
	return value, found && time.Now().Before(value.expires)
}

func (s *Service) oidcLogin(w http.ResponseWriter, r *http.Request) {
	_, client, err := s.sso.discover(r.Context())
	if err != nil {
		oidcFailed(w, r, "oidc_failed", err)
		return
	}
	state, nonce, verifier := rand.Text(), rand.Text(), oauth2.GenerateVerifier()
	if !s.sso.remember(state, flow{nonce: nonce, verifier: verifier, expires: time.Now().Add(stateLifetime)}) {
		oidcFailed(w, r, "oidc_failed", errors.New("too many sign-ins in progress"))
		return
	}
	// The cookie ties the answer to the browser that asked.
	setStateCookie(w, r, state, int(stateLifetime.Seconds()))
	http.Redirect(w, r, client.AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)), http.StatusFound)
}

func setStateCookie(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: stateCookie, Value: value, Path: "/api/auth/oidc/", MaxAge: maxAge,
		HttpOnly: true, Secure: secure(r), SameSite: http.SameSiteLaxMode,
	})
}

func (s *Service) oidcCallback(w http.ResponseWriter, r *http.Request) {
	name, err := s.identify(r)
	setStateCookie(w, r, "", -1)
	if errors.Is(err, errNotAllowed) {
		oidcFailed(w, r, "oidc_denied", err)
		return
	}
	if err == nil {
		err = s.open(w, r, User{Name: name, Method: "oidc"})
	}
	if err != nil {
		oidcFailed(w, r, "oidc_failed", err)
		return
	}
	http.Redirect(w, r, "/", http.StatusFound)
}

// identify checks the answer of the provider and returns the allowed user name.
func (s *Service) identify(r *http.Request) (string, error) {
	query := r.URL.Query()
	state := query.Get("state")
	cookie, err := r.Cookie(stateCookie)
	if err != nil || state == "" || subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(state)) != 1 {
		return "", errors.New("the state does not match this browser")
	}
	pending, found := s.sso.take(state)
	if !found {
		return "", errors.New("unknown or expired state")
	}
	if problem := query.Get("error"); problem != "" {
		return "", fmt.Errorf("the provider answered %q", problem)
	}
	ctx := oidc.ClientContext(r.Context(), s.sso.client)
	provider, client, err := s.sso.discover(ctx)
	if err != nil {
		return "", err
	}
	token, err := client.Exchange(ctx, query.Get("code"), oauth2.VerifierOption(pending.verifier))
	if err != nil {
		return "", fmt.Errorf("code exchange: %w", err)
	}
	raw, _ := token.Extra("id_token").(string)
	idToken, err := provider.VerifierContext(ctx, &oidc.Config{ClientID: s.sso.options.ClientID}).Verify(ctx, raw)
	if err != nil {
		return "", fmt.Errorf("ID token: %w", err)
	}
	if idToken.Nonce != pending.nonce {
		return "", errors.New("the nonce does not match")
	}
	claims := map[string]any{}
	if err := idToken.Claims(&claims); err != nil {
		return "", err
	}
	// Some providers only give the profile and the groups on the user info endpoint.
	if info, err := provider.UserInfo(ctx, oauth2.StaticTokenSource(token)); err == nil && info.Subject == idToken.Subject {
		extra := map[string]any{}
		if info.Claims(&extra) == nil {
			for key, value := range extra {
				if _, found := claims[key]; !found {
					claims[key] = value
				}
			}
		}
	}
	return s.sso.allowed(idToken.Subject, claims)
}

// allowed matches the subject, the user name, a verified email or a group.
func (s *sso) allowed(subject string, claims map[string]any) (string, error) {
	username, _ := claims["preferred_username"].(string)
	email, _ := claims["email"].(string)
	if verified, _ := claims["email_verified"].(bool); !verified {
		email = ""
	}
	name := cmp.Or(username, email, subject)
	for _, identity := range []string{subject, username, email} {
		if identity != "" && slices.Contains(s.options.AllowedUsers, identity) {
			return name, nil
		}
	}
	groups, _ := claims[s.options.GroupsClaim].([]any)
	for _, group := range groups {
		if value, ok := group.(string); ok && slices.Contains(s.options.AllowedGroups, value) {
			return name, nil
		}
	}
	return "", fmt.Errorf("%w: %q", errNotAllowed, name)
}

// oidcFailed sends the browser back to the sign-in page. Details stay in the logs.
func oidcFailed(w http.ResponseWriter, r *http.Request, code string, err error) {
	slog.Warn("single sign-on failed", "error", err)
	http.Redirect(w, r, "/?error="+code, http.StatusFound)
}
