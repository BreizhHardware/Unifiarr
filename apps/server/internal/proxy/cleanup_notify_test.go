package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

// discordFake takes what goes to Discord and lets the rest through.
type discordFake struct {
	next   http.RoundTripper
	status int
	sent   []string
}

func (f *discordFake) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Host != "discord.com" {
		return f.next.RoundTrip(r)
	}
	body, _ := io.ReadAll(r.Body)
	if f.status < 300 {
		f.sent = append(f.sent, string(body))
	}
	return &http.Response{StatusCode: f.status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(""))}, nil
}

func TestCleanupNotification(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	discord := &discordFake{next: demo.New(), status: 204}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, discord)
	api.UseStore(db)
	api.UseMediaServers(demo.MediaServers())
	send := func(method, path, body string, status int, want string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/cleanup/"+path, strings.NewReader(body)))
		if recorder.Code != status || !strings.Contains(recorder.Body.String(), want) {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
	}
	const hook = `{"url":"https://discord.com/api/webhooks/1/secret"}`

	send("GET", "notification", "", 200, `{"configured":false}`)
	send("POST", "notification/test", "", 409, "no_webhook")
	send("PUT", "notification", `{"url":"http://192.168.1.1/api/webhooks/1"}`, 400, "invalid_webhook")
	send("PUT", "notification", hook, 204, "")
	send("GET", "notification", "", 200, `{"configured":true}`)
	send("POST", "notification/test", "", 204, "")

	// A failure is tried again, then each title is announced once.
	discord.sent, discord.status = nil, 500
	send("POST", "notification/test", "", 502, "webhook_failed")
	send("PUT", "rules", `{"enabled":true,"instances":["radarr"],"unwatchedDays":100,"automatic":true}`, 200, "")
	send("POST", "run", "", 204, "")
	discord.status = 204
	send("POST", "run", "", 204, "")
	first := len(discord.sent)
	if first == 0 || !strings.Contains(discord.sent[0], "Scheduled for deletion") ||
		strings.Contains(discord.sent[0], "secret") {
		t.Fatalf("announced %v", discord.sent)
	}
	t.Log(discord.sent[0])
	send("POST", "run", "", 204, "")
	if len(discord.sent) != first {
		t.Errorf("announced again: %d then %d", first, len(discord.sent))
	}

	send("PUT", "notification", `{"url":""}`, 204, "")
	send("GET", "notification", "", 200, `{"configured":false}`)
}
