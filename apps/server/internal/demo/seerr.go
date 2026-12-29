package demo

import (
	"net/http"
	"strings"
)

// The demonstration of Seerr: a movie and a season that were asked for.
const seerrHost = "seerr.demo.invalid"

// seerr answers as Seerr does. Removing a request is accepted and forgotten.
func seerr(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/api/v1/settings/about":
		answer(w, http.StatusOK, item{"version": "3.0.0-demo"})
	case r.Method == http.MethodDelete && strings.HasPrefix(r.URL.Path, "/api/v1/request/"):
		w.WriteHeader(http.StatusNoContent)
	case r.URL.Path == "/api/v1/request":
		request := item{"id": 1, "status": 2, "media": item{"mediaType": "movie", "tmdbId": external("Seven Winters of Salt")}}
		if r.URL.Query().Get("mediaType") == "tv" {
			request = item{
				"id": 2, "status": 2, "media": item{"mediaType": "tv", "tvdbId": external("Orbit of Sparrows")},
				"seasons": []item{{"seasonNumber": 1}},
			}
		}
		answer(w, http.StatusOK, item{"results": []item{request}})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}
