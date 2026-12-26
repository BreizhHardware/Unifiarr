package demo

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// The numbers the applications give to the events of the demonstration.
var eventNumbers = map[string]string{"1": "grabbed", "3": "downloadFolderImported", "4": "downloadFailed"}

// events fills the history: the first titles were downloaded then imported.
func (app *server) events(now time.Time) {
	name, key := "movie", "movieId"
	if app.kind == config.Sonarr {
		name, key = "series", "seriesId"
	}
	history := []item{}
	for index, title := range app.collections[name] {
		for step, kind := range []string{"downloadFolderImported", "grabbed"} {
			value := item{
				"id": index*2 + step + 1, key: title["id"], name: title, "eventType": kind,
				"sourceTitle": title["title"].(string) + " 1080p",
				"date":        now.Add(-time.Duration(index*24+step) * time.Hour).UTC().Format(time.RFC3339),
				"quality":     item{"quality": item{"name": "WEBDL-1080p"}},
				"data":        item{"indexer": "Demo Indexer"},
			}
			if app.kind == config.Sonarr {
				value["episodeId"] = (index+1)*100 + 0
				value["episode"] = item{"seasonNumber": 1, "episodeNumber": 1}
			}
			history = append(history, value)
		}
	}
	app.collections["history"] = history
}

// history answers the routes under history.
func (app *server) history(w http.ResponseWriter, r *http.Request, route string) {
	all, query := app.collections["history"], r.URL.Query()
	if last, failed := strings.CutPrefix(route, "history/failed/"); failed && r.Method == http.MethodPost {
		id, _ := strconv.Atoi(last)
		for _, value := range all {
			if value["id"] == id {
				value["eventType"] = "downloadFailed"
			}
		}
		answer(w, http.StatusOK, item{})
		return
	}
	// The demonstration keeps one season of history, on the first episode.
	records := slices.DeleteFunc(slices.Clone(all), func(value item) bool {
		for _, name := range []string{"seriesId", "movieId", "episodeId"} {
			if id, err := strconv.Atoi(query.Get(name)); err == nil && value[name] != id {
				return true
			}
		}
		season := query.Get("seasonNumber")
		kind := query.Get("eventType")
		return season != "" && season != "1" || kind != "" && value["eventType"] != eventNumbers[kind]
	})
	if route == "history" {
		answer(w, http.StatusOK, paged(records, query))
		return
	}
	answer(w, http.StatusOK, records)
}
