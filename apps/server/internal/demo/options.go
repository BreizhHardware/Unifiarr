package demo

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"strings"
)

// options are fictional settings, a few of each kind, by route name.
func options() map[string]item {
	return map[string]item{
		"mediamanagement": {"id": 1, "recycleBin": "", "deleteEmptyFolders": false, "fileDate": "none"},
		"naming": {"id": 1, "renameEpisodes": true, "colonReplacementFormat": 4, "multiEpisodeStyle": 0,
			"standardEpisodeFormat": "{Series Title} - {season}x{episode:00}"},
		"indexer":        {"id": 1, "minimumAge": 0, "retention": 0},
		"downloadclient": {"id": 1, "enableCompletedDownloadHandling": true},
		"importlist":     {"id": 1, "listSyncLevel": "disabled"},
		"metadata":       {"id": 1, "certificationCountry": "us"},
		"host": {"id": 1, "port": 8989, "instanceName": "Demo", "apiKey": "demo-key-not-a-secret",
			"analyticsEnabled": false, "authenticationMethod": "forms"},
		"development": {"id": 1, "logSql": false, "logRotate": 50},
		"ui":          {"id": 1, "firstDayOfWeek": 1, "showRelativeDates": true, "theme": "auto"},
	}
}

// config reads and saves the options. It tells whether the route was one of theirs.
func (app *server) config(w http.ResponseWriter, r *http.Request, route string) bool {
	rest, found := strings.CutPrefix(route, "config/")
	if !found {
		return false
	}
	name, action, _ := strings.Cut(rest, "/")
	if name == "naming" && action == "examples" {
		answer(w, http.StatusOK, item{"singleEpisodeExample": "Copper Valley - 1x02", "animeEpisodeExample": nil})
		return true
	}
	held, known := app.options[name]
	if !known {
		return false
	}
	if r.Method == http.MethodPut {
		var input item
		if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return true
		}
		maps.Copy(held, input)
		answer(w, http.StatusAccepted, held)
		return true
	}
	answer(w, http.StatusOK, held)
	return true
}
