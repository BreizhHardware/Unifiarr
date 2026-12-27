package proxy

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
)

func TestBazarr(t *testing.T) {
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, faults)
	send := func(method, path string, status int, want string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader("")))
		if recorder.Code != status || !strings.Contains(recorder.Body.String(), want) {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
	}
	const base = "instances/bazarr/api/"
	send("GET", "unified/health", http.StatusOK, `"version":"1.6.3-demo"`)
	send("GET", base+"movies?radarrid%5B%5D=1", http.StatusOK, "French")
	send("PATCH", base+"movies/subtitles?radarrid=1&language=fr", http.StatusNoContent, "")
	send("DELETE", base+"movies/subtitles?radarrid=1&language=en", http.StatusNoContent, "")
	send("GET", base+"movies?radarrid%5B%5D=1", http.StatusOK, `"missing_subtitles":[{"code2":"en"`)
	send("GET", base+"episodes?seriesid%5B%5D=1", http.StatusOK, "Demo episode 2")
	send("PATCH", base+"series?seriesid=1&action=search-missing", http.StatusNoContent, "")
	send("GET", base+"episodes?seriesid%5B%5D=1", http.StatusOK, `"missing_subtitles":[]`)
	send("PATCH", base+"episodes/subtitles?episodeid=1001&language=fr", http.StatusNoContent, "")
	send("GET", base+"providers/movies?radarrid=1", http.StatusOK, "demosubs")
	send("POST", base+"providers/episodes?episodeid=1002", http.StatusNoContent, "")
	send("GET", base+"movies/wanted", http.StatusOK, "Demo movie")
	send("GET", base+"episodes/wanted", http.StatusOK, "Demo series")

	// Its settings give passwords away: nothing but the subtitle routes passes.
	for _, path := range []string{"system/settings", "system/status", "system/backups", "movies/subtitles/upload"} {
		send("GET", base+path, http.StatusNotFound, "not_found")
	}
	send("POST", base+"system/settings", http.StatusNotFound, "not_found")
	send("PUT", base+"movies", http.StatusNotFound, "not_found")

	for _, match := range []string{"GET /api/system/status", "GET /api/system/health"} {
		faults.fail = map[string]int{match: 500}
		send("GET", "unified/health", http.StatusOK, `"id":"bazarr","name":"Bazarr","type":"bazarr","reachable":false`)
	}
}
