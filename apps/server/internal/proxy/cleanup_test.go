package proxy

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func TestCleanup(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, faults)
	api.UseStore(db)
	send := func(method, path, body string, status int, want string) string {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader(body)))
		if recorder.Code != status || !strings.Contains(recorder.Body.String(), want) {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
		return recorder.Body.String()
	}
	// The candidates, as "title" or "title season".
	preview := func() []string {
		t.Helper()
		var result cleanup.Result
		if err := json.Unmarshal([]byte(send("GET", "cleanup/preview", "", 200, "candidates")), &result); err != nil {
			t.Fatal(err)
		}
		names := []string{}
		for _, candidate := range result.Candidates {
			name := candidate.Title
			if candidate.Season != nil {
				name += " " + strconv.Itoa(*candidate.Season)
			}
			names = append(names, name)
		}
		slices.Sort(names)
		return slices.Compact(names)
	}
	expect := func(want ...string) {
		t.Helper()
		if got := preview(); !slices.Equal(got, want) {
			t.Errorf("candidates = %q, want %q", got, want)
		}
	}
	rules := func(extra string) {
		t.Helper()
		send("PUT", "cleanup/rules", `{"enabled":true,"instances":["radarr","radarr-4k","sonarr"]`+extra+`}`, 200, "")
	}

	// Off until turned on, and without a media server nothing is judged.
	send("GET", "cleanup/rules", "", 200, `"enabled":false`)
	send("GET", "cleanup/preview", "", 409, "cleanup_disabled")
	rules("")
	send("GET", "cleanup/preview", "", 409, "cleanup_disabled")
	api.UseMediaServers(demo.MediaServers())

	// Copper Valley is being watched at season 2: its first season only goes.
	expect("Copper Valley 1", "Orbit of Sparrows 1", "Paper Comet")
	rules(`,"unwatchedDays":100`)
	expect("Copper Valley 1", "Orbit of Sparrows 1", "Paper Comet", "Seven Winters of Salt")
	// Hearted in Jellyfin: kept, unless favourites are not protected.
	rules(`,"unwatchedDays":100,"protectFavourites":false`)
	expect("Copper Valley 1", "Night Shift at Pier Nine 1", "Night Shift at Pier Nine 2",
		"Orbit of Sparrows 1", "Paper Comet", "Seven Winters of Salt")
	rules(`,"seriesScope":"series"`)
	expect("Orbit of Sparrows", "Paper Comet")
	rules(`,"watchedDays":365`)
	expect()

	// A heart in Unifiarr keeps a title too.
	var library struct {
		Titles []struct{ Title, Key string }
	}
	_ = json.Unmarshal([]byte(send("GET", "unified/library", "", 200, "")), &library)
	for _, title := range library.Titles {
		if title.Title == "Paper Comet" {
			path := "favourites/movie/" + title.Key[strings.LastIndex(title.Key, ":")+1:]
			send("PUT", path, "", 204, "")
			send("PUT", path, "", 204, "")
			send("GET", "favourites", "", 200, `"type":"movie"`)
			rules("")
			expect("Copper Valley 1", "Orbit of Sparrows 1")
			send("DELETE", path, "", 204, "")
			send("GET", "favourites", "", 200, `[]`)
		}
	}
	rules(`,"excludedTags":["favourite"],"excludedCollections":["demo collection"]`)
	preview()

	for _, body := range []string{`{`, `{"watchedDays":0}`, `{"seriesScope":"x"}`, `{"instances":["prowlarr"]}`} {
		send("PUT", "cleanup/rules", body, 400, "invalid_request")
	}
	for _, path := range []string{"favourites/music/1", "favourites/movie/x"} {
		send("PUT", path, "", 404, "not_found")
	}

	// Anything that cannot be read whole gives no candidate.
	rules("")
	for match, want := range map[string]string{
		"GET /Users": "media_server_unavailable", "GET /Items": "media_server_unavailable",
		"GET /api/v3/movie": "upstream_failed", "GET /api/v3/tag": "upstream_failed",
		"GET /api/v3/episodefile": "upstream_failed", "GET /api": "upstream_failed",
	} {
		faults.fail = map[string]int{match: 500}
		send("GET", "cleanup/preview", "", 502, want)
	}
	faults.fail = map[string]int{}

	_ = db.Close()
	for _, request := range [][2]string{
		{"GET", "cleanup/rules"}, {"GET", "cleanup/preview"}, {"GET", "favourites"},
		{"PUT", "favourites/movie/1"}, {"PUT", "cleanup/rules"},
	} {
		send(request[0], request[1], `{}`, http.StatusInternalServerError, "internal")
	}
}
