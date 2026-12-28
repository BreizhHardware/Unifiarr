package connections

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func TestConnections(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	file := config.Config{Instances: demo.Instances()[:1], MediaServers: demo.MediaServers()}
	fileID := file.Instances[0].ID
	var served []config.Instance
	var watched []config.MediaServer
	stopped := 0
	build := func(instances []config.Instance, media []config.MediaServer) Running {
		served, watched = instances, media
		return Running{
			Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) }),
			Feed:    func(context.Context, url.Values) ([]byte, error) { return []byte("calendar"), nil },
			Stop:    func() { stopped++ },
		}
	}
	service, err := New(t.Context(), db, file, demo.New(), build)
	if err != nil {
		t.Fatal(err)
	}
	send := func(method, path, body string, status int, want ...string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		service.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader(body)))
		if recorder.Code != status {
			t.Errorf("%s %s %s = %d %s", method, path, body, recorder.Code, recorder.Body)
		}
		for _, part := range want {
			if !strings.Contains(recorder.Body.String(), part) {
				t.Errorf("%s %s lacks %s: %s", method, path, part, recorder.Body)
			}
		}
		for _, instance := range demo.Instances() {
			if strings.Contains(recorder.Body.String(), instance.APIKey.Reveal()) {
				t.Errorf("%s %s reveals a key", method, path)
			}
		}
	}

	send("GET", "anything", "", http.StatusTeapot)
	send("GET", "connections", "", 200, `"id":"`+fileID+`"`, `"file":true`, `"type":"jellyfin"`)

	sonarr := `"type":"sonarr","name":"My Sonarr!","url":"http://sonarr.example/"`
	send("POST", "connections", `{`+sonarr+`,"apiKey":"secret-one"}`, 200, `"id":"my-sonarr"`)
	send("POST", "connections", `{`+sonarr+`,"apiKey":"secret-one"}`, 200, `"id":"my-sonarr-2"`)
	send("POST", "connections", `{"type":"sonarr","name":"é","url":"http://s.example","apiKey":"k"}`, 200, `"id":"server"`)
	if len(served) != 4 || stopped != 3 || len(watched) != len(file.MediaServers) {
		t.Errorf("served %d, stopped %d", len(served), stopped)
	}

	// The key is kept, but never sent to another address.
	send("PUT", "connections/my-sonarr", `{`+sonarr+`}`, 200)
	send("PUT", "connections/my-sonarr",
		`{"type":"sonarr","name":"s","url":"http://elsewhere.example"}`, 400, "key_required")
	if served[1].APIKey.Reveal() != "secret-one" {
		t.Error("the key was lost")
	}

	bazarr := `{"type":"bazarr","name":"Subs","url":"http://bazarr.example","apiKey":"k","sonarr":"`
	send("POST", "connections", bazarr+`"}`, 400, "bazarr_handles")
	send("POST", "connections", bazarr+`nobody"}`, 400, "bazarr_handles")
	send("POST", "connections", bazarr+`my-sonarr"}`, 200, `"sonarr":"my-sonarr"`)
	send("DELETE", "connections/my-sonarr", "", 409, "in_use")
	send("PUT", "connections/my-sonarr",
		`{"type":"radarr","name":"r","url":"http://sonarr.example","apiKey":"k"}`, 409, "in_use")
	send("DELETE", "connections/subs", "", 204)
	send("DELETE", "connections/my-sonarr", "", 204)
	send("DELETE", "connections/my-sonarr", "", 404, "not_found")
	send("DELETE", "connections/"+fileID, "", 409, "from_file")
	send("PUT", "connections/"+fileID, `{}`, 409, "from_file")

	send("POST", "connections", `{`, 400, "invalid_request")
	send("POST", "connections", `{"type":"x","name":"n"}`, 400, "invalid_request")
	send("POST", "connections", `{"type":"sonarr","name":"n","url":"ftp://a","apiKey":"k"}`, 400, "invalid_url")
	send("POST", "connections/test", `{}`, 400, "invalid_request")

	// Trying saves nothing. A saved connection is tried with its own key.
	for _, found := range file.Instances {
		send("POST", "connections/test", `{"id":"`+found.ID+`","type":"`+string(found.Type)+
			`","name":"n","url":"`+found.URL.String()+`"}`, 200, `"reachable":true`)
	}
	media := file.MediaServers[0]
	send("POST", "connections/test",
		`{"id":"`+media.ID+`","type":"jellyfin","name":"n","url":"`+media.URL.String()+`"}`, 200, `"reachable":true`)
	send("POST", "connections/test",
		`{"type":"jellyfin","name":"n","url":"http://nowhere.example","apiKey":"k"}`, 200, `"reachable":false`)
	send("POST", "connections", `{"type":"jellyfin","name":"Home","url":"http://home.example","apiKey":"k"}`, 200)
	if len(watched) != len(file.MediaServers)+1 {
		t.Errorf("%d media servers", len(watched))
	}

	if calendar, err := service.Feed(t.Context(), nil); err != nil || string(calendar) != "calendar" {
		t.Error("no feed")
	}
	// An address that cannot be read is left out, and the file wins over the database.
	if _, err := db.Exec("INSERT INTO connections VALUES ('bad','sonarr','b','x','k','',''), (?,'sonarr','b','http://a','k','','')",
		fileID); err != nil {
		t.Fatal(err)
	}
	before := len(served)
	send("DELETE", "connections/server", "", 204)
	if len(served) != before-1 {
		t.Errorf("served %d after %d", len(served), before)
	}
	before = stopped
	service.Close()
	if stopped != before+1 {
		t.Error("not stopped")
	}

	if _, err := db.Exec("DROP TABLE connections"); err != nil {
		t.Fatal(err)
	}
	send("GET", "connections", "", 500, "internal")
	send("POST", "connections", `{}`, 500)
	send("DELETE", "connections/a", "", 500)
	send("POST", "connections/test", `{}`, 500)
	if _, err := New(t.Context(), db, file, nil, build); err == nil {
		t.Error("started without its table")
	}
}
