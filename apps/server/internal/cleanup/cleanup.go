// Package cleanup finds the media nobody watches any more.
//
// When in doubt, a title is kept: unknown to the media server, incomplete there,
// or played at an unknown date.
package cleanup

import (
	"slices"
	"strconv"
	"strings"
	"time"
)

// Scope is what a series is judged by.
const (
	BySeason = "season"
	BySeries = "series"
)

// What becomes of a title once its files are deleted.
const (
	// Unmonitor it, so that it is not downloaded again.
	Unmonitor = "unmonitor"
	// Remove it and keep lists from adding it back. A season is unmonitored.
	Exclude = "exclude"
	// Leave it monitored.
	KeepMonitored = "keep"
)

// Rules are what the user decides about the cleanup.
type Rules struct {
	// The cleanup is off until turned on.
	Enabled bool `json:"enabled"`
	// The instances it looks at.
	Instances []string `json:"instances"`
	// Days since the last playback, by anyone.
	WatchedDays int `json:"watchedDays"`
	// Days since a never played file was added; 0 keeps them all.
	UnwatchedDays       int      `json:"unwatchedDays"`
	SeriesScope         string   `json:"seriesScope"`
	ProtectFavourites   bool     `json:"protectFavourites"`
	ExcludedTags        []string `json:"excludedTags"`
	ExcludedCollections []string `json:"excludedCollections"`
	After               string   `json:"after"`
	// The most deletions in one go.
	MaxPerRun int `json:"maxPerRun"`
	// Delete without being asked, once a title has waited the grace period.
	Automatic bool `json:"automatic"`
	GraceDays int  `json:"graceDays"`
}

// Defaults are the rules before the user chooses any.
func Defaults() Rules {
	return Rules{
		Instances: []string{}, WatchedDays: 90, SeriesScope: BySeason, ProtectFavourites: true,
		ExcludedTags: []string{}, ExcludedCollections: []string{}, After: Unmonitor, MaxPerRun: 10,
		GraceDays: 7,
	}
}

// Valid tells whether the rules make sense.
func (r Rules) Valid() bool {
	return r.WatchedDays > 0 && r.UnwatchedDays >= 0 && r.MaxPerRun > 0 && r.GraceDays > 0 &&
		(r.SeriesScope == BySeason || r.SeriesScope == BySeries) &&
		(r.After == Unmonitor || r.After == Exclude || r.After == KeepMonitored)
}

// Files are the files of a movie, or of one season.
type Files struct {
	Season int
	Count  int
	Size   int64
	Added  time.Time
	// The identifiers of the files in the instance.
	IDs []int
}

// Media is a title as its instance holds it.
type Media struct {
	Instance string
	ID       int
	Series   bool
	Title    string
	Year     int
	// Identifiers shared with the media server; 0 or empty when unknown.
	TMDB, TVDB int
	IMDB       string
	Tags       []string
	Collection string
	// Hearted in Unifiarr.
	Favourite bool
	// One entry for a movie, one per season for a series.
	Files []Files
}

// Season is what was played of a season.
type Season struct {
	// The latest playback, zero when never played.
	Last time.Time
	// The episodes the media server holds.
	Episodes map[int]bool
}

// Watch is what the media server knows about a title, all users together.
type Watch struct {
	Favourite bool
	Last      time.Time
	Seasons   map[int]*Season
}

// History is what was watched, by key: see Keys.
type History map[string]*Watch

// Key names a title by an identifier: "movie", "tmdb", "12".
func Key(series bool, source, id string) string {
	kind := "movie"
	if series {
		kind = "series"
	}
	return kind + ":" + source + ":" + strings.ToLower(id)
}

// Keys are the identifiers of a title, the most reliable first.
func (m Media) Keys() []string {
	var keys []string
	add := func(source string, id int) {
		if id > 0 {
			keys = append(keys, Key(m.Series, source, strconv.Itoa(id)))
		}
	}
	if m.Series {
		add("tvdb", m.TVDB)
	}
	add("tmdb", m.TMDB)
	if m.IMDB != "" {
		keys = append(keys, Key(m.Series, "imdb", m.IMDB))
	}
	return keys
}

// Candidate is what the rules would delete.
type Candidate struct {
	Instance string `json:"instanceId"`
	ID       int    `json:"id"`
	Title    string `json:"title"`
	Year     int    `json:"year,omitempty"`
	// The season, when a series is judged by season.
	Season *int  `json:"season,omitempty"`
	Size   int64 `json:"size"`
	// Watched tells whether it was played; Since is then the latest playback,
	// otherwise the day it was added.
	Watched bool      `json:"watched"`
	Since   time.Time `json:"since"`
	Series  bool      `json:"series"`
	// Identifiers shared with Seerr.
	TMDB, TVDB int `json:"-"`
	// The files judged, the only ones a deletion removes.
	Files []int `json:"-"`
}

// Result is what a dry run finds.
type Result struct {
	Candidates []Candidate `json:"candidates"`
	Size       int64       `json:"size"`
	// Titles kept because the media server does not know them well enough.
	Unmatched int `json:"unmatched"`
}

