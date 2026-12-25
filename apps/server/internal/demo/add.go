package demo

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// What can be searched and added besides the library.
var (
	foundSeries = []string{"The Glass Orchard", "Harbour of Echoes"}
	foundMovies = []string{"The Last Semaphore", "Orchard in Winter"}
)

func profiles() []item {
	return []item{{"id": 1, "name": "Any"}, {"id": 2, "name": "HD-1080p"}}
}

func rootFolders(folder string, unused ...string) []item {
	unmapped := []item{}
	for _, name := range unused {
		unmapped = append(unmapped, item{"name": name, "path": path.Join(folder, name)})
	}
	return []item{{
		"id": 1, "path": folder, "accessible": true, "freeSpace": 512 << 30, "unmappedFolders": unmapped,
	}}
}

// importFolders adds titles whose folders are there already.
func (app *server) importFolders(w http.ResponseWriter, r *http.Request, kind string) {
	var input []item
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, value := range input {
		value["id"] = len(app.collections[kind]) + 1
		app.collections[kind] = append(app.collections[kind], value)
		for _, folder := range app.collections["rootfolder"] {
			unmapped, _ := folder["unmappedFolders"].([]item)
			folder["unmappedFolders"] = slices.DeleteFunc(unmapped, func(entry item) bool {
				return entry["path"] == value["path"]
			})
		}
	}
	answer(w, http.StatusOK, input)
}

// folders is the tree shown by the folder browser.
func folders(current string) item {
	current = path.Clean("/" + current)
	directories := []item{}
	children := map[string][]string{"/": {"demo"}, "/demo": {"movies", "new", "tv"}}
	for _, name := range children[current] {
		directories = append(directories, item{"name": name, "path": path.Join(current, name) + "/", "type": "folder"})
	}
	result := item{"directories": directories}
	if current != "/" {
		result["parent"] = strings.TrimSuffix(path.Dir(current), "/") + "/"
	}
	return result
}

// lookup finds titles by name or external identifier, those held included.
func (app *server) lookup(term string) []item {
	kind, names, external, offset := "movie", foundMovies, "tmdbId", 900
	if app.kind == config.Sonarr {
		kind, names, external, offset = "series", foundSeries, "tvdbId", 800
	}
	_, identifier, _ := strings.Cut(term, ":")
	wanted, _ := strconv.Atoi(identifier)
	matches := func(value item) bool {
		title, _ := value["title"].(string)
		return fmt.Sprint(value[external]) == strconv.Itoa(wanted) ||
			strings.Contains(strings.ToLower(title), strings.ToLower(term))
	}
	result := []item{}
	for _, value := range app.collections[kind] {
		if matches(value) {
			result = append(result, value)
		}
	}
	for index, name := range names {
		value := item{
			"title": name, "sortTitle": strings.ToLower(name), "titleSlug": fmt.Sprintf("demo-%d", offset+index),
			"year": 2024, "status": "released", "overview": "A fictional title to add in the demonstration.",
			external: offset + index,
			"images": []item{{"coverType": "poster", "url": fmt.Sprintf("/MediaCoverProxy/demo/%d.jpg", offset+index)}},
		}
		if app.kind == config.Sonarr {
			value["seasonTypes"] = []item{{"type": "official", "name": "Aired Order"}}
		}
		if matches(value) && !containsTitle(app.collections[kind], name) {
			result = append(result, value)
		}
	}
	return result
}

func containsTitle(items []item, title string) bool {
	for _, value := range items {
		if value["title"] == title {
			return true
		}
	}
	return false
}
