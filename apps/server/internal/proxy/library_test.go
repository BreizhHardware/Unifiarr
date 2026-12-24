package proxy

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// library answers as an application: its API, then one list.
func library(t *testing.T, current, route, body string) string {
	t.Helper()
	return serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api":
			_, _ = w.Write([]byte(`{"current":"` + current + `"}`))
		case route:
			_, _ = w.Write([]byte(body))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}).URL
}

func TestLibrary(t *testing.T) {
	sonarr := library(t, "v5", "/api/v5/series", `[{"id":1,"tvdbId":10,"title":"The Show","sortTitle":"show",
		"year":2000,"monitored":true,"tags":[2],"statistics":{"episodeCount":8,"episodeFileCount":3,"sizeOnDisk":5},
		"images":[{"coverType":"banner","url":"/MediaCover/1/banner.jpg"},
			{"coverType":"poster","url":"/sonarr/MediaCover/1/poster.jpg?h=abc"}]}]`)
	radarr := library(t, "v3", "/api/v3/movie", `[
		{"id":7,"tmdbId":20,"title":"A Film","sortTitle":"film","year":1990,"hasFile":true,"sizeOnDisk":9},
		{"id":8,"title":"Unknown","sortTitle":"unknown"}]`)
	other := library(t, "v3", "/api/v3/movie", `[
		{"id":3,"tmdbId":20,"title":"A Film","sortTitle":"film","year":1990},
		{"id":8,"title":"Unknown","sortTitle":"unknown"}]`)
	api := newAPI(
		instance(t, "tv", config.Sonarr, sonarr),
		instance(t, "hd", config.Radarr, radarr),
		instance(t, "uhd", config.Radarr, other),
		instance(t, "down", config.Radarr, "http://127.0.0.1:1"),
		instance(t, "search", config.Prowlarr, "http://127.0.0.1:1"),
	)

	response, body := call(api, http.MethodGet, "/api/unified/library", "")
	var result struct {
		Titles      []Title       `json:"titles"`
		Unavailable []Unavailable `json:"unavailable"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil || response.StatusCode != http.StatusOK {
		t.Fatal(response.StatusCode, body, err)
	}
	if len(result.Unavailable) != 1 || result.Unavailable[0] != (Unavailable{"down", "unreachable"}) {
		t.Error("unavailable:", result.Unavailable)
	}
	keys := []string{}
	for _, title := range result.Titles {
		keys = append(keys, title.Key)
	}
	got, _ := json.Marshal(keys)
	// Sorted by sort title. Without a shared identifier, titles stay apart.
	want := `["movie:tmdb:20","series:tvdb:10","movie:hd:8","movie:uhd:8"]`
	if string(got) != want {
		t.Fatalf("keys %s, want %s", got, want)
	}

	film, show := result.Titles[0], result.Titles[1]
	if len(film.Copies) != 2 || film.Copies[0].InstanceID != "hd" || film.Copies[0].ID != 7 ||
		film.Copies[1].InstanceID != "uhd" || film.Copies[1].ID != 3 {
		t.Error("copies:", film.Copies)
	}
	if film.Copies[0].FileCount != 1 || film.Copies[0].SizeOnDisk != 9 || film.Copies[1].FileCount != 0 || film.Poster != "" {
		t.Error("movie:", film)
	}
	copied := show.Copies[0]
	if copied.APIVersion != "v5" || film.Copies[0].APIVersion != "v3" {
		t.Error("versions:", copied.APIVersion, film.Copies[0].APIVersion)
	}
	if show.Type != "series" || copied.FileCount != 3 || copied.ExpectedCount != 8 || copied.SizeOnDisk != 5 ||
		!copied.Monitored || len(copied.Tags) != 1 {
		t.Error("series:", show)
	}
	if show.Poster != "/api/instances/tv/api/v3/mediacover/1/poster-500.jpg?h=abc" {
		t.Error("poster:", show.Poster)
	}
}

func TestLibraryRefusedByAnInstance(t *testing.T) {
	refused := serve(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) })
	_, body := call(newAPI(instance(t, "tv", config.Sonarr, refused.URL)), http.MethodGet, "/api/unified/library", "")
	if body != `{"titles":[],"unavailable":[{"instanceId":"tv","error":"unauthorized"}]}`+"\n" {
		t.Error(body)
	}
}
