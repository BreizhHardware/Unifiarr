package proxy

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// maxRange bounds what one calendar request asks the instances for.
const maxRange = 100 * 24 * time.Hour

// Holder is one instance that has a calendar entry.
type Holder struct {
	InstanceID string `json:"instanceId"`
	// TitleID is the series or the movie on that instance.
	TitleID int `json:"titleId"`
	// ID is the episode or the movie itself.
	ID        int  `json:"id"`
	HasFile   bool `json:"hasFile"`
	Monitored bool `json:"monitored"`
}

// Entry is the airing of an episode or a release of a movie.
type Entry struct {
	Key   string    `json:"key"`
	Type  string    `json:"type"`
	Date  time.Time `json:"date"`
	Title string    `json:"title"`
	// Release is air, cinema, digital or physical.
	Release       string   `json:"release"`
	SeasonNumber  int      `json:"seasonNumber"`
	EpisodeNumber int      `json:"episodeNumber"`
	EpisodeTitle  string   `json:"episodeTitle,omitempty"`
	Holders       []Holder `json:"holders"`
}

// event holds what is read from the calendar of Sonarr or Radarr.
type event struct {
	ID        int    `json:"id"`
	Title     string `json:"title"`
	Monitored bool   `json:"monitored"`
	HasFile   bool   `json:"hasFile"`
	// Episodes of Sonarr.
	SeriesID      int        `json:"seriesId"`
	SeasonNumber  int        `json:"seasonNumber"`
	EpisodeNumber int        `json:"episodeNumber"`
	AirDateUtc    *time.Time `json:"airDateUtc"`
	Series        struct {
		Title  string `json:"title"`
		TvdbID int    `json:"tvdbId"`
	} `json:"series"`
	// Movies of Radarr.
	TmdbID          int        `json:"tmdbId"`
	InCinemas       *time.Time `json:"inCinemas"`
	DigitalRelease  *time.Time `json:"digitalRelease"`
	PhysicalRelease *time.Time `json:"physicalRelease"`
}

// entries are what an event puts in the calendar between two instants.
func (e event) entries(instance config.Instance, start, end time.Time) []Entry {
	holder := Holder{
		InstanceID: instance.ID, TitleID: e.ID, ID: e.ID, HasFile: e.HasFile, Monitored: e.Monitored,
	}
	var result []Entry
	add := func(date *time.Time, entry Entry) {
		if date == nil || date.Before(start) || date.After(end) {
			return
		}
		entry.Date, entry.Holders = *date, []Holder{holder}
		result = append(result, entry)
	}
	// Without a shared identifier, nothing is grouped.
	shared := func(external, id int) string {
		if external == 0 {
			return fmt.Sprintf("%s:%d", instance.ID, id)
		}
		return fmt.Sprint(external)
	}
	if instance.Type == config.Sonarr {
		holder.TitleID = e.SeriesID
		add(e.AirDateUtc, Entry{
			Key:  fmt.Sprintf("episode:%s:%d:%d", shared(e.Series.TvdbID, e.SeriesID), e.SeasonNumber, e.EpisodeNumber),
			Type: "series", Title: e.Series.Title, Release: "air",
			SeasonNumber: e.SeasonNumber, EpisodeNumber: e.EpisodeNumber, EpisodeTitle: e.Title,
		})
		return result
	}
	for release, date := range map[string]*time.Time{
		"cinema": e.InCinemas, "digital": e.DigitalRelease, "physical": e.PhysicalRelease,
	} {
		add(date, Entry{
			Key:  fmt.Sprintf("movie:%s:%s", shared(e.TmdbID, e.ID), release),
			Type: "movie", Title: e.Title, Release: release,
		})
	}
	return result
}

func (a *API) scheduled(ctx context.Context, instance config.Instance, start, end time.Time) ([]event, error) {
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	var info struct {
		Current string `json:"current"`
	}
	if err := a.get(ctx, instance, &info, "api"); err != nil {
		return nil, err
	}
	version := apiVersion(instance.Type, info.Current)
	// Everything is asked for: the browser chooses what to hide.
	parameters := url.Values{"start": {start.Format(time.RFC3339)}, "end": {end.Format(time.RFC3339)}}
	switch {
	case version == "v5":
		parameters.Set("includeUnmonitored", "true")
		parameters.Set("includeSubresources", "series")
	case instance.Type == config.Sonarr:
		parameters.Set("unmonitored", "true")
		parameters.Set("includeSeries", "true")
	default:
		parameters.Set("unmonitored", "true")
	}
	var result []event
	err := a.query(ctx, instance, &result, parameters, "api", version, "calendar")
	return result, err
}

// calendar merges the calendars of every instance between start and end.
func (a *API) calendar(w http.ResponseWriter, r *http.Request) {
	start, startErr := time.Parse(time.RFC3339, r.URL.Query().Get("start"))
	end, endErr := time.Parse(time.RFC3339, r.URL.Query().Get("end"))
	if startErr != nil || endErr != nil || end.Before(start) || end.Sub(start) > maxRange {
		writeError(w, http.StatusBadRequest, "invalid_range")
		return
	}
	found := make([][]event, len(a.instances))
	failures := make([]error, len(a.instances))
	var requests sync.WaitGroup
	for index, instance := range a.instances {
		if instance.Type != config.Prowlarr {
			requests.Go(func() { found[index], failures[index] = a.scheduled(r.Context(), instance, start, end) })
		}
	}
	requests.Wait()

	entries := []*Entry{}
	byKey := map[string]*Entry{}
	unavailable := []Unavailable{}
	for index, instance := range a.instances {
		if err := failures[index]; err != nil {
			unavailable = append(unavailable, Unavailable{InstanceID: instance.ID, Error: err.Error()})
			continue
		}
		for _, value := range found[index] {
			for _, entry := range value.entries(instance, start, end) {
				existing := byKey[entry.Key]
				if existing == nil {
					byKey[entry.Key] = &entry
					entries = append(entries, &entry)
					continue
				}
				existing.Holders = append(existing.Holders, entry.Holders...)
			}
		}
	}
	slices.SortFunc(entries, func(a, b *Entry) int {
		return cmp.Or(a.Date.Compare(b.Date), cmp.Compare(a.Title, b.Title), cmp.Compare(a.Key, b.Key))
	})
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries, "unavailable": unavailable})
}
