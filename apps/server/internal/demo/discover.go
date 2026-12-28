package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
)

// suggestions is the fictional content of the discovery page.
func (app *server) suggestions() []item {
	names := []string{"Tidewater Road", "A Lantern for June", "The Salt Meridian"}
	sources := []string{"isRecommendation", "isTrending", "isPopular"}
	result := []item{}
	for index, name := range names {
		id := 950 + index
		value := item{
			"title": name, "sortTitle": name, "tmdbId": id, "year": 2023, "status": "released",
			"overview": "A fictional suggestion of the demonstration.", "images": []item{},
			"isExisting": containsTitle(app.collections["movie"], name), "isExcluded": slices.Contains(app.excluded, id),
			"isRecommendation": false, "isTrending": false, "isPopular": false, "lists": []int{},
		}
		value[sources[index]] = true
		result = append(result, value)
	}
	return result
}

func (app *server) exclude(w http.ResponseWriter, r *http.Request) {
	var input []struct {
		TmdbID int `json:"tmdbId"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, value := range input {
		app.excluded = append(app.excluded, value.TmdbID)
	}
	answer(w, http.StatusOK, []item{})
}
