package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

// categories are the parents of the standard ones, with a few children.
func categories() []item {
	return []item{
		{"id": 2000, "name": "Movies", "subCategories": []item{{"id": 2040, "name": "Movies/HD"}}},
		{"id": 5000, "name": "TV", "subCategories": []item{{"id": 5040, "name": "TV/HD"}}},
	}
}

// indexer is a fictional one, with every kind of setting.
func indexer(id int, name, protocol string, enable bool) item {
	return item{
		"id": id, "name": name, "enable": enable, "protocol": protocol, "privacy": "private",
		"priority": 25, "appProfileId": 1, "downloadClientId": 0, "tags": []int{}, "redirect": false,
		"supportsRedirect": true, "implementation": "Cardigann", "implementationName": "Cardigann",
		"configContract": "CardigannSettings", "definitionName": "demo", "description": "A fictional indexer.",
		"language": "en-US", "added": "2030-01-01T00:00:00Z",
		"indexerUrls": []string{"https://indexer.demo.invalid/", "https://mirror.demo.invalid/"},
		"capabilities": item{
			"categories": categories(), "supportsRawSearch": false,
			"searchParams": []string{"q"}, "tvSearchParams": []string{"q", "season", "ep"},
			"movieSearchParams": []string{"q", "imdbId"},
		},
		"fields": []item{
			{"name": "baseUrl", "label": "Base URL", "type": "select", "value": "https://indexer.demo.invalid/", "advanced": false},
			{"name": "info", "label": "About", "type": "info", "value": "A fictional account is enough."},
			{"name": "username", "label": "User name", "type": "textbox", "value": "demo"},
			{"name": "password", "label": "Password", "type": "password", "value": "demo-only"},
			{"name": "freeleech", "label": "Freeleech only", "type": "checkbox", "value": false},
			{
				"name": "sort", "label": "Sort order", "type": "select", "value": 0,
				"selectOptions": []item{{"value": 0, "name": "Date"}, {"value": 1, "name": "Seeders"}},
			},
			{"name": "minimumSeeders", "label": "Minimum seeders", "type": "number", "value": 1, "advanced": true},
		},
	}
}

// prowlarrData fills what only Prowlarr lists.
func (app *server) prowlarrData(now time.Time) {
	tagged := indexer(1, "Demo Indexer", "torrent", true)
	tagged["tags"] = []int{1}
	app.collections["indexer"] = []item{tagged, indexer(2, "Demo Usenet", "usenet", false)}
	app.collections["appprofile"] = []item{{"id": 1, "name": "Standard"}, {"id": 2, "name": "Interactive only"}}
	app.collections["command"] = []item{}
	app.collections["indexerstatus"] = []item{{
		"id": 1, "indexerId": 2, "disabledTill": now.Add(time.Hour).UTC().Format(time.RFC3339),
	}}
	for index := range 24 {
		event, data := "indexerQuery", item{"query": "Copper Valley", "queryType": "tvsearch", "categories": "5000", "source": "Sonarr", "elapsedTime": "120"}
		switch index % 3 {
		case 1:
			event, data = "releaseGrabbed", item{"grabTitle": "Demo.Release.1080p.WEB-DL", "source": "Radarr"}
		case 2:
			event, data = "indexerRss", item{"source": "Sonarr", "elapsedTime": "80"}
		}
		app.collections["history"] = append(app.collections["history"], item{
			"id": index + 1, "indexerId": index%2 + 1, "eventType": event, "successful": index%5 != 4,
			"date": now.Add(-time.Duration(index) * time.Hour).UTC().Format(time.RFC3339), "data": data,
		})
	}
}

