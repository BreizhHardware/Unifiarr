package demo

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
)

// The demonstration of Bazarr: every movie and the first episodes of every series
// have English subtitles and miss the French ones.
const bazarrHost = "bazarr.demo.invalid"

type video struct{ present, missing []item }

func language(name, code string) item {
	return item{"name": name, "code2": code, "forced": false, "hi": false}
}

// video is the subtitles of one video, by a key such as "movie:1".
func (u *Upstream) video(key string) *video {
	held, known := u.subtitles[key]
	if !known {
		english := language("English", "en")
		english["path"] = "/demo/subtitles/en.srt"
		held = &video{present: []item{english}, missing: []item{language("French", "fr")}}
		u.subtitles[key] = held
	}
	return held
}

// found moves a language from the missing ones to those there.
func (v *video) found(code string) {
	for _, missing := range v.missing {
		if code == "" || missing["code2"] == code {
			missing["path"] = "/demo/subtitles/" + missing["code2"].(string) + ".srt"
			v.present = append(v.present, missing)
		}
	}
	v.missing = slices.DeleteFunc(v.missing, func(entry item) bool { return code == "" || entry["code2"] == code })
}

func (v *video) removed(code string) {
	for _, present := range v.present {
		if present["code2"] == code {
			delete(present, "path")
			v.missing = append(v.missing, present)
		}
	}
	v.present = slices.DeleteFunc(v.present, func(entry item) bool { return entry["code2"] == code })
}

func (v *video) described(entry item) item {
	entry["subtitles"], entry["missing_subtitles"] = v.present, v.missing
	return entry
}

// bazarr answers as Bazarr does.
func (u *Upstream) bazarr(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/system/settings":
		u.bazarrSettings(w, r)
		return
	case "/api/system/languages":
		answer(w, http.StatusOK, []item{
			{"name": "English", "code2": "en", "enabled": true}, {"name": "French", "code2": "fr", "enabled": true}, {"name": "German", "code2": "de", "enabled": false},
		})
		return
	case "/api/system/languages/profiles":
		answer(w, http.StatusOK, []item{
			{"profileId": 1, "name": "English", "cutoff": nil, "profileType": "basic", "items": []item{
				{"id": 1, "language": "en", "hi": "False", "forced": "False", "audio_exclude": "False"},
			}},
			{"profileId": 2, "name": "Grouped", "profileType": "enhanced", "items": []item{}, "groups": []item{{"id": 1}}},
		})
		return
	}
	query := r.URL.Query()
	number := func(name string) int {
		value, _ := strconv.Atoi(query.Get(name))
		return value
	}
	// The video a change is about.
	target := func() *video {
		if id := query.Get("radarrid"); id != "" {
			return u.video("movie:" + id)
		}
		return u.video("episode:" + query.Get("episodeid"))
	}
	switch route := r.Method + " " + strings.TrimPrefix(r.URL.Path, "/api/"); route {
	case "GET system/status":
		answer(w, http.StatusOK, item{"data": item{"bazarr_version": "1.6.3-demo"}})
	case "GET system/health":
		answer(w, http.StatusOK, item{"data": []item{}})
	case "GET movies":
		id := number("radarrid[]")
		movie := item{"radarrId": id, "title": "Demo movie"}
		answer(w, http.StatusOK, item{"data": []item{u.video("movie:" + strconv.Itoa(id)).described(movie)}})
	case "GET episodes":
		series := number("seriesid[]")
		list := []item{}
		for index := 1; index <= 2; index++ {
			id := series*1000 + index
			list = append(list, u.video("episode:"+strconv.Itoa(id)).described(item{
				"sonarrEpisodeId": id, "season": 1, "episode": index, "title": "Demo episode " + strconv.Itoa(index),
			}))
		}
		answer(w, http.StatusOK, item{"data": list})
	case "GET movies/wanted":
		answer(w, http.StatusOK, item{"total": 1, "data": []item{
			{"radarrId": 1, "title": "Demo movie", "missing_subtitles": []item{language("French", "fr")}},
		}})
	case "GET episodes/wanted":
		answer(w, http.StatusOK, item{"total": 120, "data": []item{{
			"sonarrSeriesId": 1, "seriesTitle": "Demo series", "episode_number": "1x01", "episodeTitle": "Demo episode 1",
			"missing_subtitles": []item{language("French", "fr")},
		}}})
	case "GET providers/movies", "GET providers/episodes":
		answer(w, http.StatusOK, item{"data": []item{{
			"provider": "demosubs", "subtitle": "demo-1", "language": "fr", "score": 98,
			"release_info": []string{"Demo.Release.1080p"}, "forced": "False", "hearing_impaired": "False",
			"original_format": "False",
		}}})
	case "PATCH movies/subtitles", "PATCH episodes/subtitles":
		target().found(query.Get("language"))
		w.WriteHeader(http.StatusNoContent)
	case "DELETE movies/subtitles", "DELETE episodes/subtitles":
		target().removed(query.Get("language"))
		w.WriteHeader(http.StatusNoContent)
	case "POST providers/movies", "POST providers/episodes":
		target().found("")
		w.WriteHeader(http.StatusNoContent)
	case "PATCH series":
		for index := 1; index <= 2; index++ {
			u.video("episode:" + strconv.Itoa(number("seriesid")*1000+index)).found("")
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

// bazarrSettings reads the settings of the demonstration. A save is accepted and
// forgotten.
func (u *Upstream) bazarrSettings(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	answer(w, http.StatusOK, item{
		"general": item{
			"enabled_providers": []string{"opensubtitlescom"}, "serie_default_enabled": true,
			"serie_default_profile": 1, "movie_default_enabled": false, "movie_default_profile": "",
		},
		"opensubtitlescom": item{"username": "demo", "password": "demo-subtitle-secret", "use_hash": true},
		"auth":             item{"password": "never-relayed"},
	})
}
