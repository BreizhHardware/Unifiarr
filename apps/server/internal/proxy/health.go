package proxy

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const healthTimeout = 10 * time.Second

var (
	errUnreachable  = errors.New("unreachable")
	errUnauthorized = errors.New("unauthorized")
	errUnexpected   = errors.New("unexpected")
)

// Issue is one warning of an instance's own health checks.
type Issue struct {
	Source  string `json:"source"`
	Type    string `json:"type"`
	Message string `json:"message"`
	WikiURL string `json:"wikiUrl"`
}

// Health is the state of one instance.
type Health struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Type       config.Type `json:"type"`
	Reachable  bool        `json:"reachable"`
	Error      string      `json:"error,omitempty"`
	Version    string      `json:"version,omitempty"`
	APIVersion string      `json:"apiVersion,omitempty"`
	// Realtime tells whether the live connection is open.
	Realtime bool `json:"realtime"`
	// The instances whose subtitles a Bazarr handles.
	Sonarr string  `json:"sonarr,omitempty"`
	Radarr string  `json:"radarr,omitempty"`
	Issues []Issue `json:"issues"`
}

// apiVersion is the API to use with an instance: Sonarr v5 has its own.
func apiVersion(kind config.Type, current string) string {
	switch {
	case kind == config.Prowlarr:
		return "v1"
	case kind == config.Sonarr && current == "v5":
		return "v5"
	default:
		return "v3"
	}
}

func (a *API) get(ctx context.Context, instance config.Instance, result any, segments ...string) error {
	return a.query(ctx, instance, result, nil, segments...)
}

// query reads one answer of an instance, with query parameters.
func (a *API) query(
	ctx context.Context, instance config.Instance, result any, parameters url.Values, segments ...string,
) error {
	address := instance.URL.JoinPath(segments...)
	address.RawQuery = parameters.Encode()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address.String(), nil)
	if err != nil {
		return errUnexpected
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	request.Header.Set("Accept", "application/json")
	return answered(a.client, request, result)
}

// answered sends a request and reads its JSON answer.
func answered(client *http.Client, request *http.Request, result any) error {
	response, err := client.Do(request)
	if err != nil {
		return errUnreachable
	}
	defer func() { _ = response.Body.Close() }()
	switch {
	case response.StatusCode == http.StatusUnauthorized:
		return errUnauthorized
	case response.StatusCode != http.StatusOK:
		return errUnexpected
	}
	if json.NewDecoder(io.LimitReader(response.Body, maxBody)).Decode(result) != nil {
		return errUnexpected
	}
	return nil
}

func (a *API) check(ctx context.Context, instance config.Instance) Health {
	ctx, cancel := context.WithTimeout(ctx, healthTimeout)
	defer cancel()
	health := Health{
		ID: instance.ID, Name: instance.Name, Type: instance.Type,
		Realtime: a.monitor.connected(instance.ID), Issues: []Issue{},
		Sonarr: instance.Sonarr, Radarr: instance.Radarr,
	}
	if instance.Type == config.Bazarr {
		a.checkBazarr(ctx, instance, &health)
		return health
	}
	var info struct {
		Current string `json:"current"`
	}
	var status struct {
		Version string `json:"version"`
	}
	var issues []Issue
	err := a.get(ctx, instance, &info, "api")
	if err == nil {
		health.APIVersion = apiVersion(instance.Type, info.Current)
		err = a.get(ctx, instance, &status, "api", health.APIVersion, "system", "status")
	}
	if err == nil {
		err = a.get(ctx, instance, &issues, "api", health.APIVersion, "health")
	}
	if err != nil {
		health.Error = err.Error()
		return health
	}
	health.Reachable, health.Version = true, status.Version
	for _, issue := range issues {
		issue.Message = a.masker.text(issue.Message)
		health.Issues = append(health.Issues, issue)
	}
	return health
}

// health asks every instance at once: a slow one does not delay the others more
// than the timeout.
func (a *API) health(w http.ResponseWriter, r *http.Request) {
	result := make([]Health, len(a.instances))
	var checks sync.WaitGroup
	for index, instance := range a.instances {
		checks.Go(func() { result[index] = a.check(r.Context(), instance) })
	}
	checks.Wait()
	writeJSON(w, http.StatusOK, map[string]any{"instances": result})
}
