package proxy

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// libraryTimeout is longer than the health one: large libraries take a while.
const libraryTimeout = time.Minute

// Copy is one title as an instance holds it. (InstanceID, ID) identifies it.
type Copy struct {
	InstanceID       string    `json:"instanceId"`
	APIVersion       string    `json:"apiVersion"`
	ID               int       `json:"id"`
	TitleSlug        string    `json:"titleSlug"`
	Monitored        bool      `json:"monitored"`
	QualityProfileID int       `json:"qualityProfileId"`
	Tags             []int     `json:"tags"`
	Added            time.Time `json:"added"`
	SizeOnDisk       int64     `json:"sizeOnDisk"`
	// FileCount of the ExpectedCount files are there: episodes, or the movie.
	FileCount     int `json:"fileCount"`
	ExpectedCount int `json:"expectedCount"`
	// The names behind the tags and the profile, which the filters compare.
	TagNames []string `json:"tagNames"`
	Profile  string   `json:"profile,omitempty"`
}

// Title is a series or a movie, with every instance that holds it.
type Title struct {
	// Key is stable and unique in the library.
	Key       string   `json:"key"`
	Type      string   `json:"type"`
	Title     string   `json:"title"`
	SortTitle string   `json:"sortTitle"`
	Year      int      `json:"year"`
	Status    string   `json:"status"`
	Overview  string   `json:"overview"`
	Genres    []string `json:"genres"`
	Poster    string   `json:"poster,omitempty"`
	Copies    []Copy   `json:"copies"`
}

// Unavailable is an instance whose titles are missing from an answer.
type Unavailable struct {
	InstanceID string `json:"instanceId"`
	Error      string `json:"error"`
}

// resource holds what is read from a series of Sonarr or a movie of Radarr.
type resource struct {
	ID               int       `json:"id"`
	TvdbID           int       `json:"tvdbId"`
	TmdbID           int       `json:"tmdbId"`
	Title            string    `json:"title"`
	SortTitle        string    `json:"sortTitle"`
	TitleSlug        string    `json:"titleSlug"`
	Year             int       `json:"year"`
	Status           string    `json:"status"`
	Overview         string    `json:"overview"`
	Genres           []string  `json:"genres"`
	Monitored        bool      `json:"monitored"`
	QualityProfileID int       `json:"qualityProfileId"`
	Tags             []int     `json:"tags"`
	Added            time.Time `json:"added"`
	HasFile          bool      `json:"hasFile"`
	SizeOnDisk       int64     `json:"sizeOnDisk"`
	Statistics       struct {
		EpisodeCount     int   `json:"episodeCount"`
		EpisodeFileCount int   `json:"episodeFileCount"`
		SizeOnDisk       int64 `json:"sizeOnDisk"`
	} `json:"statistics"`
	Images []struct {
		CoverType string `json:"coverType"`
		URL       string `json:"url"`
	} `json:"images"`
}

// poster is the address of the artwork through this server. It goes through the
// API of the instance, which accepts its key.
func (r resource) poster(instanceID string) string {
	for _, image := range r.Images {
		// The address of the instance may hold a base path before this.
		index := strings.Index(strings.ToLower(image.URL), "/mediacover/")
		if image.CoverType == "poster" && index >= 0 {
			// The applications keep smaller copies of their posters.
			file := strings.Replace(image.URL[index+len("/mediacover/"):], "/poster.", "/poster-500.", 1)
			return "/api/instances/" + instanceID + "/api/v3/mediacover/" + file
		}
	}
	return ""
}

// title is the entry of a resource in the library, without its copy.
func (r resource) title(instance config.Instance) Title {
	kind, external, source := "movie", r.TmdbID, "tmdb"
	if instance.Type == config.Sonarr {
		kind, external, source = "series", r.TvdbID, "tvdb"
	}
	key := fmt.Sprintf("%s:%s:%d", kind, source, external)
	if external == 0 {
		// Without a shared identifier, nothing is grouped.
		key = fmt.Sprintf("%s:%s:%d", kind, instance.ID, r.ID)
	}
	return Title{
		Key: key, Type: kind, Title: r.Title, SortTitle: r.SortTitle, Year: r.Year,
		Status: r.Status, Overview: r.Overview, Genres: append([]string{}, r.Genres...),
		Poster: r.poster(instance.ID), Copies: []Copy{},
	}
}

