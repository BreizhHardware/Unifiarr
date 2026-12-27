package mcp

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/proxy"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(r)
}

func TestServer(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	api := proxy.New(demo.Instances(), proxy.NewMonitor(demo.Instances()), nil, demo.New())
	api.UseStore(db)
	service := New(db, api)
	web := httptest.NewServer(service)
	defer web.Close()

	call := func(method, path, token string, status int) string {
		t.Helper()
		request := httptest.NewRequest(method, path, strings.NewReader(`{}`))
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		service.ServeHTTP(recorder, request)
		if recorder.Code != status {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
		return recorder.Body.String()
	}

	// Off until turned on.
	call("POST", "/mcp", "anything", 404)
	call("GET", "/api/mcp", "", 200)
	var made struct{ Token string }
	if err := json.Unmarshal([]byte(call("POST", "/api/mcp", "", 200)), &made); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(call("GET", "/api/mcp", "", 200), "true") {
		t.Error("not on")
	}
	call("POST", "/mcp", "", 401)
	call("POST", "/mcp", "wrong", 401)

	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(t.Context(), &mcp.StreamableClientTransport{
		Endpoint: web.URL + "/mcp", HTTPClient: &http.Client{Transport: bearer(made.Token)},
		DisableStandaloneSSE: true,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = session.Close() }()
	tools, err := session.ListTools(t.Context(), nil)
	if err != nil || len(tools.Tools) != 10 {
		t.Fatalf("tools: %v", err)
	}
	for _, tool := range tools.Tools {
		if !tool.Annotations.ReadOnlyHint {
			t.Errorf("%s does not say it only reads", tool.Name)
		}
	}
	use := func(name string, arguments map[string]any, failed bool, want string) {
		t.Helper()
		result, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: arguments})
		if err != nil {
			t.Fatal(err)
		}
		text := result.Content[0].(*mcp.TextContent).Text
		if result.IsError != failed || !strings.Contains(text, want) {
			t.Errorf("%s = %v %.300s", name, result.IsError, text)
		}
		for _, instance := range demo.Instances() {
			if strings.Contains(text, instance.APIKey.Reveal()) {
				t.Errorf("%s reveals a key", name)
			}
		}
	}
	use("list_instances", nil, false, `"radarr"`)
	use("search_library", map[string]any{"query": "paper comet"}, false, `"total":1`)
	use("calendar", map[string]any{"start": "2026-01-01T00:00:00Z", "end": "2026-02-01T00:00:00Z"}, false, "entries")
	use("calendar", map[string]any{"start": "x", "end": "y"}, true, "400")
	use("queue", map[string]any{"instance": "radarr"}, false, "downloading")
	use("queue", map[string]any{"instance": "prowlarr-none"}, true, "no such")
	use("cleanup_preview", nil, true, "cleanup_disabled")
	use("cleanup_log", nil, false, "[]")

	use("instance_options", map[string]any{"instance": "radarr"}, false, "rootFolders")
	use("lookup", map[string]any{"instance": "sonarr", "term": "a"}, false, "title")
	use("find_releases", map[string]any{"instance": "radarr", "id": 1}, false, "guid")
	use("find_releases", map[string]any{"instance": "sonarr", "id": 1}, true, "season")
	use("find_releases", map[string]any{"instance": "sonarr", "id": 1, "season": 1}, false, "guid")
	use("list_files", map[string]any{"instance": "radarr", "id": 2}, false, "[")
	use("list_files", map[string]any{"instance": "sonarr", "id": 2}, false, "[")
	for name, arguments := range map[string]map[string]any{
		"instance_options": {"instance": "none"},
		"lookup":           {"instance": "none", "term": "a"},
		"find_releases":    {"instance": "none", "id": 1},
		"list_files":       {"instance": "none", "id": 1},
	} {
		use(name, arguments, true, "no such")
	}

	// Reading only: a change is not even listed.
	if _, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: "add_title"}); err == nil {
		t.Error("changed while reading only")
	}
	allow := func(body string, status int) {
		t.Helper()
		recorder := httptest.NewRecorder()
		service.ServeHTTP(recorder, httptest.NewRequest("PUT", "/api/mcp", strings.NewReader(body)))
		if recorder.Code != status {
			t.Errorf("allow %s = %d %s", body, recorder.Code, recorder.Body)
		}
	}
	allow(`{"access":"root"}`, 400)
	allow(`{`, 400)
	allow(`{"access":"write"}`, 200)
	count := func(want int) {
		t.Helper()
		tools, err := session.ListTools(t.Context(), nil)
		if err != nil || len(tools.Tools) != want {
			t.Fatalf("%v tools, want %d: %v", len(tools.Tools), want, err)
		}
	}
	count(15)

	radarr := map[string]any{"instance": "radarr", "id": 2, "monitored": false}
	use("update_title", radarr, false, "")
	use("update_title", map[string]any{"instance": "sonarr", "id": 1, "qualityProfileId": 1}, false, "")
	use("update_title", map[string]any{"instance": "radarr", "id": 2}, true, "what to change")
	use("monitor_season", map[string]any{"instance": "sonarr", "seriesId": 1, "season": 1, "monitored": false}, false, "")
	use("monitor_season", map[string]any{"instance": "sonarr", "seriesId": 1, "season": 99, "monitored": false}, true, "no such season")
	use("monitor_season", map[string]any{"instance": "sonarr", "seriesId": 999, "season": 1, "monitored": false}, true, "404")
	use("search_downloads", map[string]any{"instance": "radarr", "id": 1}, false, "MoviesSearch")
	use("search_downloads", map[string]any{"instance": "sonarr", "id": 1}, false, "SeriesSearch")
	use("search_downloads", map[string]any{"instance": "sonarr", "id": 1, "season": 1}, false, "SeasonSearch")
	use("grab_release", map[string]any{"instance": "radarr", "id": 1, "guid": "x", "indexerId": 1}, false, "")
	use("grab_release", map[string]any{"instance": "sonarr", "id": 1, "guid": "x", "indexerId": 1}, true, "season")
	title := map[string]any{"instance": "radarr", "externalId": 1, "qualityProfileId": 1, "rootFolder": "/demo"}
	use("add_title", title, true, "no such title")
	for name, arguments := range map[string]map[string]any{
		"update_title":     {"instance": "none", "id": 1},
		"monitor_season":   {"instance": "none", "seriesId": 1, "season": 1, "monitored": true},
		"search_downloads": {"instance": "none", "id": 1},
		"grab_release":     {"instance": "none", "id": 1, "guid": "x", "indexerId": 1},
		"add_title":        {"instance": "none", "externalId": 1, "qualityProfileId": 1, "rootFolder": "/"},
	} {
		use(name, arguments, true, "no such")
	}

	allow(`{"access":"delete"}`, 200)
	count(19)
	// Never without its confirmation.
	for name, arguments := range map[string]map[string]any{
		"delete_title":      {"instance": "radarr", "id": 3},
		"delete_file":       {"instance": "radarr", "fileId": 100},
		"remove_from_queue": {"instance": "radarr", "queueId": 1},
		"cleanup_delete":    {"items": []any{}},
	} {
		arguments["confirm"] = false
		use(name, arguments, true, "confirm")
	}
	use("delete_title", map[string]any{"instance": "radarr", "id": 3, "confirm": true}, false, "")
	use("delete_title", map[string]any{"instance": "sonarr", "id": 3, "confirm": true, "deleteFiles": true}, false, "")
	use("delete_file", map[string]any{"instance": "radarr", "fileId": 100, "confirm": true}, false, "")
	listed, err := session.CallTool(t.Context(), &mcp.CallToolParams{
		Name: "list_files", Arguments: map[string]any{"instance": "sonarr", "id": 2},
	})
	var files []struct{ ID int }
	if err != nil || json.Unmarshal([]byte(listed.Content[0].(*mcp.TextContent).Text), &files) != nil || len(files) == 0 {
		t.Fatal("no file to delete", err)
	}
	use("delete_file", map[string]any{"instance": "sonarr", "fileId": files[0].ID, "confirm": true}, false, "")
	use("remove_from_queue", map[string]any{"instance": "radarr", "queueId": 1, "confirm": true}, false, "")
	use("cleanup_delete", map[string]any{"confirm": true, "items": []any{map[string]any{"instanceId": "radarr", "id": 1}}}, true, "cleanup_disabled")
	for name, arguments := range map[string]map[string]any{
		"delete_title":      {"instance": "none", "id": 1},
		"delete_file":       {"instance": "none", "fileId": 1},
		"remove_from_queue": {"instance": "none", "queueId": 1},
	} {
		arguments["confirm"] = true
		use(name, arguments, true, "no such")
	}

	call("DELETE", "/api/mcp", "", 200)
	call("POST", "/mcp", made.Token, 404)
	if !strings.Contains(call("GET", "/api/mcp", "", 200), `"access":"read"`) {
		t.Error("the access stayed")
	}

	if _, err := db.Exec("DROP TABLE settings"); err != nil {
		t.Fatal(err)
	}
	for _, method := range []string{"GET", "POST", "DELETE"} {
		call(method, "/api/mcp", "", 500)
	}
	call("POST", "/mcp", "x", 500)
}
