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
