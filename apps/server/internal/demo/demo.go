// Package demo stands for Sonarr, Radarr and Prowlarr with built-in fictional data.
// Nothing leaves the process: requests are answered in memory.
package demo

import (
	"encoding/json"
	"fmt"
	"hash/fnv"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// The account of the demonstration.
const (
	Username = "demo"
	Password = "demo-password"
)

const discordHost = "discord.com"

// maxBody bounds what a write may keep in memory.
const maxBody = 64 << 10

type item = map[string]any

// server is one fake application.
type server struct {
	// TMDB identifiers that lists must not add.
	excluded []int

	kind    config.Type
	version string
	health  []item
	// collections holds what can be listed and changed, by route name.
	collections map[string][]item
	// options are the settings saved screen by screen.
	options map[string]item
}

// Upstream answers the requests of every demo instance.
type Upstream struct {
	mu      sync.Mutex
	servers map[string]*server
	// The subtitles Bazarr keeps track of.
	subtitles map[string]*video
}

// MediaServers are the demo Jellyfin and Seerr.
func MediaServers() []config.MediaServer {
	return []config.MediaServer{{
		ID: "jellyfin", APIKey: "demo-key-not-a-secret",
		URL: &url.URL{Scheme: "http", Host: jellyfinHost},
	}, {
		ID: "seerr", Kind: config.Seerr, APIKey: "demo-key-not-a-secret",
		URL: &url.URL{Scheme: "http", Host: seerrHost},
	}}
}

// Instances are the declarations of the demo instances. Their host names do not exist.
func Instances() []config.Instance {
	declare := func(id, name string, kind config.Type) config.Instance {
		return config.Instance{
			ID: id, Name: name, Type: kind, APIKey: "demo-key-not-a-secret",
			URL: &url.URL{Scheme: "http", Host: id + ".demo.invalid"},
		}
	}
	bazarr := declare("bazarr", "Bazarr", config.Bazarr)
	bazarr.Sonarr, bazarr.Radarr = "sonarr", "radarr"
	return []config.Instance{
		declare("sonarr", "Sonarr", config.Sonarr),
		declare("radarr", "Radarr", config.Radarr),
		declare("radarr-4k", "Radarr 4K", config.Radarr),
		declare("prowlarr", "Prowlarr", config.Prowlarr),
		bazarr,
	}
}

// external stands for the identifier of a title in the public databases, the
// same on every instance that holds it.
func external(name string) int {
	sum := fnv.New32a()
	_, _ = sum.Write([]byte(name))
	return int(sum.Sum32() % 1_000_000)
}

func titles(names ...string) []item {
	list := []item{}
	for index, name := range names {
		id := index + 1
		genres := [][]string{{"Drama", "Science Fiction"}, {"Mystery"}, {"Adventure", "Drama"}, {"Thriller"}}
		tagged := []int{}
		if index == 0 {
			tagged = []int{1}
		}
		list = append(list, item{
			"id": id, "title": name, "sortTitle": strings.ToLower(strings.TrimPrefix(name, "The ")),
			"year": 2018 + index, "genres": genres[index%len(genres)],
			"qualityProfileId": 1 + index%2, "tags": tagged, "monitored": index%3 != 2, "status": "released",
			"tvdbId": external(name), "tmdbId": external(name), "added": "2026-01-01T00:00:00Z",
			"hasFile": index%2 == 0, "sizeOnDisk": (index%2 ^ 1) * 2_000_000_000,
			"statistics": item{"episodeCount": 10, "episodeFileCount": index * 3, "sizeOnDisk": index * 900_000_000},
			"overview":   "A fictional title for the Unifiarr demonstration.",
			"images":     []item{{"coverType": "poster", "url": fmt.Sprintf("/MediaCover/%d/poster.svg", id)}},
		})
	}
	return list
}

// New returns the fake applications with their initial data.
func New() *Upstream {
	tags := func() []item { return []item{{"id": 1, "label": "favourite"}} }
	movies := func(names ...string) *server {
		return &server{
			kind: config.Radarr, version: "7.0.0-demo",
			collections: films(titles(names...), tags()),
		}
	}
	series := titles("The Lighthouse Ledger", "Orbit of Sparrows", "Copper Valley", "Night Shift at Pier Nine")
	list, files := episodes(series, time.Now())
	upstream := &Upstream{subtitles: map[string]*video{}, servers: map[string]*server{
		"sonarr.demo.invalid": {
			kind: config.Sonarr, version: "4.0.0-demo",
			collections: map[string][]item{
				"series":      series,
				"episode":     list,
				"episodefile": files,
				"command":     {{"id": 1, "name": "RssSync", "commandName": "RSS Sync", "status": "queued"}},
				"tag":         tags(),

				"qualityprofile": profiles(),
				"rootfolder":     rootFolders("/demo/tv", "The Glass Orchard", "Home videos"),
			},
		},
		"radarr.demo.invalid":    movies("Paper Comet", "The Quiet Cartographer", "Seven Winters of Salt"),
		"radarr-4k.demo.invalid": movies("Paper Comet", "Glass Harbour"),
		"prowlarr.demo.invalid": {
			kind: config.Prowlarr, version: "2.0.0-demo",
			health: []item{{
				"source": "DemoCheck", "type": "warning", "wikiUrl": "",
				"message": "This warning is part of the demonstration.",
			}},
			collections: map[string][]item{
				"tag": tags(),
			},
		},
	}}
	for _, app := range upstream.servers {
		app.providerData()
		app.options = options()
		if app.kind == config.Prowlarr {
			app.prowlarrData(time.Now())
		} else {
			app.downloads()
			app.events(time.Now())
			app.blocked(time.Now())
		}
		app.profileData()
	}
	return upstream
}

// RoundTrip implements http.RoundTripper.
func (u *Upstream) RoundTrip(request *http.Request) (*http.Response, error) {
	recorder := httptest.NewRecorder()
	u.serve(recorder, request)
	response := recorder.Result()
	response.Request = request
	return response, nil
}

func (u *Upstream) serve(w http.ResponseWriter, r *http.Request) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if r.URL.Host == guidesHost {
		_, _ = w.Write(guidesArchive())
		return
	}
	if r.URL.Host == seerrHost {
		seerr(w, r)
		return
	}
	// The messages of the demonstration go nowhere.
	if r.URL.Host == discordHost {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.URL.Host == jellyfinHost {
		u.jellyfin(w, r)
		return
	}
	if r.URL.Host == bazarrHost {
		u.bazarr(w, r)
		return
	}
	app, found := u.servers[r.URL.Host]
	if !found {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/MediaCover/") || strings.HasPrefix(r.URL.Path, "/MediaCoverProxy/") {
		poster(w, r.URL.Host+r.URL.Path)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/feed/") && app.kind != config.Prowlarr {
		app.feed(w)
		return
	}
	version := "v3"
	if app.kind == config.Prowlarr {
		version = "v1"
	}
	if app.kind == config.Prowlarr && strings.HasSuffix(r.URL.Path, "/download") {
		_, _ = w.Write([]byte("Fictional release file of the demonstration."))
		return
	}
	route, found := strings.CutPrefix(r.URL.Path, "/api/"+version+"/")
	if choice, known := fileChoices(route); found && known {
		answer(w, http.StatusOK, choice)
		return
	}
	switch {
	case found && strings.HasPrefix(route, "mediacover/"):
		poster(w, r.URL.Host+route)
	case r.URL.Path == "/api":
		answer(w, http.StatusOK, item{"current": version})
	case !found:
		w.WriteHeader(http.StatusNotFound)
	case app.kind == config.Prowlarr && app.prowlarr(w, r, route):
	case app.settings(w, r, route):
	case app.system(w, r, route):
	case app.config(w, r, route):
	case app.profile(w, r, route):
	case route == "system/status":
		answer(w, http.StatusOK, item{"version": app.version})
	case route == "series/lookup", route == "movie/lookup":
		answer(w, http.StatusOK, app.lookup(r.URL.Query().Get("term")))
	case (route == "series/import" || route == "movie/import") && r.Method == http.MethodPost:
		app.importFolders(w, r, strings.TrimSuffix(route, "/import"))
	case route == "importlist/movie" && r.Method == http.MethodGet:
		answer(w, http.StatusOK, app.suggestions())
	case route == "importlist/movie":
		app.importFolders(w, r, "movie")
	case route == "exclusions/bulk" && r.Method == http.MethodPost:
		app.exclude(w, r)
	case route == "wanted/missing", route == "wanted/cutoff":
		answer(w, http.StatusOK, app.wanted(route == "wanted/missing", r.URL.Query()))
	case route == "series/editor", route == "movie/editor":
		app.edit(w, r, strings.TrimSuffix(route, "/editor"))
	case route == "seasonpass" && r.Method == http.MethodPost:
		app.seasonPass(w, r)
	case (app.kind != config.Prowlarr) && strings.HasSuffix(route, "/folder"):
		answer(w, http.StatusOK, item{"folder": "Demo folder"})
	case route == "collection" && r.Method == http.MethodPut:
		app.editCollections(w, r)
	case route == "filesystem":
		answer(w, http.StatusOK, folders(r.URL.Query().Get("path")))
	case route == "calendar":
		answer(w, http.StatusOK, app.calendar(r.URL.Query()))
	case route == "episode/monitor" && r.Method == http.MethodPut:
		app.monitor(w, r)
	case route == "release" && app.kind != config.Prowlarr:
		search(w, r)
	case route == "episodefile/bulk", route == "moviefile/bulk":
		app.files(w, r, strings.TrimSuffix(route, "/bulk"))
	case route == "rename":
		answer(w, http.StatusOK, app.renames(r.URL.Query()))
	case app.kind != config.Prowlarr && (route == "queue" || strings.HasPrefix(route, "queue/")):
		app.queue(w, r, route)
	case app.kind != config.Prowlarr && (route == "history" || strings.HasPrefix(route, "history/")):
		app.history(w, r, route)
	case app.kind != config.Prowlarr && (route == "blocklist" || strings.HasPrefix(route, "blocklist/")):
		app.blocklist(w, r, route)
	case app.kind != config.Prowlarr && route == "manualimport":
		app.manualImport(w, r)
	case app.kind != config.Prowlarr && route == "parse":
		answer(w, http.StatusOK, app.parse(r.URL.Query().Get("title")))
	case route == "health":
		answer(w, http.StatusOK, append([]item{}, app.health...))
	default:
		app.collection(w, r, route)
	}
}

// collection lists and changes the items of one route, as the applications do.
func (app *server) collection(w http.ResponseWriter, r *http.Request, route string) {
	name, rest, single := strings.Cut(route, "/")
	items, found := app.collections[name]
	index := -1
	if single {
		id, err := strconv.Atoi(rest)
		index = slices.IndexFunc(items, func(value item) bool { return err == nil && value["id"] == id })
		found = found && index >= 0
	}
	if !found {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	var input item
	if r.Method == http.MethodPost || r.Method == http.MethodPut {
		if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil || input == nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
	}
	switch {
	case r.Method == http.MethodGet && single:
		answer(w, http.StatusOK, items[index])
	case r.Method == http.MethodGet:
		answer(w, http.StatusOK, matching(items, r.URL.Query()))
	case r.Method == http.MethodPost && !single:
		next := 1
		for _, value := range items {
			next = max(next, value["id"].(int)+1)
		}
		input["id"] = next
		app.collections[name] = append(items, input)
		answer(w, http.StatusCreated, input)
	case r.Method == http.MethodPut && single:
		input["id"] = items[index]["id"]
		items[index] = input
		answer(w, http.StatusAccepted, input)
	case r.Method == http.MethodDelete && single:
		app.forget(name, items[index])
		app.collections[name] = slices.Delete(items, index, index+1)
		answer(w, http.StatusOK, item{})
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

// monitor changes the monitoring of several episodes.
func (app *server) monitor(w http.ResponseWriter, r *http.Request) {
	var input struct {
		EpisodeIDs []int `json:"episodeIds"`
		Monitored  bool  `json:"monitored"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	changed := []item{}
	for _, episode := range app.collections["episode"] {
		if id, _ := episode["id"].(int); slices.Contains(input.EpisodeIDs, id) {
			episode["monitored"] = input.Monitored
			changed = append(changed, episode)
		}
	}
	answer(w, http.StatusAccepted, changed)
}

// calendar lists the episodes or movie releases between start and end.
func (app *server) calendar(query url.Values) []item {
	start, _ := time.Parse(time.RFC3339, query.Get("start"))
	end, _ := time.Parse(time.RFC3339, query.Get("end"))
	within := func(value item, name string) bool {
		text, _ := value[name].(string)
		date, err := time.Parse(time.RFC3339, text)
		return err == nil && !date.Before(start) && !date.After(end)
	}
	result := []item{}
	for _, movie := range app.collections["movie"] {
		if within(movie, "inCinemas") || within(movie, "digitalRelease") {
			result = append(result, movie)
		}
	}
	for _, episode := range app.collections["episode"] {
		if within(episode, "airDateUtc") {
			value := maps.Clone(episode)
			for _, show := range app.collections["series"] {
				if show["id"] == value["seriesId"] {
					value["series"] = show
				}
			}
			result = append(result, value)
		}
	}
	return result
}

// matching keeps the items of one series or movie when the request names one.
func matching(items []item, query url.Values) []item {
	for _, name := range []string{"seriesId", "movieId"} {
		if id, err := strconv.Atoi(query.Get(name)); err == nil {
			return slices.DeleteFunc(slices.Clone(items), func(value item) bool { return value[name] != id })
		}
	}
	return items
}

// episodes are two seasons of five weekly episodes for each series, of which
// the first ones have a file. Their dates surround today.
func episodes(series []item, now time.Time) (list, files []item) {
	for index, show := range series {
		show["seasons"] = []item{{"seasonNumber": 1, "monitored": true}, {"seasonNumber": 2, "monitored": index%3 != 2}}
		for n := range 10 {
			id := (index+1)*100 + n
			episode := item{
				"id": id, "seriesId": show["id"], "seasonNumber": n/5 + 1, "episodeNumber": n%5 + 1,
				"title": fmt.Sprintf("Chapter %d", n+1), "monitored": show["monitored"],
				"airDateUtc": now.AddDate(0, 0, (n-8)*7+index).UTC().Format(time.RFC3339),
				"hasFile":    n < index*3, "episodeFileId": 0,
			}
			if n < index*3 {
				episode["episodeFileId"] = id
				files = append(files, item{
					"id": id, "seriesId": show["id"], "size": 900_000_000,
					"seasonNumber": n/5 + 1, "dateAdded": now.AddDate(0, 0, -300).UTC().Format(time.RFC3339),
					"relativePath": fmt.Sprintf("Season %d/Episode %d.mkv", n/5+1, n%5+1),
					"quality":      item{"quality": item{"name": "WEBDL-1080p"}},
				})
			}
			list = append(list, episode)
		}
	}
	return list, files
}

// films adds to the movies what their pages list.
func films(movies, tags []item) map[string][]item {
	collections := map[string][]item{
		"movie": movies, "tag": tags, "command": {},
		"qualityprofile": profiles(), "rootfolder": rootFolders("/demo/movies", "Orchard in Winter", "Home videos"), "moviefile": {}, "extrafile": {}, "credit": {}, "alttitle": {},
		"collection": {{
			"id": 1, "title": "Demo Collection", "monitored": true, "overview": "Fictional films that belong together.",
			"movies": []item{
				{"tmdbId": movies[0]["tmdbId"], "title": movies[0]["title"], "year": movies[0]["year"], "isExisting": true},
				{"tmdbId": 1, "title": "The Missing Reel", "year": 2031, "isExisting": false},
			},
		}, {
			"id": 2, "title": "Another Collection", "monitored": false, "overview": "", "movies": []item{},
		}},
	}
	add := func(name string, id int, value item) {
		value["id"], value["movieId"] = id, movies[id/100-1]["id"]
		collections[name] = append(collections[name], value)
	}
	for index, movie := range movies {
		movie["studio"], movie["runtime"] = "Demo Studio", 100+index
		if movie["hasFile"] == true {
			movie["movieFile"] = item{"id": (index + 1) * 100, "size": 2_000_000_000, "dateAdded": time.Now().AddDate(0, 0, -300).UTC().Format(time.RFC3339)}
		}
		// Releases around today, so that the calendar has something to show.
		today := time.Now().UTC().Truncate(24 * time.Hour)
		movie["inCinemas"] = today.AddDate(0, 0, index*5-6).Format(time.RFC3339)
		movie["digitalRelease"] = today.AddDate(0, 0, index*5+1).Format(time.RFC3339)
		id := (index + 1) * 100
		add("credit", id, item{"personName": "Ada Fictional", "type": "cast", "character": "The Keeper"})
		add("credit", id+1, item{"personName": "Sam Invented", "type": "crew", "job": "Director"})
		add("alttitle", id, item{"title": fmt.Sprintf("%s (working title)", movie["title"])})
		if movie["hasFile"] == true {
			add("moviefile", id, item{
				"relativePath": fmt.Sprintf("%s.mkv", movie["title"]), "size": 2_000_000_000,
				"quality":   item{"quality": item{"name": "Bluray-1080p"}},
				"languages": []item{{"name": "English"}}, "releaseGroup": "DEMO", "edition": "",
			})
			add("extrafile", id, item{"relativePath": fmt.Sprintf("%s.en.srt", movie["title"]), "type": "subtitle"})
		}
	}
	return collections
}

func answer(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

// poster draws a placeholder whose colour depends on the title.
func poster(w http.ResponseWriter, seed string) {
	sum := fnv.New32a()
	_, _ = sum.Write([]byte(seed))
	w.Header().Set("Content-Type", "image/svg+xml")
	_, _ = fmt.Fprintf(w, `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="375">`+
		`<rect width="250" height="375" fill="hsl(%d 40%% 35%%)"/><circle cx="125" cy="150" r="60" fill="#fff3"/></svg>`,
		sum.Sum32()%360)
}

func toString(value any) string { return fmt.Sprint(value) }
