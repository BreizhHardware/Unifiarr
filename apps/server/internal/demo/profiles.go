package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// qualities are those a demonstration profile accepts.
func qualities() []item {
	return []item{
		{"quality": item{"id": 1, "name": "SDTV"}, "items": []item{}, "allowed": false},
		{"quality": item{"id": 3, "name": "WEBDL-1080p"}, "items": []item{}, "allowed": true},
		{"quality": item{"id": 7, "name": "Bluray-1080p"}, "items": []item{}, "allowed": true},
	}
}

func condition() item {
	return item{
		"name": "Title", "implementation": "ReleaseTitleSpecification", "implementationName": "Release Title",
		"negate": false, "required": true,
		"fields": []item{{"name": "value", "label": "Regular Expression", "type": "textbox", "value": "demo"}},
	}
}

// profileData fills what the profile screens list.
func (app *server) profileData() {
	if app.kind == config.Prowlarr {
		for _, profile := range app.collections["appprofile"] {
			profile["enableRss"], profile["minimumSeeders"] = true, 1
		}
		return
	}
	for _, profile := range app.collections["qualityprofile"] {
		profile["upgradeAllowed"], profile["cutoff"], profile["items"] = true, 7, qualities()
		profile["minFormatScore"], profile["cutoffFormatScore"], profile["minUpgradeFormatScore"] = 0, 100, 1
		profile["formatItems"] = []item{{"format": 1, "name": "Demo format", "score": 10}}
	}
	app.collections["delayprofile"] = []item{
		{"id": 1, "order": 1, "enableUsenet": true, "enableTorrent": true, "preferredProtocol": "usenet", "usenetDelay": 0, "tags": []int{}},
		{"id": 2, "order": 2, "enableUsenet": false, "enableTorrent": true, "preferredProtocol": "torrent", "usenetDelay": 60, "tags": []int{1}},
	}
	app.collections["releaseprofile"] = []item{{"id": 1, "name": "Demo words", "enabled": true, "required": []string{"proper"}, "ignored": []string{}, "tags": []int{}}}
	app.collections["remotepathmapping"] = []item{{"id": 1, "host": "client.demo.invalid", "remotePath": "/downloads/", "localPath": "/media/"}}
	app.collections["customformat"] = []item{{"id": 1, "name": "Demo format", "includeCustomFormatWhenRenaming": false, "specifications": []item{condition()}}}
	app.collections["autotagging"] = []item{{"id": 1, "name": "Demo rule", "removeTagsAutomatically": false, "tags": []int{1}, "specifications": []item{condition()}}}
	excluded := item{"id": 1, "title": "Excluded show", "tvdbId": 42}
	if app.kind == config.Radarr {
		excluded = item{"id": 1, "movieTitle": "Excluded movie", "tmdbId": 42, "movieYear": 2020}
		app.collections["exclusions"] = []item{excluded}
	} else {
		app.collections["importlistexclusion"] = []item{excluded}
	}
	app.collections["qualitydefinition"] = []item{{"id": 1, "title": "SDTV", "quality": item{"id": 1, "name": "SDTV"}, "minSize": 2, "maxSize": 100}}
}

// bulkList changes or deletes several entries of a plain list.
func (app *server) bulkList(w http.ResponseWriter, r *http.Request, name string) {
	var input struct {
		IDs     []int `json:"ids"`
		Include *bool `json:"includeCustomFormatWhenRenaming"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	var kept []item
	for _, entry := range app.collections[name] {
		id, _ := entry["id"].(int)
		if slices.Contains(input.IDs, id) {
			if r.Method == http.MethodDelete {
				continue
			}
			entry["includeCustomFormatWhenRenaming"] = input.Include != nil && *input.Include
		}
		kept = append(kept, entry)
	}
	app.collections[name] = kept
	answer(w, http.StatusOK, []item{})
}

// profile answers what the profile screens ask besides plain lists. It tells
// whether the route was one of those.
func (app *server) profile(w http.ResponseWriter, r *http.Request, route string) bool {
	switch {
	case route == "customformat/bulk",
		route == "importlistexclusion/bulk",
		route == "exclusions/bulk" && r.Method == http.MethodDelete:
		app.bulkList(w, r, strings.TrimSuffix(route, "/bulk"))
	case route == "customformat/schema", route == "autotagging/schema":
		answer(w, http.StatusOK, []item{condition()})
	case route == "exclusions/paged", route == "importlistexclusion/paged":
		name := strings.TrimSuffix(route, "/paged")
		answer(w, http.StatusOK, item{"records": app.collections[name], "totalRecords": len(app.collections[name])})
	case strings.HasPrefix(route, "delayprofile/reorder/"):
		list := app.collections["delayprofile"]
		for _, profile := range list {
			// Two profiles are enough to show it: they swap places.
			profile["order"] = 3 - profile["order"].(int)
		}
		answer(w, http.StatusOK, list)
	case route == "qualitydefinition/update":
		var definitions []item
		if r.Method == http.MethodPut && json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&definitions) == nil {
			for _, definition := range definitions {
				// The identifiers stay those of the demonstration.
				if id, ok := definition["id"].(float64); ok {
					definition["id"] = int(id)
				}
			}
			app.collections["qualitydefinition"] = definitions
		}
		answer(w, http.StatusOK, app.collections["qualitydefinition"])
	default:
		return false
	}
	return true
}
