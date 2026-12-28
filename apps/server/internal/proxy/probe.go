package proxy

import (
	"context"
	"net/http"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// Probe tries an instance before it is saved.
func Probe(ctx context.Context, transport http.RoundTripper, instance config.Instance) Health {
	instances := []config.Instance{instance}
	return New(instances, NewMonitor(instances), nil, transport).check(ctx, instance)
}

// ProbeMediaServer tries a Jellyfin server before it is saved.
func ProbeMediaServer(ctx context.Context, transport http.RoundTripper, server config.MediaServer) Health {
	ctx, cancel := context.WithTimeout(ctx, healthTimeout)
	defer cancel()
	var health Health
	err := errUnexpected
	request, built := http.NewRequestWithContext(ctx, http.MethodGet, server.URL.JoinPath("System", "Info").String(), nil)
	if built == nil {
		request.Header.Set("Authorization", `MediaBrowser Token="`+server.APIKey.Reveal()+`"`)
		client := &http.Client{
			Transport:     transport,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		}
		var info struct {
			Version string `json:"Version"`
		}
		err = answered(client, request, &info)
		health.Version = info.Version
	}
	if err != nil {
		health.Error = err.Error()
		return health
	}
	health.Reachable = true
	return health
}
