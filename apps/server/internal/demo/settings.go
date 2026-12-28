package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// provider is a fictional connection to another service.
func provider(id int, name, implementation string, settings item) item {
	value := item{
		"id": id, "name": name, "implementation": implementation, "implementationName": implementation,
		"configContract": implementation + "Settings", "tags": []int{},
		"fields": []item{
			{"name": "host", "label": "Host", "type": "textbox", "value": "service.demo.invalid"},
			{"name": "password", "label": "Password", "type": "password", "value": "demo-only"},
		},
	}
	for key, setting := range settings {
		value[key] = setting
	}
	return value
}

// providers are the settings each kind of application has, by route name.
func providers(kind config.Type) map[string]item {
	list := map[string]item{
		"downloadclient": provider(1, "Demo client", "Sabnzbd", item{"enable": true, "priority": 1, "tags": []int{1}}),
		"notification": provider(1, "Demo webhook", "Webhook", item{
			"supportsOnGrab": true, "onGrab": true, "supportsOnHealthIssue": true, "onHealthIssue": false,
			"includeHealthWarnings": false,
		}),
	}
	if kind == config.Prowlarr {
		list["applications"] = provider(1, "Demo Sonarr", "Sonarr", item{"syncLevel": "fullSync"})
		list["indexerproxy"] = provider(1, "Demo proxy", "FlareSolverr", item{})
		return list
	}
	list["indexer"] = provider(1, "Demo feed", "Newznab", item{
		"enableRss": true, "enableAutomaticSearch": true, "enableInteractiveSearch": false, "priority": 25,
	})
	added := item{"qualityProfileId": 1, "rootFolderPath": "/demo/tv", "enableAutomaticAdd": false, "shouldMonitor": "all"}
	if kind == config.Radarr {
		added = item{"qualityProfileId": 1, "rootFolderPath": "/demo/movies", "enabled": true, "monitor": "movieOnly"}
	}
	list["importlist"] = provider(1, "Demo list", "Custom", added)
	list["metadata"] = provider(1, "Demo metadata", "Kodi", item{"enable": false})
	return list
}

func (app *server) providerData() {
	for name, value := range providers(app.kind) {
		app.collections[name] = []item{value}
	}
}

// settings answers what the settings screens ask besides plain lists. It tells
// whether the route was one of those.
func (app *server) settings(w http.ResponseWriter, r *http.Request, route string) bool {
	if route == "tag/detail" {
		details := []item{}
		for _, tag := range app.collections["tag"] {
			details = append(details, item{"id": tag["id"], "label": tag["label"], "indexerIds": []int{1}})
		}
		answer(w, http.StatusOK, details)
		return true
	}
	name, action, _ := strings.Cut(route, "/")
	schema, known := providers(app.kind)[name]
	if !known {
		return false
	}
	switch action {
	case "schema":
		schema["id"], schema["name"] = 0, ""
		preset := provider(0, "Demo preset", schema["implementationName"].(string), item{})
		schema["presets"] = []item{preset}
		answer(w, http.StatusOK, []item{schema})
	case "test":
		answer(w, http.StatusOK, item{})
	case "testall":
		answer(w, http.StatusOK, []item{{"id": 1, "isValid": true, "validationFailures": []item{}}})
	case "bulk":
		app.bulkProviders(w, r, name)
	default:
		return false
	}
	return true
}

// bulkProviders changes or deletes several providers.
func (app *server) bulkProviders(w http.ResponseWriter, r *http.Request, name string) {
	var input item
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ids, _ := input["ids"].([]any)
	chosen := func(value item) bool { return slices.Contains(ids, any(float64(value["id"].(int)))) }
	if r.Method == http.MethodDelete {
		app.collections[name] = slices.DeleteFunc(app.collections[name], chosen)
		answer(w, http.StatusOK, item{})
		return
	}
	for _, value := range app.collections[name] {
		if !chosen(value) {
			continue
		}
		for key, change := range input {
			if _, held := value[key]; held {
				value[key] = change
			}
		}
	}
	answer(w, http.StatusAccepted, app.collections[name])
}
