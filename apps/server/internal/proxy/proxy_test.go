package proxy

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr/signalrtest"
)

// Obviously fake, so that the secret scanner leaves it alone.
var key = strings.Repeat("fake", 4)

func instance(t *testing.T, id string, kind config.Type, address string) config.Instance {
	t.Helper()
	parsed, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	return config.Instance{ID: id, Name: id, Type: kind, URL: parsed, APIKey: config.Secret(key)}
}

func serve(t *testing.T, handler http.HandlerFunc) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return server
}

func call(api http.Handler, method, target string, body string, header ...string) (*http.Response, string) {
	request := httptest.NewRequest(method, target, strings.NewReader(body))
	for index := 0; index+1 < len(header); index += 2 {
		request.Header.Set(header[index], header[index+1])
	}
	recorder := httptest.NewRecorder()
	api.ServeHTTP(recorder, request)
	return recorder.Result(), recorder.Body.String()
}

func newAPI(instances ...config.Instance) *API {
	return New(instances, NewMonitor(instances), func(*http.Request) bool { return true }, nil)
}

func TestRelayHidesKeysBothWays(t *testing.T) {
	var seen *http.Request
	var sent string
	upstream := serve(t, func(w http.ResponseWriter, r *http.Request) {
		seen = r
		data, _ := io.ReadAll(r.Body)
		sent = string(data)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Set-Cookie", "upstream=1")
		w.Header().Set("Etag", "abc")
		_, _ = io.WriteString(w, `{"id":12345678901234567,"apiKey":"`+key+`","password":"hunter2","proxyPassword":"",
			"fields":[{"name":"apiKey","value":"other-secret","privacy":"apiKey"},{"name":"user","value":"bob","privacy":"userName"},
			{"name":"cookie","value":"c","privacy":"password"}],
			"history":["http://p/dl?apikey=abc123&file=x","magnet:?passkey=zzz","key is `+key+` <b>"]}`)
	})
	api := newAPI(instance(t, "a", config.Sonarr, upstream.URL+"/sonarr"))

	response, body := call(api, "PUT", "/api/instances/a/api/v3/config/host?x=1&ApiKey=mine&access_token=t", `{"a":1}`,
		"Cookie", "unifiarr_session=s", "Authorization", "Bearer x", "X-Api-Key", "mine", "Content-Type", "application/json")

	if seen.URL.Path != "/sonarr/api/v3/config/host" || seen.URL.RawQuery != "x=1" || sent != `{"a":1}` {
		t.Errorf("forwarded %s?%s %q", seen.URL.Path, seen.URL.RawQuery, sent)
	}
	if seen.Header.Get("X-Api-Key") != key || seen.Header.Get("Cookie") != "" || seen.Header.Get("Authorization") != "" {
		t.Errorf("forwarded headers: %v", seen.Header)
	}
	for _, secret := range []string{key, "hunter2", "other-secret", "abc123", "zzz", `"c"`} {
		if strings.Contains(body, secret) {
			t.Errorf("%q leaks: %s", secret, body)
		}
	}
	for _, kept := range []string{"12345678901234567", `"bob"`, "file=x", "<b>", `"proxyPassword":""`} {
		if !strings.Contains(body, kept) {
			t.Errorf("%q is lost: %s", kept, body)
		}
	}
	if response.Header.Get("Set-Cookie") != "" || response.Header.Get("Etag") != "" ||
		!strings.Contains(response.Header.Get("Content-Security-Policy"), "sandbox") {
		t.Errorf("answer headers: %v", response.Header)
	}
}

