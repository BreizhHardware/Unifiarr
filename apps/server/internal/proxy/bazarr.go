package proxy

import (
	"context"
	"net/http"
	"regexp"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// Only what the subtitle screens need is relayed to Bazarr: its settings, among
// others, give the passwords of the subtitle providers away.
var bazarrRoutes = map[string]*regexp.Regexp{
	http.MethodGet:    regexp.MustCompile(`^api/(?:movies|episodes)(?:/wanted)?$|^api/providers/(?:movies|episodes)$`),
	http.MethodPatch:  regexp.MustCompile(`^api/(?:movies|series|movies/subtitles|episodes/subtitles)$`),
	http.MethodPost:   regexp.MustCompile(`^api/providers/(?:movies|episodes)$`),
	http.MethodDelete: regexp.MustCompile(`^api/(?:movies|episodes)/subtitles$`),
}

// relayable tells whether a request may go to the instance.
func relayable(instance config.Instance, method, target string) bool {
	if instance.Type != config.Bazarr {
		return true
	}
	routes, known := bazarrRoutes[method]
	return known && routes.MatchString(target)
}

// checkBazarr reads the state of Bazarr, whose API has no versions.
func (a *API) checkBazarr(ctx context.Context, instance config.Instance, health *Health) {
	var status struct {
		Data struct {
			Version string `json:"bazarr_version"`
		} `json:"data"`
	}
	var issues struct {
		Data []struct {
			Object string `json:"object"`
			Issue  string `json:"issue"`
		} `json:"data"`
	}
	err := a.get(ctx, instance, &status, "api", "system", "status")
	if err == nil {
		err = a.get(ctx, instance, &issues, "api", "system", "health")
	}
	if err != nil {
		health.Error = err.Error()
		return
	}
	health.Reachable, health.Version = true, status.Data.Version
	for _, issue := range issues.Data {
		health.Issues = append(health.Issues, Issue{
			Source: a.masker.text(issue.Object), Type: "warning", Message: a.masker.text(issue.Issue),
		})
	}
}
