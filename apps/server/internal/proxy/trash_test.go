package proxy

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/trash"
)

// faulty fails the requests a test names, "METHOD path", and passes the others.
type faulty struct {
	next http.RoundTripper
	fail map[string]int
}

func (f *faulty) RoundTrip(r *http.Request) (*http.Response, error) {
	for match, status := range f.fail {
		method, path, _ := strings.Cut(match, " ")
		if r.Method == method && strings.HasSuffix(r.URL.Host+r.URL.Path, path) {
			recorder := httptest.NewRecorder()
			recorder.WriteHeader(status)
			_, _ = recorder.WriteString(`[{"errorMessage":"Refused"}]`)
			return recorder.Result(), nil
		}
	}
	return f.next.RoundTrip(r)
}

type trashBench struct {
	t      *testing.T
	api    *API
	faults *faulty
}

func newTrashBench(t *testing.T) trashBench {
	t.Helper()
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	db, err := store.OpenMemory(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	instances := demo.Instances()
	other, _ := url.Parse("http://nowhere.invalid")
	instances = append(instances, config.Instance{ID: "down", Type: config.Radarr, URL: other})
	api := New(instances, NewMonitor(instances), nil, faults)
	api.UseStore(db)
	return trashBench{t, api, faults}
}

func (b trashBench) send(method, path, body string, status int) string {
	b.t.Helper()
	recorder := httptest.NewRecorder()
	b.api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader(body)))
	if recorder.Code != status {
		b.t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
	}
	return recorder.Body.String()
}

func (b trashBench) preview(instance, body string) trash.Preview {
	b.t.Helper()
	var preview trash.Preview
	answer := b.send("POST", "trash/"+instance+"/profiles/demo-french/preview", body, 200)
	if err := json.Unmarshal([]byte(answer), &preview); err != nil {
		b.t.Fatal(err)
	}
	return preview
}

const chosen = `{"options":{"formats":["demo-x265","demo-hdr"],"scores":{"demo-multi":900},
"sizes":"movie","naming":{"movieFolderFormat":"default"}}}`

func TestApplyAndRestoreAProfile(t *testing.T) {
	b := newTrashBench(t)
	if list := b.send("GET", "trash/radarr/profiles", "", 200); !strings.Contains(list, `"applied":false`) {
		t.Fatal(list)
	}
	before := b.send("GET", "instances/radarr/api/v3/customformat", "", 200)

	fresh := b.preview("radarr", "{}")
	if fresh.Profile.Action != trash.Create || len(fresh.Formats) != 2 || len(fresh.Conflicts) != 0 {
		t.Fatalf("fresh: %+v", fresh)
	}
	full := b.preview("radarr", chosen)
	if len(full.Formats) != 3 || len(full.Conflicts) != 1 || len(full.Sizes) != 1 || len(full.Naming) != 1 {
		t.Fatalf("full: %+v", full)
	}

	b.send("POST", "trash/radarr/profiles/demo-french/apply", chosen, 204)
	after := b.preview("radarr", "{}")
	if after.Profile.Action != trash.Unchanged || !after.Profile.Managed || len(after.Sizes) != 0 || len(after.Naming) != 0 {
		t.Fatalf("after: %+v %+v", after, after.Options)
	}
	if after.Options.Scores["demo-multi"] != 900 {
		t.Fatal("the chosen score is lost")
	}
	list := b.send("GET", "trash/radarr/profiles", "", 200)
	if !strings.Contains(list, `"applied":true`) || !strings.Contains(list, `"outdated":false`) || strings.Contains(list, `"restorable":null`) {
		t.Fatal(list)
	}

	// A second application: a format is given up and another score chosen.
	fewer := `{"options":{"formats":[],"scores":{"demo-multi":1},"sizes":""}}`
	if preview := b.preview("radarr", fewer); preview.Profile.Action != trash.Update {
		t.Fatalf("fewer: %+v", preview)
	}
	b.send("POST", "trash/radarr/profiles/demo-french/apply", fewer, 204)
	b.send("POST", "trash/radarr/rollback", "", 204)
	if b.preview("radarr", "{}").Options.Scores["demo-multi"] != 900 {
		t.Fatal("the previous choices are not restored")
	}
	b.send("POST", "trash/radarr/rollback", "", 204)
	b.send("POST", "trash/radarr/rollback", "", 404)
	if restored := b.send("GET", "instances/radarr/api/v3/customformat", "", 200); restored != before {
		t.Fatalf("formats: %s, were %s", restored, before)
	}
	if b.preview("radarr", "{}").Profile.Action != trash.Create {
		t.Fatal("the profile is still there")
	}
}

