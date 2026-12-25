package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
)

// bulk is what the editors of the applications receive.
type bulk struct {
	SeriesIDs []int `json:"seriesIds"`
	MovieIDs  []int `json:"movieIds"`
}

// edit changes or deletes several series or movies.
func (app *server) edit(w http.ResponseWriter, r *http.Request, name string) {
	data, err := io.ReadAll(io.LimitReader(r.Body, maxBody))
	var input bulk
	var values item
	if err != nil || json.Unmarshal(data, &input) != nil || json.Unmarshal(data, &values) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ids := append(input.SeriesIDs, input.MovieIDs...)
	chosen := func(value item) bool {
		id, _ := value["id"].(int)
		return slices.Contains(ids, id)
	}
	if r.Method == http.MethodDelete {
		app.collections[name] = slices.DeleteFunc(app.collections[name], func(value item) bool {
			if !chosen(value) {
				return false
			}
			app.forget(name, value)
			return true
		})
		answer(w, http.StatusOK, item{})
		return
	}
	for _, value := range app.collections[name] {
		if !chosen(value) {
			continue
		}
		for field, change := range values {
			switch field {
			case "seriesIds", "movieIds", "applyTags", "moveFiles":
			default:
				value[field] = change
			}
		}
	}
	answer(w, http.StatusAccepted, []item{})
}

// seasonPass changes which seasons of several series are monitored.
func (app *server) seasonPass(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Series []struct {
			ID int `json:"id"`
		} `json:"series"`
		Options struct {
			Monitor string `json:"monitor"`
		} `json:"monitoringOptions"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, chosen := range input.Series {
		for _, series := range app.collections["series"] {
			if series["id"] != chosen.ID {
				continue
			}
			seasons, _ := series["seasons"].([]item)
			for _, season := range seasons {
				season["monitored"] = input.Options.Monitor != "none"
			}
		}
	}
	answer(w, http.StatusAccepted, item{})
}