func TestRelayContentTypes(t *testing.T) {
	upstream := serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "poster.jpg"):
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = io.WriteString(w, key)
		case strings.HasSuffix(r.URL.Path, "log"):
			w.Header().Set("Content-Type", "text/plain")
			_, _ = io.WriteString(w, "key="+key)
		case strings.HasSuffix(r.URL.Path, "broken"):
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, "{"+key)
		case strings.HasSuffix(r.URL.Path, "compressed"):
			w.Header().Set("Content-Encoding", "br")
		case strings.HasSuffix(r.URL.Path, "redirect"):
			http.Redirect(w, r, "http://internal.example/login", http.StatusFound)
		case strings.HasSuffix(r.URL.Path, "truncated"):
			w.Header().Set("Content-Length", "100")
		default:
			w.WriteHeader(http.StatusNotModified)
		}
	})
	api := newAPI(instance(t, "a", config.Radarr, upstream.URL))

	for path, want := range map[string]struct {
		status int
		body   string
	}{
		"MediaCover/1/poster.jpg": {200, key},
		"api/v3/log":              {200, "key=********"},
		"api/v3/broken":           {200, "{********"},
		"api/v3/compressed":       {502, "upstream_failed"},
		"api/v3/redirect":         {502, "upstream_failed"},
		"api/v3/truncated":        {502, "upstream_failed"},
		"api/v3/cached":           {304, ""},
	} {
		response, body := call(api, "GET", "/api/instances/a/"+path, "")
		if response.StatusCode != want.status || !strings.Contains(body, want.body) || response.Header.Get("Location") != "" {
			t.Errorf("%s: %d %q", path, response.StatusCode, body)
		}
	}
}

func TestRelayRefusals(t *testing.T) {
	upstream := serve(t, func(http.ResponseWriter, *http.Request) { t.Error("must not be reached") })
	api := newAPI(instance(t, "a", config.Sonarr, upstream.URL))

	for _, path := range []string{
		"/api/instances/b/api/v3/series", "/api/instances/a/initialize.json", "/api/instances/a/login",
		"/api/instances/a/api/%2e%2e/initialize.json", "/api/instances/a/api%2F..%2Finitialize.json",
		"/api/instances/a/api/v3%5C..%5Cinitialize.json", "/api/instances/a/",
	} {
		response, _ := call(api, "GET", path, "")
		if response.StatusCode == http.StatusOK {
			t.Errorf("%s was relayed", path)
		}
	}

	down := newAPI(instance(t, "a", config.Sonarr, "http://127.0.0.1:1"))
	response, body := call(down, "GET", "/api/instances/a/api/v3/series", "")
	if response.StatusCode != http.StatusBadGateway || strings.Contains(body, "127.0.0.1") {
		t.Errorf("%d %s", response.StatusCode, body)
	}
}

