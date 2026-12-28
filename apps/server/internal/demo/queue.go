package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// downloads fills the queue of an application: one download under way, one that
// cannot be imported and one release held back.
func (app *server) downloads() {
	name, key := "movie", "movieId"
	if app.kind == config.Sonarr {
		name, key = "series", "seriesId"
	}
	states := []item{
		{"status": "downloading", "trackedDownloadState": "downloading", "sizeleft": 500_000_000, "timeleft": "00:12:00"},
		{
			"status": "completed", "trackedDownloadStatus": "warning", "trackedDownloadState": "importBlocked",
			"sizeleft": 0, "downloadClientHasPostImportCategory": true,
			"statusMessages": []item{{"title": "Demo.Download", "messages": []string{"This problem is part of the demonstration."}}},
		},
		{"status": "delay", "sizeleft": 2_000_000_000},
	}
	queue := []item{}
	for index, title := range app.collections[name] {
		if index == len(states) {
			break
		}
		value := item{
			"id": index + 1, key: title["id"], name: title, "size": 2_000_000_000, "protocol": "torrent",
			"title": title["title"].(string) + " 1080p", "quality": item{"quality": item{"name": "WEBDL-1080p"}},
			"downloadClient": "Demo client", "downloadId": "demo-download-" + strconv.Itoa(index+1), "indexer": "Demo Indexer",
		}
		for field, state := range states[index] {
			value[field] = state
		}
		if app.kind == config.Sonarr {
			value["episode"] = item{"seasonNumber": 1, "episodeNumber": index + 1}
		}
		queue = append(queue, value)
	}
	app.collections["queue"] = queue
}

// queue answers the routes under queue.
func (app *server) queue(w http.ResponseWriter, r *http.Request, route string) {
	queue := app.collections["queue"]
	switch {
	case route == "queue" && r.Method == http.MethodGet:
		answer(w, http.StatusOK, queuePage(queue, r.URL.Query()))
	case route == "queue/details":
		answer(w, http.StatusOK, queue)
	case route == "queue/status":
		warnings := slices.ContainsFunc(queue, func(value item) bool { return value["trackedDownloadStatus"] == "warning" })
		answer(w, http.StatusOK, item{"totalCount": len(queue), "errors": false, "warnings": warnings})
	case r.Method == http.MethodPost && strings.HasPrefix(route, "queue/grab/"):
		ids := selected(r, strings.TrimPrefix(route, "queue/grab/"))
		for _, value := range queue {
			if slices.Contains(ids, value["id"].(int)) {
				value["status"] = "downloading"
			}
		}
		answer(w, http.StatusOK, item{})
	case r.Method == http.MethodDelete:
		ids := selected(r, strings.TrimPrefix(route, "queue/"))
		app.collections["queue"] = slices.DeleteFunc(queue, func(value item) bool { return slices.Contains(ids, value["id"].(int)) })
		answer(w, http.StatusOK, item{})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

// selected reads the identifier of the address, or those of the body for "bulk".
func selected(r *http.Request, last string) []int {
	if last != "bulk" {
		id, _ := strconv.Atoi(last)
		return []int{id}
	}
	var input struct {
		IDs []int `json:"ids"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input)
	return input.IDs
}

func queuePage(queue []item, query url.Values) item {
	records := []item{}
	for _, value := range queue {
		if (query.Get("status") == "" || value["status"] == query.Get("status")) &&
			(query.Get("protocol") == "" || value["protocol"] == query.Get("protocol")) {
			records = append(records, value)
		}
	}
	return paged(records, query)
}
