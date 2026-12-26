package demo

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// candidates lists two files to import: one recognised and one unknown.
func (app *server) candidates() []item {
	known := item{
		"id": 1, "path": "/demo/downloads/Demo.Release.mkv", "relativePath": "Demo.Release.mkv",
		"size": 900_000_000, "quality": item{"quality": item{"id": 3, "name": "WEBDL-1080p"}},
		"languages": []item{{"id": 1, "name": "English"}}, "releaseGroup": "DEMO", "indexerFlags": 0,
		"rejections": []item{},
	}
	unknown := item{
		"id": 2, "path": "/demo/downloads/Unknown.mkv", "relativePath": "Unknown.mkv", "size": 100_000_000,
		"rejections": []item{{"reason": "Unknown title (demonstration)", "type": "permanent"}},
	}
	if app.kind == config.Sonarr {
		known["series"] = app.collections["series"][0]
		known["seasonNumber"] = 2
		known["episodes"] = []item{app.collections["episode"][5]}
		known["releaseType"] = "singleEpisode"
	} else {
		known["movie"] = app.collections["movie"][0]
	}
	return []item{known, unknown}
}

// manualImport lists the files, or looks at corrected ones again.
func (app *server) manualImport(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		answer(w, http.StatusOK, app.candidates())
		return
	}
	var files []item
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&files) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, file := range files {
		file["rejections"] = []item{}
		delete(file, "episodes")
	}
	answer(w, http.StatusOK, files)
}

// parse recognises the titles of the library in a release name.
func (app *server) parse(title string) item {
	name, info := "movie", "parsedMovieInfo"
	if app.kind == config.Sonarr {
		name, info = "series", "parsedEpisodeInfo"
	}
	for _, value := range app.collections[name] {
		known, _ := value["title"].(string)
		if strings.Contains(strings.ToLower(title), strings.ToLower(known)) {
			return item{
				"title": title, name: value, "languages": []item{{"name": "English"}},
				"customFormats": []item{{"name": "Demo format"}}, "customFormatScore": 10,
				info: item{"quality": item{"quality": item{"name": "WEBDL-1080p"}}, "releaseGroup": "DEMO"},
			}
		}
	}
	return item{"title": title}
}
