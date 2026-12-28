package cleanup

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"time"
)

var now = time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)

func ago(days int) time.Time { return now.AddDate(0, 0, -days) }

func TestWhenInDoubtTheTitleIsKept(t *testing.T) {
	rules := Defaults()
	rules.UnwatchedDays = 30
	movie := Media{ID: 1, TMDB: 1, IMDB: "tt1", Files: []Files{{Count: 1, Size: 5, Added: ago(400)}}}
	show := Media{ID: 2, Series: true, TVDB: 2, Files: []Files{{Season: 1, Count: 2, Added: ago(400)}}}
	episodes := map[int]bool{1: true}
	for name, c := range map[string]struct {
		media     Media
		history   History
		scope     string
		unmatched int
	}{
		"unknown movie":   {movie, History{}, BySeason, 1},
		"missing episode": {show, History{"series:tvdb:2": {Seasons: map[int]*Season{1: {Episodes: episodes}}}}, BySeason, 1},
		"missing season":  {show, History{"series:tvdb:2": {}}, BySeries, 1},
		"played lately":   {movie, History{"movie:imdb:tt1": {Last: ago(1)}}, BySeason, 0},
		"added without a date": {
			Media{TMDB: 1, Files: []Files{{Count: 1}}}, History{"movie:tmdb:1": {}}, BySeason, 0,
		},
		"no file": {Media{TMDB: 1}, History{}, BySeason, 0},
	} {
		rules.SeriesScope = c.scope
		result := Evaluate(rules, []Media{c.media}, c.history, now)
		if len(result.Candidates) != 0 || result.Unmatched != c.unmatched {
			t.Errorf("%s: %+v", name, result)
		}
	}
	// Watched long ago, but downloaded again since.
	again := movie
	again.Files = []Files{{Count: 1, Added: ago(2)}}
	if found := Evaluate(rules, []Media{again}, History{"movie:tmdb:1": {Last: ago(400)}}, now); len(found.Candidates) != 0 {
		t.Error(found)
	}
	found := Evaluate(rules, []Media{movie}, History{"movie:tmdb:1": {Last: ago(400)}}, now)
	if len(found.Candidates) != 1 || !found.Candidates[0].Watched || found.Size != 5 {
		t.Error(found)
	}
}

// item is what the fake Jellyfin answers.
type item = map[string]any

func TestJellyfin(t *testing.T) {
	// The same movie in two libraries, played in one by one user.
	libraries := map[string][]item{
		"a": {
			{"Id": "1", "Type": "Movie", "ProviderIds": item{"Tmdb": "7"}, "UserData": item{}},
			{"Id": "s", "Type": "Series", "ProviderIds": item{"Tvdb": "9"}, "UserData": item{}},
			{"Id": "s1", "Type": "Season", "SeriesId": "s", "UserData": item{"IsFavorite": true}},
			{"Id": "e", "Type": "Episode", "SeriesId": "s", "ParentIndexNumber": 1, "IndexNumber": 1,
				"UserData": item{"PlaybackPositionTicks": 5}},
			{"Id": "lost", "Type": "Episode", "UserData": item{}},
		},
		"b": {
			{"Id": "2", "Type": "Movie", "ProviderIds": item{"Tmdb": "7"}, "UserData": item{"Played": true}},
			{"Id": "3", "Type": "Series", "ProviderIds": item{"Tvdb": "9"}, "UserData": item{}},
			{"Id": "e2", "Type": "Episode", "SeriesId": "3", "ParentIndexNumber": 1, "IndexNumber": 2,
				"UserData": item{}},
		},
	}
	broken := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != `MediaBrowser Token="key"` || r.URL.Path == broken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.URL.Path == "/Users" {
			_ = json.NewEncoder(w).Encode([]item{{"Id": "a"}, {"Id": "b"}})
			return
		}
		list := libraries[r.URL.Query().Get("userId")]
		start, _ := strconv.Atoi(r.URL.Query().Get("startIndex"))
		total := len(list)
		if broken == "short" {
			total++
		}
		// Two items at a time, to make the reader page.
		page := list[min(start, len(list)):min(start+2, len(list))]
		_ = json.NewEncoder(w).Encode(item{"Items": page, "TotalRecordCount": total})
	}))
	defer server.Close()
	address, _ := url.Parse(server.URL)
	read := func() (History, error) { return Jellyfin(t.Context(), server.Client(), address, "key", now) }

	history, err := read()
	if err != nil {
		t.Fatal(err)
	}
	movie, show := history["movie:tmdb:7"], history["series:tvdb:9"]
	if !movie.Last.Equal(now) || !show.Favourite || len(show.Seasons[1].Episodes) != 2 || !show.Last.Equal(now) {
		t.Errorf("%+v %+v", movie, show)
	}
	other := History{}
	other.Merge(history)
	other.Merge(history)
	if len(other["series:tvdb:9"].Seasons[1].Episodes) != 2 {
		t.Error(other)
	}

	for _, broken = range []string{"/Users", "/Items", "short"} {
		if _, err := read(); err == nil {
			t.Error("read despite", broken)
		}
	}
	broken = ""
	// An empty series that Jellyfin calls played is no playback.
	libraries = map[string][]item{"a": {
		{"Id": "s", "Type": "Series", "ProviderIds": item{"Tvdb": "9"}, "UserData": item{"Played": true}},
	}}
	if _, err := read(); !errors.Is(err, ErrNoHistory) {
		t.Error(err)
	}
}
