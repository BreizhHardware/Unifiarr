package cleanup

import (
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
