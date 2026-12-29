package proxy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// A request of Seerr that still waits for an answer.
const requestPending = 1

const requestPage = 100

type seerrRequest struct {
	ID     int `json:"id"`
	Status int `json:"status"`
	Media  struct {
		Type string `json:"mediaType"`
		TMDB int    `json:"tmdbId"`
		TVDB int    `json:"tvdbId"`
	} `json:"media"`
	Seasons []seerrSeason `json:"seasons"`
}

type seerrSeason struct {
	Number int `json:"seasonNumber"`
}

// about tells whether a request asked for what a candidate deletes.
func (r seerrRequest) about(c cleanup.Candidate) bool {
	// Still to be answered: someone wants it now.
	if r.Status == requestPending {
		return false
	}
	if !c.Series {
		return r.Media.Type == "movie" && c.TMDB > 0 && r.Media.TMDB == c.TMDB
	}
	same := c.TVDB > 0 && r.Media.TVDB == c.TVDB || c.TMDB > 0 && r.Media.TMDB == c.TMDB
	if r.Media.Type != "tv" || !same {
		return false
	}
	if c.Season == nil {
		return true
	}
	return slices.ContainsFunc(r.Seasons, func(season seerrSeason) bool { return season.Number == *c.Season })
}

func seerr(
	ctx context.Context, client *http.Client, server config.MediaServer, method string,
	parameters url.Values, segments ...string,
) (*http.Request, error) {
	address := server.URL.JoinPath(append([]string{"api", "v1"}, segments...)...)
	address.RawQuery = parameters.Encode()
	request, err := http.NewRequestWithContext(ctx, method, address.String(), nil)
	if err != nil {
		return nil, errUnexpected
	}
	request.Header.Set("X-Api-Key", server.APIKey.Reveal())
	request.Header.Set("Accept", "application/json")
	return request, nil
}

// ProbeSeerr tries a Seerr with its key.
func ProbeSeerr(ctx context.Context, transport http.RoundTripper, server config.MediaServer) Health {
	ctx, cancel := context.WithTimeout(ctx, healthTimeout)
	defer cancel()
	client := &http.Client{
		Transport:     transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	var about struct {
		Version string `json:"version"`
	}
	request, err := seerr(ctx, client, server, http.MethodGet, nil, "settings", "about")
	if err == nil {
		err = answered(client, request, &about)
	}
	if err != nil {
		return Health{Error: err.Error()}
	}
	return Health{Reachable: true, Version: about.Version}
}

// held tells which seasons of a title some instance still has files of, a movie
// counting as season 0.
func (a *API) held(ctx context.Context, c cleanup.Candidate) (map[int]bool, error) {
	kind := config.Radarr
	if c.Series {
		kind = config.Sonarr
	}
	seasons := map[int]bool{}
	for _, instance := range a.instances {
		if instance.Type != kind {
			continue
		}
		version, err := a.version(ctx, instance)
		if err != nil {
			return nil, err
		}
		var titles []struct {
			TMDB    int  `json:"tmdbId"`
			TVDB    int  `json:"tvdbId"`
			HasFile bool `json:"hasFile"`
			Seasons []struct {
				Number     int `json:"seasonNumber"`
				Statistics *struct {
					Files int `json:"episodeFileCount"`
				} `json:"statistics"`
			} `json:"seasons"`
		}
		if err := a.get(ctx, instance, &titles, "api", version, resourceName(kind)); err != nil {
			return nil, err
		}
		for _, title := range titles {
			if !c.Series {
				if title.TMDB == c.TMDB && title.HasFile {
					seasons[0] = true
				}
				continue
			}
			if title.TVDB != c.TVDB {
				continue
			}
			for _, season := range title.Seasons {
				// Without a count, the season is taken for held.
				if season.Statistics == nil || season.Statistics.Files > 0 {
					seasons[season.Number] = true
				}
			}
		}
	}
	return seasons, nil
}

// withdraw removes from Seerr the requests of what was deleted. A request is kept
// while any instance holds something of it. A failure does not undo a deletion:
// it is logged.
func (a *API) withdraw(ctx context.Context, c cleanup.Candidate) {
	if len(a.requestServers) == 0 {
		return
	}
	held, err := a.held(ctx, c)
	if err != nil {
		slog.Warn("requests are kept: an instance cannot be read", "title", c.Title, "error", a.masker.text(err.Error()))
		return
	}
	for _, server := range a.requestServers {
		if err := a.withdrawFrom(ctx, server, c, held); err != nil {
			slog.Warn("requests cannot be removed", "server", server.ID, "title", c.Title,
				"error", a.masker.text(err.Error()))
		}
	}
}

func (a *API) withdrawFrom(ctx context.Context, server config.MediaServer, c cleanup.Candidate, held map[int]bool) error {
	kind := "movie"
	if c.Series {
		kind = "tv"
	}
	// All are read before any goes, which would shift the pages.
	var found []int
	for skip := 0; ; skip += requestPage {
		request, err := seerr(ctx, a.client, server, http.MethodGet, url.Values{
			"take": {strconv.Itoa(requestPage)}, "skip": {strconv.Itoa(skip)}, "mediaType": {kind},
		}, "request")
		if err != nil {
			return err
		}
		var page struct {
			Results []seerrRequest `json:"results"`
		}
		if err := answered(a.client, request, &page); err != nil {
			return err
		}
		for _, entry := range page.Results {
			wanted := held[0] && !c.Series
			for _, season := range entry.Seasons {
				wanted = wanted || held[season.Number]
			}
			if entry.about(c) && !wanted {
				found = append(found, entry.ID)
			}
		}
		if len(page.Results) < requestPage {
			break
		}
	}
	var failures []error
	for _, id := range found {
		request, err := seerr(ctx, a.client, server, http.MethodDelete, nil, "request", strconv.Itoa(id))
		if err != nil {
			return err
		}
		response, err := a.client.Do(request)
		if err != nil {
			return errUnreachable
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<16))
		_ = response.Body.Close()
		if response.StatusCode >= http.StatusMultipleChoices && response.StatusCode != http.StatusNotFound {
			failures = append(failures, fmt.Errorf("request %d: seerr answered %d", id, response.StatusCode))
		}
	}
	slog.Info("requests removed", "server", server.ID, "title", c.Title, "count", len(found)-len(failures))
	return errors.Join(failures...)
}
