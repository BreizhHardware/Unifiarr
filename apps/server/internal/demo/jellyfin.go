package demo

import (
	"net/http"
	"time"
)

// The demonstration of Jellyfin: two users, who watched some titles long ago,
// one lately, and hearted a series.
const jellyfinHost = "jellyfin.demo.invalid"

// jellyfin answers as Jellyfin does.
func (u *Upstream) jellyfin(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/System/Info":
		answer(w, http.StatusOK, item{"Version": "10.11.0"})
	case "/Users":
		answer(w, http.StatusOK, []item{{"Id": "demo"}, {"Id": "guest"}})
	case "/Items":
		list := u.watched(r.URL.Query().Get("userId"), time.Now())
		answer(w, http.StatusOK, item{"Items": list, "TotalRecordCount": len(list)})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

// watched is the library of the demonstration as one user played it.
func (u *Upstream) watched(user string, now time.Time) []item {
	list := []item{}
	long, lately := now.AddDate(0, 0, -200), now.AddDate(0, 0, -5)
	data := func(favourite bool, played time.Time) item {
		result := item{"IsFavorite": favourite}
		if user == "demo" && !played.IsZero() {
			result["Played"], result["LastPlayedDate"] = true, played.UTC().Format(time.RFC3339)
		}
		return result
	}
	entry := func(id, kind, source string, shared any, userData item) item {
		return item{"Id": id, "Type": kind, "ProviderIds": item{source: toString(shared)}, "UserData": userData}
	}
	for _, host := range []string{"radarr.demo.invalid", "radarr-4k.demo.invalid"} {
		for _, movie := range u.servers[host].collections["movie"] {
			var played time.Time
			if movie["title"] == "Paper Comet" {
				played = long
			}
			name, _ := movie["title"].(string)
			list = append(list, entry("movie-"+name, "Movie", "Tmdb", movie["tmdbId"], data(false, played)))
		}
	}
	sonarr := u.servers["sonarr.demo.invalid"].collections
	for _, show := range sonarr["series"] {
		name, _ := show["title"].(string)
		hearted := user == "guest" && name == "Night Shift at Pier Nine"
		list = append(list, entry("series-"+name, "Series", "Tvdb", show["tvdbId"], data(hearted, time.Time{})))
		for _, episode := range sonarr["episode"] {
			if episode["seriesId"] != show["id"] || episode["hasFile"] != true {
				continue
			}
			var played time.Time
			switch {
			case name == "Copper Valley" && episode["seasonNumber"] == 2:
				played = lately
			case name == "Orbit of Sparrows" || name == "Copper Valley":
				played = long
			}
			list = append(list, item{
				"Id": "episode-" + toString(episode["id"]), "Type": "Episode", "SeriesId": "series-" + name,
				"ParentIndexNumber": episode["seasonNumber"], "IndexNumber": episode["episodeNumber"],
				"UserData": data(false, played),
			})
		}
	}
	return list
}
