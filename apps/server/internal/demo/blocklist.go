package demo

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// blocked fills the blocklist: one release of each of the first two titles.
func (app *server) blocked(now time.Time) {
	name, key := "movie", "movieId"
	if app.kind == config.Sonarr {
		name, key = "series", "seriesId"
	}
	list := []item{}
	for index, title := range app.collections[name] {
		if index == 2 {
			break
		}
		list = append(list, item{
			"id": index + 1, key: title["id"], name: title, "sourceTitle": title["title"].(string) + " CAM",
			"date":     now.Add(-time.Duration(index) * time.Hour).UTC().Format(time.RFC3339),
			"protocol": "torrent", "indexer": "Demo Indexer", "message": "Refused in the demonstration.",
			"quality": item{"quality": item{"name": "CAM"}},
		})
	}
	app.collections["blocklist"] = list
}

// blocklist answers the routes under blocklist.
func (app *server) blocklist(w http.ResponseWriter, r *http.Request, route string) {
	list := app.collections["blocklist"]
	switch {
	case route == "blocklist" && r.Method == http.MethodGet:
		protocol := r.URL.Query().Get("protocols")
		records := slices.DeleteFunc(slices.Clone(list), func(value item) bool {
			return protocol != "" && value["protocol"] != protocol
		})
		answer(w, http.StatusOK, paged(records, r.URL.Query()))
	case r.Method == http.MethodDelete:
		ids := selected(r, strings.TrimPrefix(route, "blocklist/"))
		app.collections["blocklist"] = slices.DeleteFunc(list, func(value item) bool { return slices.Contains(ids, value["id"].(int)) })
		answer(w, http.StatusOK, item{})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}
