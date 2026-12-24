//go:build integration

// Checks health and masking against the disposable instances of .devcontainer.
package proxy

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestDisposableInstances(t *testing.T) {
	secret := os.Getenv("SEED_API_KEY")
	if secret == "" {
		t.Fatal("SEED_API_KEY is not set")
	}
	var instances []config.Instance
	for _, tc := range []struct {
		id      string
		kind    config.Type
		address string
	}{
		{"sonarr-v4", config.Sonarr, "http://localhost:8989"},
		{"sonarr-v5", config.Sonarr, "http://localhost:8990"},
		{"radarr", config.Radarr, "http://localhost:7878"},
		{"prowlarr", config.Prowlarr, "http://localhost:9696"},
	} {
		declared := instance(t, tc.id, tc.kind, tc.address)
		declared.APIKey = config.Secret(secret)
		instances = append(instances, declared)
	}
	api := newAPI(instances...)

	_, body := call(api, "GET", "/api/unified/health", "")
	var result struct {
		Instances []Health `json:"instances"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"sonarr-v4": "v3", "sonarr-v5": "v5", "radarr": "v3", "prowlarr": "v1"}
	for _, health := range result.Instances {
		if !health.Reachable || health.APIVersion != want[health.ID] || health.Version == "" {
			t.Errorf("%+v", health)
		}
		// The v5 API of Sonarr is partial: these routes only exist in v3, which it still serves.
		version := want[health.ID]
		if version == "v5" {
			version = "v3"
		}
		path := "/api/instances/" + health.ID + "/api/" + version
		routes := []string{"/config/host", "/system/status", "/indexer", "/notification"}
		for _, route := range routes {
			response, answer := call(api, "GET", path+route, "")
			if response.StatusCode != 200 || strings.Contains(answer, secret) {
				t.Errorf("%s%s: %d, leaks: %v", health.ID, route, response.StatusCode, strings.Contains(answer, secret))
			}
		}
	}
}