func TestListAndHealth(t *testing.T) {
	upstream := func(current, version string) *httptest.Server {
		return serve(t, func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/api":
				_, _ = io.WriteString(w, `{"current":"`+current+`"}`)
			case "/api/" + version + "/system/status":
				_, _ = io.WriteString(w, `{"version":"9.9"}`)
			case "/api/" + version + "/health":
				_, _ = io.WriteString(w, `[{"source":"S","type":"warning","message":"bad `+key+`","wikiUrl":"u"}]`)
			default:
				w.WriteHeader(http.StatusNotFound)
			}
		})
	}
	denied := serve(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) })
	odd := serve(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "<html>") })
	api := newAPI(
		instance(t, "v5", config.Sonarr, upstream("v5", "v5").URL),
		instance(t, "v4", config.Sonarr, upstream("v3", "v3").URL),
		instance(t, "prowlarr", config.Prowlarr, upstream("v1", "v1").URL),
		instance(t, "denied", config.Radarr, denied.URL),
		instance(t, "odd", config.Radarr, odd.URL),
		instance(t, "missing", config.Radarr, upstream("v3", "v0").URL),
		instance(t, "down", config.Radarr, "http://127.0.0.1:1"),
	)

	_, body := call(api, "GET", "/api/instances", "")
	if !strings.Contains(body, `{"id":"v5","name":"v5","type":"sonarr"}`) || strings.Contains(body, "http") {
		t.Errorf("list: %s", body)
	}

	_, body = call(api, "GET", "/api/unified/health", "")
	if strings.Contains(body, key) {
		t.Errorf("the key leaks: %s", body)
	}
	var result struct {
		Instances []Health `json:"instances"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil {
		t.Fatal(err)
	}
	got := []string{}
	for _, health := range result.Instances {
		got = append(got, health.ID+":"+health.APIVersion+":"+health.Version+":"+health.Error)
	}
	want := "v5:v5:9.9: v4:v3:9.9: prowlarr:v1:9.9: denied:::unauthorized odd:::unexpected missing:v3::unexpected down:::unreachable"
	if strings.Join(got, " ") != want || len(result.Instances[0].Issues) != 1 {
		t.Errorf("got %v", got)
	}
}

func TestEvents(t *testing.T) {
	checkInterval = 20 * time.Millisecond
	hub := signalrtest.New(t, "{}\x1e"+`{"type":1,"target":"receiveMessage","arguments":[{"name":"queue","body":{"apiKey":"secret-value"}},{"name":"command"}]}`+"\x1e")
	a := instance(t, "a", config.Sonarr, hub.URL+"/base")
	a.APIKey = signalrtest.Key
	monitor := NewMonitor([]config.Instance{a})
	var signedIn atomic.Bool
	signedIn.Store(true)
	api := New([]config.Instance{a}, monitor, func(*http.Request) bool { return signedIn.Load() }, nil)
	server := serve(t, api.ServeHTTP)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	if response, err := http.Get(server.URL + "/api/events"); err != nil || response.StatusCode == http.StatusOK {
		t.Fatalf("a plain request was accepted: %v", err)
	}
	conn, _, err := websocket.Dial(ctx, server.URL+"/api/events", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.CloseNow() }()
	follow, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() { monitor.Follow(follow, a); close(done) }()

	var names []string
	for len(names) < 4 {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err, names)
		}
		if strings.Contains(string(data), "secret-value") {
			t.Errorf("a secret leaks: %s", data)
		}
		var event Event
		if err := json.Unmarshal(data, &event); err != nil || event.InstanceID != "a" {
			t.Fatalf("%s %v", data, err)
		}
		names = append(names, event.Name)
	}
	if strings.Join(names, " ") != "unifiarr/connection queue command unifiarr/connection" {
		t.Errorf("got %v", names)
	}
	stop()
	<-done

	signedIn.Store(false)
	for err == nil {
		_, _, err = conn.Read(ctx)
	}
	if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Errorf("got %v", err)
	}
}

func TestSlowSubscribersAreDropped(t *testing.T) {
	monitor := NewMonitor(nil)
	messages, unsubscribe := monitor.subscribe()
	defer unsubscribe()
	monitor.publish(Event{Body: json.RawMessage("not json")})
	for range backlog + 1 {
		monitor.publish(Event{Name: "x"})
	}
	count := 0
	for range messages {
		count++
	}
	if count != backlog {
		t.Errorf("got %d", count)
	}
}

func TestArtworkIsCachedByTheBrowser(t *testing.T) {
	upstream := serve(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "missing") {
			w.WriteHeader(http.StatusNotFound)
		}
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("image"))
	})
	api := newAPI(instance(t, "tv", config.Sonarr, upstream.URL))
	for target, want := range map[string]string{
		"poster.jpg?h=abc":       "private, max-age=31536000, immutable",
		"poster.jpg?lastWrite=1": "private, max-age=31536000, immutable",
		"poster.jpg":             "private, max-age=3600",
		"missing.jpg?h=abc":      "",
	} {
		response, _ := call(api, http.MethodGet, "/api/instances/tv/api/v3/mediacover/1/"+target, "")
		if got := response.Header.Get("Cache-Control"); got != want {
			t.Errorf("%s: %q, want %q", target, got, want)
		}
	}
}
