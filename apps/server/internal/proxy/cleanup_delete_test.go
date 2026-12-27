package proxy

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func TestCleanupDeletion(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, faults)
	api.UseStore(db)
	api.UseMediaServers(demo.MediaServers())
	send := func(method, path, body string, status int, want ...string) string {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader(body)))
		if recorder.Code != status {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
		for _, part := range want {
			if !strings.Contains(recorder.Body.String(), part) {
				t.Errorf("%s %s lacks %s: %s", method, path, part, recorder.Body)
			}
		}
		return recorder.Body.String()
	}
	rules := func(extra string) {
		t.Helper()
		send("PUT", "cleanup/rules",
			`{"enabled":true,"instances":["radarr","radarr-4k","sonarr"],"unwatchedDays":100`+extra+`}`, 200)
	}
	remove := func(want string, items ...string) {
		t.Helper()
		send("POST", "cleanup/delete", `{"items":[`+strings.Join(items, ",")+`]}`, 200, want)
	}
	item := func(instance string, id int, season int) string {
		value := `{"instanceId":"` + instance + `","id":` + strconv.Itoa(id)
		if season > 0 {
			value += `,"season":` + strconv.Itoa(season)
		}
		return value + "}"
	}
	unqueue := func() {
		t.Helper()
		for _, instance := range []string{"radarr", "radarr-4k", "sonarr"} {
			for id := 1; id <= 3; id++ {
				send("DELETE", "instances/"+instance+"/api/v3/queue/"+strconv.Itoa(id), "", 200)
			}
		}
	}

	rules("")
	// Its download is under way.
	remove(`"outcome":"downloading"`, item("radarr", 1, 0))
	unqueue()

	// Only what the rules choose goes, and once.
	remove(`"outcome":"kept"`, item("radarr", 2, 0))
	send("POST", "cleanup/delete", `{"items":[`+item("radarr", 1, 0)+","+item("radarr", 1, 0)+`]}`,
		200, `"outcome":"deleted"`, `"outcome":"kept"`)
	send("GET", "instances/radarr/api/v3/movie/1", "", 200, `"hasFile":false`, `"monitored":false`)

	// A season goes alone.
	remove(`"outcome":"deleted"`, item("sonarr", 2, 1))
	send("GET", "instances/sonarr/api/v3/episodefile?seriesId=2", "", 200, `[]`)
	send("GET", "instances/sonarr/api/v3/series/2", "", 200, `{"monitored":false,"seasonNumber":1}`)
	send("GET", "cleanup/log", "", 200, `"title":"Orbit of Sparrows"`, `"season":1`, `"outcome":"deleted"`)

	// A failure is logged, and nothing says otherwise.
	faults.fail = map[string]int{"DELETE /api/v3/moviefile/300": 500}
	remove(`"outcome":"failed"`, item("radarr", 3, 0))
	send("GET", "cleanup/log", "", 200, `"outcome":"failed"`)
	faults.fail = map[string]int{"PUT /api/v3/series/3": 500}
	remove(`"outcome":"failed"`, item("sonarr", 3, 1))
	faults.fail = map[string]int{"GET /api/v3/series/3": 500}
	remove(`"outcome":"failed"`, item("sonarr", 3, 1))
	faults.fail = map[string]int{"GET /api/v3/queue/details": 500}
	remove(`"outcome":"failed"`, item("sonarr", 3, 1))
	faults.fail = map[string]int{}

	// Removing the title, or leaving it monitored.
	rules(`,"after":"keep"`)
	remove(`"outcome":"deleted"`, item("radarr", 3, 0))
	send("GET", "instances/radarr/api/v3/movie/3", "", 200, `"monitored":false`)
	// A whole series is unmonitored before its files go.
	rules(`,"seriesScope":"series","protectFavourites":false`)
	faults.fail = map[string]int{"PUT /api/v3/series/editor": 500}
	remove(`"outcome":"failed"`, item("sonarr", 4, 0))
	faults.fail = map[string]int{}
	rules(`,"after":"exclude","seriesScope":"series","protectFavourites":false`)
	remove(`"outcome":"deleted"`, item("sonarr", 4, 0), item("radarr-4k", 1, 0))
	send("GET", "instances/sonarr/api/v3/series/4", "", 404)
	send("GET", "instances/radarr-4k/api/v3/movie/1", "", 404)

	rules(`,"maxPerRun":1`)
	send("POST", "cleanup/delete", `{"items":[`+item("radarr", 1, 0)+","+item("radarr", 2, 0)+`]}`, 400, "too_many")
	for _, body := range []string{`{`, `{"items":[]}`} {
		send("POST", "cleanup/delete", body, 400, "invalid_request")
	}
	for _, extra := range []string{`,"maxPerRun":0`, `,"after":"x"`} {
		send("PUT", "cleanup/rules", `{"watchedDays":1`+extra+`}`, 400, "invalid_request")
	}
	faults.fail = map[string]int{"GET /Users": 500}
	send("POST", "cleanup/delete", `{"items":[`+item("radarr", 1, 0)+`]}`, 502, "media_server_unavailable")
	faults.fail = map[string]int{}

	// Without its log, nothing is deleted.
	rules("")
	if _, err := db.Exec("DROP TABLE cleanup_log"); err != nil {
		t.Fatal(err)
	}
	send("GET", "cleanup/log", "", http.StatusInternalServerError, "internal")
}