// Evaluate applies the rules.
func Evaluate(rules Rules, library []Media, history History, now time.Time) Result {
	result := Result{Candidates: []Candidate{}}
	for _, media := range library {
		if len(media.Files) == 0 || excluded(rules, media) {
			continue
		}
		var watch *Watch
		for _, key := range media.Keys() {
			if watch = history[key]; watch != nil {
				break
			}
		}
		if watch == nil {
			result.Unmatched++
			continue
		}
		if rules.ProtectFavourites && (watch.Favourite || media.Favourite) {
			continue
		}
		for _, candidate := range judge(rules, media, *watch, now, &result.Unmatched) {
			result.Candidates = append(result.Candidates, candidate)
			result.Size += candidate.Size
		}
	}
	slices.SortStableFunc(result.Candidates, func(a, b Candidate) int { return a.Since.Compare(b.Since) })
	return result
}

func excluded(rules Rules, media Media) bool {
	same := func(a string) func(string) bool {
		return func(b string) bool { return strings.EqualFold(a, b) }
	}
	if media.Collection != "" && slices.ContainsFunc(rules.ExcludedCollections, same(media.Collection)) {
		return true
	}
	return slices.ContainsFunc(media.Tags, func(tag string) bool {
		return slices.ContainsFunc(rules.ExcludedTags, same(tag))
	})
}

func judge(rules Rules, media Media, watch Watch, now time.Time, unmatched *int) []Candidate {
	candidate := Candidate{
		Instance: media.Instance, ID: media.ID, Title: media.Title, Year: media.Year, Series: media.Series,
		TMDB: media.TMDB, TVDB: media.TVDB,
	}
	// Old tells whether a date is older than a number of days.
	old := func(date time.Time, days int) bool {
		return !date.IsZero() && now.Sub(date) > time.Duration(days)*24*time.Hour
	}
	// due fills the candidate from the playback and the date the files were added.
	due := func(c Candidate, last, added time.Time) (Candidate, bool) {
		if last.IsZero() {
			c.Since = added
			return c, rules.UnwatchedDays > 0 && old(added, rules.UnwatchedDays)
		}
		c.Watched, c.Since = true, last
		// A file added after the last playback gets the same delay.
		return c, old(last, rules.WatchedDays) && old(added, rules.WatchedDays)
	}

	if !media.Series {
		candidate.Size, candidate.Files = media.Files[0].Size, media.Files[0].IDs
		if found, ok := due(candidate, watch.Last, media.Files[0].Added); ok {
			return []Candidate{found}
		}
		return nil
	}

	// Episodes missing from the media server could have been watched elsewhere.
	complete := func(files Files) bool {
		season := watch.Seasons[files.Season]
		return season != nil && len(season.Episodes) >= files.Count
	}
	if rules.SeriesScope == BySeries {
		var added time.Time
		for _, files := range media.Files {
			if !complete(files) {
				*unmatched++
				return nil
			}
			candidate.Size += files.Size
			candidate.Files = append(candidate.Files, files.IDs...)
			if files.Added.After(added) {
				added = files.Added
			}
		}
		if found, ok := due(candidate, watch.Last, added); ok {
			return []Candidate{found}
		}
		return nil
	}

	// Someone is watching from the earliest season played lately: it and the
	// following ones stay.
	watching := -1
	for number, season := range watch.Seasons {
		if !season.Last.IsZero() && !old(season.Last, rules.WatchedDays) && (watching < 0 || number < watching) {
			watching = number
		}
	}
	var found []Candidate
	for _, files := range media.Files {
		if watching >= 0 && files.Season >= watching {
			continue
		}
		if !complete(files) {
			*unmatched++
			continue
		}
		season := candidate
		number := files.Season
		season.Season, season.Size, season.Files = &number, files.Size, files.IDs
		if due, ok := due(season, watch.Seasons[number].Last, files.Added); ok {
			found = append(found, due)
		}
	}
	return found
}

// Merge adds what another media server knows.
func (h History) Merge(other History) {
	for key, watch := range other {
		h.add(key, watch)
	}
}

// add files what is known of a title under a key. The copies that several
// libraries hold add up, into a new value: the ones given are left alone.
func (h History) add(key string, watch *Watch) {
	sum := &Watch{Seasons: map[int]*Season{}}
	for _, part := range []*Watch{h[key], watch} {
		if part == nil {
			continue
		}
		sum.Favourite = sum.Favourite || part.Favourite
		if part.Last.After(sum.Last) {
			sum.Last = part.Last
		}
		for number, season := range part.Seasons {
			known := sum.Seasons[number]
			if known == nil {
				known = &Season{Episodes: map[int]bool{}}
				sum.Seasons[number] = known
			}
			for episode := range season.Episodes {
				known.Episodes[episode] = true
			}
			if season.Last.After(known.Last) {
				known.Last = season.Last
			}
		}
	}
	h[key] = sum
}
