//go:build integration

// Validates the client against the disposable instances of .devcontainer.
// It writes to them (a backup command): never point it at real instances.
package signalr_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr"
)

func TestDisposableInstances(t *testing.T) {
	key := os.Getenv("SEED_API_KEY")
	if key == "" {
		t.Fatal("SEED_API_KEY is not set")
	}
	for name, tc := range map[string]struct{ url, api, version string }{
		"sonarr v4": {"http://localhost:8989", "/api/v3", "v3"},
		"sonarr v5": {"http://localhost:8990", "/api/v3", "v5"},
		"radarr":    {"http://localhost:7878", "/api/v3", "v3"},
		"prowlarr":  {"http://localhost:9696", "/api/v1", "v1"},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			instance := client(t, tc.url, key)

			var info struct {
				Current string `json:"current"`
			}
			call(t, ctx, http.MethodGet, tc.url+"/api", key, "", &info)
			if info.Current != tc.version {
				t.Fatalf("current API is %q, want %q", info.Current, tc.version)
			}

			received := false
			err := instance.Listen(ctx, func() {
				call(t, ctx, http.MethodPost, tc.url+tc.api+"/command", key, `{"name":"Backup"}`, nil)
			}, func(message signalr.Message) {
				if message.Name == "command" {
					received = true
					cancel()
				}
			})
			if !received {
				t.Fatalf("no command message: %v", err)
			}
		})
	}
}

func call(t *testing.T, ctx context.Context, method, address, key, body string, result any) {
	t.Helper()
	request, err := http.NewRequestWithContext(ctx, method, address, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("X-Api-Key", key)
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode >= 300 {
		t.Fatalf("%s %s: status %d", method, address, response.StatusCode)
	}
	if result != nil {
		if err := json.NewDecoder(response.Body).Decode(result); err != nil {
			t.Fatal(err)
		}
	}
}
