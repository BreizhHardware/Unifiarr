package demo

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
)

// The choices offered to correct a file.
func fileChoices(route string) (any, bool) {
	quality := func(id int, name string) item {
		return item{"quality": item{"id": id, "name": name}, "items": []item{}}
	}
	choices := map[string]any{
		"qualityprofile/schema": item{"items": []item{
			quality(1, "SDTV"),
			{"name": "WEB 1080p", "items": []item{quality(3, "WEBDL-1080p"), quality(7, "Bluray-1080p")}},
		}, "name": "", "cutoff": 3, "upgradeAllowed": false, "minFormatScore": 0, "cutoffFormatScore": 0,
			"minUpgradeFormatScore": 1, "formatItems": []item{}},
		"language":    []item{{"id": -2, "name": "Original"}, {"id": 1, "name": "English"}, {"id": 2, "name": "French"}},
		"indexerflag": []item{{"id": 1, "name": "Freeleech"}, {"id": 2, "name": "Halfleech"}},
	}
	choice, found := choices[route]
	return choice, found
}

// files changes or deletes several files at once.
func (app *server) files(w http.ResponseWriter, r *http.Request, name string) {
	body := io.LimitReader(r.Body, maxBody)
	var changes []item
	var chosen struct {
		Episodes []int `json:"episodeFileIds"`
		Movies   []int `json:"movieFileIds"`
	}
	var target any = &changes
	if r.Method == http.MethodDelete {
		target = &chosen
	}
	if json.NewDecoder(body).Decode(target) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, change := range changes {
		for _, file := range app.collections[name] {
			if id, _ := file["id"].(int); change["id"] == float64(id) {
				delete(change, "id")
				maps.Copy(file, change)
			}
		}
	}
	ids := append(chosen.Episodes, chosen.Movies...)
	app.collections[name] = slices.DeleteFunc(app.collections[name], func(file item) bool {
		id, _ := file["id"].(int)
		if !slices.Contains(ids, id) {
			return false
		}
		app.forget(name, file)
		return true
	})
	answer(w, http.StatusOK, []item{})
}

// renames proposes another name for every file of a series or a movie.
func (app *server) renames(query map[string][]string) []item {
	name, owner, key := "episodefile", "seriesId", "episodeFileId"
	if app.collections["movie"] != nil {
		name, owner, key = "moviefile", "movieId", "movieFileId"
	}
	list := []item{}
	for _, file := range matching(app.collections[name], query) {
		path, _ := file["relativePath"].(string)
		if file[owner] != nil {
			list = append(list, item{
				key: file["id"], "existingPath": path,
				"newPath": strings.TrimSuffix(path, ".mkv") + " [renamed].mkv",
			})
		}
	}
	return list
}
