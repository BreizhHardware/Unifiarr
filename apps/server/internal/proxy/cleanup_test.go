package proxy

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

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

func TestAutomaticCleanup(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, faults)
	api.UseStore(db)
	api.UseMediaServers(demo.MediaServers())
	send := func(method, path, body string, status int, want string) string {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/cleanup/"+path, strings.NewReader(body)))
		if recorder.Code != status || !strings.Contains(recorder.Body.String(), want) {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
		return recorder.Body.String()
	}
	rules := func(extra string) {
		t.Helper()
		send("PUT", "rules", `{"enabled":true,"instances":["radarr","sonarr"]`+extra+`}`, 200, "")
	}
	waiting := func() []pending {
		t.Helper()
		var found []pending
		if err := json.Unmarshal([]byte(send("GET", "pending", "", 200, "[")), &found); err != nil {
			t.Fatal(err)
		}
		return found
	}
	age := func() {
		t.Helper()
		if _, err := db.Exec("UPDATE cleanup_pending SET listed = '2000-01-01T00:00:00Z'"); err != nil {
			t.Fatal(err)
		}
	}
	// Not automatic: a pass lists nothing.
	rules("")
	send("POST", "run", "", 204, "")
	if len(waiting()) != 0 {
		t.Error("something waits without the automatic mode")
	}
	send("PUT", "rules", `{"graceDays":0}`, 400, "invalid_request")

	rules(`,"automatic":true,"maxPerRun":1`)
	send("POST", "run", "", 204, "")
	first := waiting()
	if len(first) < 2 {
		t.Fatalf("waiting = %v", first)
	}
	// Still within the grace period.
	send("POST", "run", "", 204, "")
	send("GET", "log", "", 200, "[]")

	// One is kept, then everything else is overdue: one goes per pass.
	kept, err := json.Marshal(map[string]any{
		"instanceId": first[0].Instance, "id": first[0].ID, "season": first[0].Season, "kept": true,
	})
	if err != nil {
		t.Fatal(err)
	}
	send("PUT", "pending", string(kept), 204, "")
	send("PUT", "pending", `{"instanceId":"radarr","id":999}`, 404, "not_found")
	send("PUT", "pending", `nonsense`, 400, "invalid_request")
	age()
	// What is downloading stays listed.
	send("POST", "run", "", 204, "")
	send("GET", "log", "", 200, "[]")
	for _, instance := range []string{"radarr", "sonarr"} {
		for id := 1; id <= 3; id++ {
			recorder := httptest.NewRecorder()
			api.ServeHTTP(recorder, httptest.NewRequest("DELETE",
				"/api/instances/"+instance+"/api/v3/queue/"+strconv.Itoa(id), nil))
		}
	}
	// Nothing changes when a library cannot be read.
	faults.fail["GET /movie"] = 500
	send("POST", "run", "", 502, "")
	delete(faults.fail, "GET /movie")
	send("GET", "log", "", 200, "[]")
	send("POST", "run", "", 204, "")
	send("GET", "log", "", 200, `"outcome":"deleted"`)
	if strings.Count(send("GET", "log", "", 200, ""), `"outcome"`) != 1 {
		t.Error("more than the cap was deleted")
	}

	// The scheduler makes passes until stopped.
	rules(`,"automatic":true`)
	ctx, stop := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { api.Schedule(ctx, time.Millisecond, time.Hour); close(done) }()
	for range 500 {
		if strings.Count(send("GET", "log", "", 200, ""), `"outcome"`) == len(first)-1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	<-done

	// Turned off, only what is kept remains.
	rules("")
	if left := waiting(); len(left) != 1 || !left[0].Kept {
		t.Errorf("waiting = %v", left)
	}
	_ = db.Close()
	send("GET", "pending", "", 500, "internal")
	send("PUT", "pending", string(kept), 500, "internal")
	send("POST", "run", "", 500, "internal")
}