func (r resource) copy(instance config.Instance) Copy {
	result := Copy{
		InstanceID: instance.ID, ID: r.ID, TitleSlug: r.TitleSlug, Monitored: r.Monitored,
		QualityProfileID: r.QualityProfileID, Tags: append([]int{}, r.Tags...), Added: r.Added,
		SizeOnDisk: r.SizeOnDisk, ExpectedCount: 1,
	}
	switch {
	case instance.Type == config.Sonarr:
		result.SizeOnDisk = r.Statistics.SizeOnDisk
		result.FileCount, result.ExpectedCount = r.Statistics.EpisodeFileCount, r.Statistics.EpisodeCount
	case r.HasFile:
		result.FileCount = 1
	}
	return result
}

func (a *API) resources(ctx context.Context, instance config.Instance) ([]resource, string, error) {
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	version, err := a.version(ctx, instance)
	if err != nil {
		return nil, "", err
	}
	var result []resource
	err = a.get(ctx, instance, &result, "api", version, resourceName(instance.Type))
	return result, version, err
}

// version is the API version used with an instance.
func (a *API) version(ctx context.Context, instance config.Instance) (string, error) {
	var info struct {
		Current string `json:"current"`
	}
	err := a.get(ctx, instance, &info, "api")
	return apiVersion(instance.Type, info.Current), err
}

func resourceName(kind config.Type) string {
	if kind == config.Sonarr {
		return "series"
	}
	return "movie"
}

// library merges the series and movies of every instance. An instance that does
// not answer is named, and does not hide the others.
func (a *API) library(w http.ResponseWriter, r *http.Request) {
	found := make([][]resource, len(a.instances))
	failures := make([]error, len(a.instances))
	versions := make([]string, len(a.instances))
	named := make([]names, len(a.instances))
	var requests sync.WaitGroup
	for index, instance := range a.instances {
		if instance.Type.HoldsTitles() {
			requests.Go(func() {
				found[index], versions[index], failures[index] = a.resources(r.Context(), instance)
				if failures[index] == nil {
					named[index] = a.names(r.Context(), instance, versions[index])
				}
			})
		}
	}
	requests.Wait()

	titles := []*Title{}
	byKey := map[string]*Title{}
	unavailable := []Unavailable{}
	// In the order of the configuration: the first holder describes the title.
	for index, instance := range a.instances {
		if err := failures[index]; err != nil {
			unavailable = append(unavailable, Unavailable{InstanceID: instance.ID, Error: err.Error()})
			continue
		}
		for _, value := range found[index] {
			title := value.title(instance)
			existing := byKey[title.Key]
			if existing == nil {
				existing = &title
				byKey[title.Key] = existing
				titles = append(titles, existing)
			}
			held := value.copy(instance)
			held.APIVersion = versions[index]
			held.TagNames, held.Profile = []string{}, named[index].profiles[held.QualityProfileID]
			for _, tag := range held.Tags {
				if label, ok := named[index].tags[tag]; ok {
					held.TagNames = append(held.TagNames, label)
				}
			}
			existing.Copies = append(existing.Copies, held)
		}
	}
	slices.SortFunc(titles, func(a, b *Title) int {
		return cmp.Or(
			cmp.Compare(strings.ToLower(a.SortTitle), strings.ToLower(b.SortTitle)),
			cmp.Compare(a.Year, b.Year),
			cmp.Compare(a.Key, b.Key),
		)
	})
	writeJSON(w, http.StatusOK, map[string]any{"titles": titles, "unavailable": unavailable})
}

// names are what the identifiers of an instance stand for.
type names struct{ tags, profiles map[int]string }

// names reads the tags and quality profiles of an instance. Without them the
// library is still shown, its filters only know less.
func (a *API) names(ctx context.Context, instance config.Instance, version string) names {
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	found := names{tags: map[int]string{}, profiles: map[int]string{}}
	var tags []struct {
		ID    int    `json:"id"`
		Label string `json:"label"`
	}
	if a.get(ctx, instance, &tags, "api", version, "tag") == nil {
		for _, tag := range tags {
			found.tags[tag.ID] = tag.Label
		}
	}
	var profiles []struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	}
	if a.get(ctx, instance, &profiles, "api", version, "qualityprofile") == nil {
		for _, profile := range profiles {
			found.profiles[profile.ID] = profile.Name
		}
	}
	return found
}
