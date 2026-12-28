package proxy

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// scheduler answers as an application: its API, then its calendar.
func scheduler(t *testing.T, current, query, body string) string {
	t.Helper()
	return serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api":
			_, _ = w.Write([]byte(`{"current":"` + current + `"}`))
		case "/api/" + current + "/calendar":
			if !r.URL.Query().Has(query) || !r.URL.Query().Has("start") {
				t.Error("query:", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(body))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}).URL
}

const january = "/api/unified/calendar?start=2026-01-01T00:00:00Z&end=2026-01-31T00:00:00Z"

func TestCalendar(t *testing.T) {
	episodes := `[{"id":5,"seriesId":1,"seasonNumber":2,"episodeNumber":3,"title":"Pilot","hasFile":true,
		"monitored":true,"airDateUtc":"2026-01-10T20:00:00Z","series":{"title":"Show","tvdbId":9}},
		{"id":6,"seriesId":1,"series":{"title":"Show","tvdbId":9}}]`
	movies := `[{"id":7,"tmdbId":20,"title":"Film","inCinemas":"2025-10-01T00:00:00Z",
		"digitalRelease":"2026-01-05T00:00:00Z","physicalRelease":"2026-02-20T00:00:00Z"},
		{"id":8,"title":"Unknown","inCinemas":"2026-01-20T00:00:00Z"}]`
	api := newAPI(
		instance(t, "old", config.Sonarr, scheduler(t, "v3", "includeSeries", episodes)),
		instance(t, "new", config.Sonarr, scheduler(t, "v5", "includeSubresources", episodes)),
		instance(t, "hd", config.Radarr, scheduler(t, "v3", "unmonitored", movies)),
		instance(t, "down", config.Radarr, "http://127.0.0.1:1"),
		instance(t, "search", config.Prowlarr, "http://127.0.0.1:1"),
	)

	response, body := call(api, http.MethodGet, january, "")
	var result struct {
		Entries     []Entry       `json:"entries"`
		Unavailable []Unavailable `json:"unavailable"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil || response.StatusCode != http.StatusOK {
		t.Fatal(response.StatusCode, body, err)
	}
	keys := []string{}
	for _, entry := range result.Entries {
		keys = append(keys, entry.Key)
	}
	got, _ := json.Marshal(keys)
	if string(got) != `["movie:20:digital","episode:9:2:3","movie:hd:8:cinema"]` {
		t.Fatalf("keys %s", got)
	}
	episode := result.Entries[1]
	if len(episode.Holders) != 2 || episode.Holders[1] != (Holder{"new", 1, 5, true, true}) ||
		episode.EpisodeTitle != "Pilot" || episode.Title != "Show" || episode.Release != "air" {
		t.Error("episode:", episode)
	}
	if result.Entries[0].Holders[0].TitleID != 7 || len(result.Unavailable) != 1 {
		t.Error(result.Entries[0], result.Unavailable)
	}
}

func TestCalendarRefusesBadRanges(t *testing.T) {
	for _, query := range []string{
		"", "start=2026-01-01T00:00:00Z", "start=2026-02-01T00:00:00Z&end=2026-01-01T00:00:00Z",
		"start=2026-01-01T00:00:00Z&end=2027-01-01T00:00:00Z",
	} {
		response, _ := call(newAPI(), http.MethodGet, "/api/unified/calendar?"+query, "")
		if response.StatusCode != http.StatusBadRequest {
			t.Error(query, response.StatusCode)
		}
	}
}
