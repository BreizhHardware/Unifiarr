package proxy

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestSearch(t *testing.T) {
	sonarr := library(t, "v5", "/api/v5/series/lookup", `[
		{"tvdbId":10,"title":"The Show","images":[{"coverType":"poster","url":"/s/MediaCoverProxy/hash/a.jpg"}]},
		{"title":"No identifier"}]`)
	radarr := library(t, "v3", "/api/v3/movie/lookup", `[{"id":7,"tmdbId":20,"title":"A Film","hasFile":true}]`)
	other := library(t, "v3", "/api/v3/movie/lookup", `[{"tmdbId":20,"title":"A Film"}]`)
	api := newAPI(
		instance(t, "tv", config.Sonarr, sonarr),
		instance(t, "hd", config.Radarr, radarr),
		instance(t, "uhd", config.Radarr, other),
		instance(t, "down", config.Radarr, "http://127.0.0.1:1"),
		instance(t, "search", config.Prowlarr, "http://127.0.0.1:1"),
	)

	response, body := call(api, http.MethodGet, "/api/unified/search?term=show", "")
	var result struct {
		Results     []Found       `json:"results"`
		Unavailable []Unavailable `json:"unavailable"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil || response.StatusCode != http.StatusOK {
		t.Fatal(response.StatusCode, body, err)
	}
	if len(result.Results) != 2 || len(result.Unavailable) != 1 {
		t.Fatal(body)
	}
	show, film := result.Results[0], result.Results[1]
	if show.ExternalID != 10 || len(show.Copies) != 0 || show.Poster != "/api/instances/tv/MediaCoverProxy/hash/a.jpg" {
		t.Error("series:", show)
	}
	if film.ExternalID != 20 || len(film.Copies) != 1 || film.Copies[0].InstanceID != "hd" {
		t.Error("movie:", film)
	}

	if response, _ := call(api, http.MethodGet, "/api/unified/search?term=%20", ""); response.StatusCode != 400 {
		t.Error("an empty term must be refused:", response.StatusCode)
	}
	if !allowedPath("MediaCoverProxy/hash/a.jpg") || allowedPath("MediaCoverProxy/../initialize.json") {
		t.Error("artwork proxy path")
	}
}
