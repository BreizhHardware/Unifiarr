package proxy

import (
	"encoding/json"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/upstream/prowlarrv1"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/upstream/radarrv3"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/upstream/sonarrv3"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/upstream/sonarrv5"
)

// What we read must exist in the published contract of every application.
func TestIssuesMatchTheUpstreamContracts(t *testing.T) {
	text := "text"

	// Sonarr v4 declares an object for wikiUrl but writes a string, so it is left out.
	for name, resource := range map[string]any{
		"sonarr v5": sonarrv5.HealthResource{Source: &text, Message: &text},
		"sonarr v4": sonarrv3.HealthResource{Source: &text, Message: &text},
		"radarr":    radarrv3.HealthResource{Source: &text, Message: &text, WikiUrl: &text},
		"prowlarr":  prowlarrv1.HealthResource{Source: &text, Message: &text, WikiUrl: &text},
	} {
		data, err := json.Marshal(resource)
		if err != nil {
			t.Fatal(err)
		}
		var issue Issue
		if err := json.Unmarshal(data, &issue); err != nil || issue.Source != text || issue.Message != text {
			t.Errorf("%s: %+v %v", name, issue, err)
		}
	}
}