// prowlarr answers the routes that are not plain lists. It tells whether the
// route was one of them.
func (app *server) prowlarr(w http.ResponseWriter, r *http.Request, route string) bool {
	switch route {
	case "indexer/schema":
		schema := indexer(0, "", "torrent", true)
		schema["implementationName"], schema["presets"] = "Demo definition", []item{}
		generic := indexer(0, "", "usenet", true)
		generic["implementationName"], generic["privacy"] = "Generic Newznab", "public"
		preset := indexer(0, "Demo preset", "usenet", true)
		generic["presets"] = []item{preset}
		answer(w, http.StatusOK, []item{schema, generic})
	case "indexer/categories":
		answer(w, http.StatusOK, categories())
	case "indexer/test":
		answer(w, http.StatusOK, item{})
	case "indexer/testall":
		answer(w, http.StatusOK, []item{{"id": 1, "isValid": true, "validationFailures": []item{}}})
	case "indexer/bulk":
		app.bulkIndexers(w, r)
	case "indexerstats":
		app.statistics(w, r)
	case "search":
		if r.Method == http.MethodPost {
			answer(w, http.StatusOK, item{})
			return true
		}
		search(w, r)
	case "search/bulk":
		answer(w, http.StatusOK, []item{})
	case "history":
		app.indexerHistory(w, r)
	case "history/indexer":
		answer(w, http.StatusOK, app.historyOf(r.URL.Query().Get("indexerId")))
	default:
		return false
	}
	return true
}

func (app *server) historyOf(indexerID string) []item {
	return slices.DeleteFunc(slices.Clone(app.collections["history"]), func(entry item) bool {
		return indexerID != "" && strconv.Itoa(entry["indexerId"].(int)) != indexerID
	})
}

func (app *server) indexerHistory(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	records := app.historyOf(query.Get("indexerIds"))
	// Prowlarr numbers its events from one.
	events := []string{"releaseGrabbed", "indexerQuery", "indexerRss"}
	wanted, _ := strconv.Atoi(query.Get("eventType"))
	records = slices.DeleteFunc(records, func(entry item) bool {
		if wanted > 0 && wanted <= len(events) && entry["eventType"] != events[wanted-1] {
			return true
		}
		successful := query.Get("successful")
		return successful != "" && strconv.FormatBool(entry["successful"].(bool)) != successful
	})
	answer(w, http.StatusOK, paged(records, query))
}

// bulkIndexers changes or deletes several indexers.
func (app *server) bulkIndexers(w http.ResponseWriter, r *http.Request) {
	var input item
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ids, _ := input["ids"].([]any)
	chosen := func(value item) bool { return slices.Contains(ids, any(float64(value["id"].(int)))) }
	if r.Method == http.MethodDelete {
		app.collections["indexer"] = slices.DeleteFunc(app.collections["indexer"], chosen)
		answer(w, http.StatusOK, item{})
		return
	}
	for _, value := range app.collections["indexer"] {
		if !chosen(value) {
			continue
		}
		for _, name := range []string{"enable", "priority", "appProfileId", "tags"} {
			if change, ok := input[name]; ok {
				value[name] = change
			}
		}
	}
	answer(w, http.StatusAccepted, app.collections["indexer"])
}

// statistics counts for the indexers the request names, or all of them.
func (app *server) statistics(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	found := []item{}
	for index, value := range app.collections["indexer"] {
		id := strconv.Itoa(value["id"].(int))
		if names := query.Get("indexers"); names != "" && !slices.Contains(strings.Split(names, ","), id) {
			continue
		}
		if protocol := query.Get("protocols"); protocol != "" && protocol != value["protocol"] {
			continue
		}
		found = append(found, item{
			"indexerId": value["id"], "indexerName": value["name"], "averageResponseTime": 120 + index*40,
			"averageGrabResponseTime": 300, "numberOfQueries": 40 - index*10, "numberOfGrabs": 6,
			"numberOfRssQueries": 12, "numberOfAuthQueries": 2, "numberOfFailedQueries": 1,
			"numberOfFailedGrabs": 0, "numberOfFailedRssQueries": 0, "numberOfFailedAuthQueries": 0,
		})
	}
	answer(w, http.StatusOK, item{
		"indexers":   found,
		"userAgents": []item{{"userAgent": "Sonarr", "numberOfQueries": 30, "numberOfGrabs": 4}},
		"hosts":      []item{{"host": "sonarr.demo.invalid", "numberOfQueries": 30, "numberOfGrabs": 4}},
	})
}
