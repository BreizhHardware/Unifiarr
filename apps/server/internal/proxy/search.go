package proxy

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"sync"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// Found is a result of a search, with the instances that already hold it.
type Found struct {
	Title
	// ExternalID is the TVDB identifier of a series, or the TMDB one of a movie.
	ExternalID int `json:"externalId"`
}

// lookupPoster is the address of the artwork of a search result, which the
// instance may not hold yet.
func (r resource) lookupPoster(instanceID string) string {
	for _, image := range r.Images {
		index := strings.Index(strings.ToLower(image.URL), "/mediacoverproxy/")
		if image.CoverType == "poster" && index >= 0 {
			return "/api/instances/" + instanceID + image.URL[index:]
		}
	}
	return r.poster(instanceID)
}

func (a *API) lookup(ctx context.Context, instance config.Instance, term string) ([]resource, string, error) {
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	version, err := a.version(ctx, instance)
	if err != nil {
		return nil, "", err
	}
	var result []resource
	err = a.query(ctx, instance, &result, url.Values{"term": {term}},
		"api", version, resourceName(instance.Type), "lookup")
	return result, version, err
}

// search looks for series and movies to add through every instance at once.
func (a *API) search(w http.ResponseWriter, r *http.Request) {
	term := strings.TrimSpace(r.URL.Query().Get("term"))
	if term == "" {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	found := make([][]resource, len(a.instances))
	failures := make([]error, len(a.instances))
	versions := make([]string, len(a.instances))
	var requests sync.WaitGroup
	for index, instance := range a.instances {
		if instance.Type != config.Prowlarr {
			requests.Go(func() {
				found[index], versions[index], failures[index] = a.lookup(r.Context(), instance, term)
			})
		}
	}
	requests.Wait()

	results := []*Found{}
	byKey := map[string]*Found{}
	unavailable := []Unavailable{}
	longest := 0
	for index, instance := range a.instances {
		if err := failures[index]; err != nil {
			unavailable = append(unavailable, Unavailable{InstanceID: instance.ID, Error: err.Error()})
			found[index] = nil
		}
		longest = max(longest, len(found[index]))
	}
	// By rank, so that the order of relevance of each instance is kept.
	for rank := range longest {
		for index, instance := range a.instances {
			if rank >= len(found[index]) {
				continue
			}
			value := found[index][rank]
			external := value.TmdbID
			if instance.Type == config.Sonarr {
				external = value.TvdbID
			}
			// Without it, a result cannot be added.
			if external == 0 {
				continue
			}
			title := value.title(instance)
			existing := byKey[title.Key]
			if existing == nil {
				title.Poster = value.lookupPoster(instance.ID)
				existing = &Found{Title: title, ExternalID: external}
				byKey[title.Key] = existing
				results = append(results, existing)
			}
			// Results that the instance holds carry their identifier.
			if value.ID > 0 {
				held := value.copy(instance)
				held.APIVersion = versions[index]
				existing.Copies = append(existing.Copies, held)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": results, "unavailable": unavailable})
}