func TestUnmanagedItemsNeedConfirmation(t *testing.T) {
	b := newTrashBench(t)
	// Someone else made a format of the same name.
	b.send("POST", "instances/sonarr/api/v3/customformat", `{"name":"demo multi","specifications":[]}`, 201)
	answer := b.send("POST", "trash/sonarr/profiles/demo-french/apply", `{}`, 409)
	if !strings.Contains(answer, "Demo MULTi") {
		t.Fatal(answer)
	}
	b.send("POST", "trash/sonarr/profiles/demo-french/apply", `{"overwrite":["Demo MULTi"]}`, 204)
}

func TestTrashFailures(t *testing.T) {
	b := newTrashBench(t)
	for _, path := range []string{"trash/prowlarr/profiles", "trash/absent/profiles"} {
		b.send("GET", path, "", 404)
	}
	b.send("GET", "trash/down/profiles", "", 502)
	b.send("POST", "trash/radarr/profiles/absent/preview", "{}", 404)
	b.send("POST", "trash/radarr/profiles/demo-french/preview", "nope", 400)
	b.send("POST", "trash/absent/profiles/demo-french/preview", "{}", 404)
	b.send("POST", "trash/absent/profiles/demo-french/apply", "{}", 404)
	b.send("POST", "trash/absent/rollback", "", 404)

	b.faults.fail = map[string]int{"GET /customformat": 500}
	b.send("POST", "trash/radarr/profiles/demo-french/preview", "{}", 502)
	b.send("POST", "trash/radarr/profiles/demo-french/apply", "{}", 502)

	// Refused half way: what was written can still be undone.
	for _, match := range []string{
		"POST /customformat", "POST /qualityprofile", "PUT /qualitydefinition/update", "PUT /config/naming/1",
	} {
		b.faults.fail = map[string]int{match: 400}
		if answer := b.send("POST", "trash/radarr/profiles/demo-french/apply", chosen, 400); !strings.Contains(answer, "Refused") {
			t.Fatal(match, answer)
		}
		b.faults.fail = map[string]int{}
		b.send("POST", "trash/radarr/rollback", "", 204)
	}

	b.send("POST", "trash/radarr/profiles/demo-french/apply", chosen, 204)
	for _, match := range []string{
		"PUT /config/naming/1", "PUT /qualitydefinition/update", "DELETE /qualityprofile/3", "DELETE /customformat/2",
	} {
		b.faults.fail = map[string]int{match: 500}
		b.send("POST", "trash/radarr/rollback", "", 502)
	}
	// What is already gone does not stop the restoration.
	b.faults.fail = map[string]int{"DELETE /customformat/2": 404}
	b.send("POST", "trash/radarr/rollback", "", 204)

	bare := New(demo.Instances(), nil, nil, demo.New())
	recorder := httptest.NewRecorder()
	bare.ServeHTTP(recorder, httptest.NewRequest("GET", "/api/trash/radarr/profiles", nil))
	if recorder.Code != http.StatusNotFound {
		t.Error("answered without a database")
	}

	broken := newTrashBench(t)
	broken.faults.fail = map[string]int{"GET codeload.github.com/TRaSH-Guides/Guides/tar.gz/refs/heads/master": 500}
	broken.send("GET", "trash/radarr/profiles", "", 502)
}
