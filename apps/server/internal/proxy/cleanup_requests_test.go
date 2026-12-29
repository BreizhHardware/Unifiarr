package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// library answers as the instances and Seerr, and notes what Seerr is asked to remove.
type seerrFake struct {
	removed []string
	status  int
}

func (l *seerrFake) RoundTrip(r *http.Request) (*http.Response, error) {
	body, status := "", http.StatusOK
	switch {
	case r.Method == http.MethodDelete:
		l.removed = append(l.removed, r.URL.Path)
		status = l.status
	case r.URL.Path == "/api":
		body = `{"current":"v3"}`
	case r.URL.Path == "/api/v3/movie":
		body = `[{"tmdbId":2,"hasFile":true}]`
	case r.URL.Path == "/api/v3/series":
		body = `[{"tvdbId":10,"seasons":[{"seasonNumber":1,"statistics":{"episodeFileCount":0}},` +
			`{"seasonNumber":2,"statistics":{"episodeFileCount":3}}]}]`
	case r.URL.Query().Get("mediaType") == "movie":
		body = `{"results":[{"id":1,"status":2,"media":{"mediaType":"movie","tmdbId":1}},` +
			`{"id":2,"status":1,"media":{"mediaType":"movie","tmdbId":1}},` +
			`{"id":3,"status":2,"media":{"mediaType":"movie","tmdbId":2}}]}`
	default:
		tv := func(id int, seasons string) string {
			return `{"id":` + strconv.Itoa(id) + `,"status":2,"media":{"mediaType":"tv","tvdbId":10},"seasons":[` + seasons + `]}`
		}
		body = `{"results":[` + tv(4, `{"seasonNumber":1}`) + `,` + tv(5, `{"seasonNumber":1},{"seasonNumber":2}`) +
			`,` + tv(6, `{"seasonNumber":3}`) + `]}`
	}
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func TestWithdrawRequests(t *testing.T) {
	address, err := config.ParseURL("http://server.invalid")
	if err != nil {
		t.Fatal(err)
	}
	instances := []config.Instance{
		{ID: "r", Type: config.Radarr, URL: address}, {ID: "s", Type: config.Sonarr, URL: address},
	}
	fake := &seerrFake{status: http.StatusNoContent}
	api := New(instances, NewMonitor(instances), nil, fake)
	api.UseMediaServers([]config.MediaServer{{ID: "seerr", Kind: config.Seerr, URL: address}})
	season := 1
	for _, test := range []struct {
		candidate cleanup.Candidate
		removed   []string
	}{
		// The pending one stays.
		{cleanup.Candidate{TMDB: 1}, []string{"/api/v1/request/1"}},
		// Another instance still has the file.
		{cleanup.Candidate{TMDB: 2}, nil},
		// Only the request whose seasons are all gone.
		{cleanup.Candidate{Series: true, TVDB: 10, Season: &season}, []string{"/api/v1/request/4"}},
	} {
		fake.removed = nil
		api.withdraw(t.Context(), test.candidate)
		if !slices.Equal(fake.removed, test.removed) {
			t.Errorf("%+v removed %v, not %v", test.candidate, fake.removed, test.removed)
		}
	}
	// A refusal is only logged.
	fake.status = http.StatusForbidden
	api.withdraw(t.Context(), cleanup.Candidate{TMDB: 1})
}

func TestProbeSeerr(t *testing.T) {
	answering := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/settings/about" || r.Header.Get("X-Api-Key") != "k" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = io.WriteString(w, `{"version":"3.0.0"}`)
	}))
	defer answering.Close()
	address, err := config.ParseURL(answering.URL)
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[config.Secret]bool{"k": true, "wrong": false} {
		if got := ProbeSeerr(t.Context(), nil, config.MediaServer{URL: address, APIKey: key}); got.Reachable != want {
			t.Errorf("key %v: %+v", want, got)
		}
	}
}
