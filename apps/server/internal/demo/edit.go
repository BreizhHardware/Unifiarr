package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
)

// editCollections changes what is given on the chosen collections.
func (app *server) editCollections(w http.ResponseWriter, r *http.Request) {
	var input item
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	chosen, _ := input["collectionIds"].([]any)
	delete(input, "collectionIds")
	for _, collection := range app.collections["collection"] {
		id, _ := collection["id"].(int)
		if slices.Contains(chosen, any(float64(id))) {
			for name, value := range input {
				collection[name] = value
			}
		}
	}
	answer(w, http.StatusAccepted, []item{})
}

// forget removes what depended on an item that is about to be deleted.
func (app *server) forget(name string, value item) {
	owner := map[string]string{"series": "seriesId", "movie": "movieId"}[name]
	if owner != "" {
		for _, list := range []string{"episode", "episodefile", "moviefile", "extrafile", "credit", "alttitle"} {
			app.collections[list] = slices.DeleteFunc(app.collections[list], func(other item) bool {
				return other[owner] == value["id"]
			})
		}
	}
	// A title or an episode no longer has the file that is deleted.
	for list, key := range map[string]string{"episodefile": "episodeFileId", "moviefile": "movieId"} {
		if name != list {
			continue
		}
		holders, match := "episode", func(holder item) bool { return holder[key] == value["id"] }
		if list == "moviefile" {
			holders, match = "movie", func(holder item) bool { return holder["id"] == value[key] }
		}
		for _, holder := range app.collections[holders] {
			if match(holder) {
				holder["hasFile"] = false
				delete(holder, "movieFile")
			}
		}
	}
}
