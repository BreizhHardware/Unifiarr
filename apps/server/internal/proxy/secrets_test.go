package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestDefinitionSecretsAreMaskedAndPutBack(t *testing.T) {
	const stored = `{"id":3,"fields":[{"name":"password","type":"password","value":"hunter2-secret"},` +
		`{"name":"cookie","type":"textbox","value":"session=abc"},{"name":"user","value":"me"}]}`
	var received []string
	var reading int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			if reading != 0 {
				w.WriteHeader(reading)
				return
			}
			_, _ = io.WriteString(w, stored)
			return
		}
		body, _ := io.ReadAll(r.Body)
		received = append(received, string(body))
		_, _ = io.WriteString(w, `{}`)
	}))
	defer upstream.Close()
	address, _ := url.Parse(upstream.URL)
	api := New([]config.Instance{{ID: "p", Type: config.Prowlarr, URL: address}}, nil, nil, nil)
	call := func(method, path, body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/instances/p/api/v1/"+path, strings.NewReader(body)))
		return recorder
	}

	read := call(http.MethodGet, "indexer/3", "").Body.String()
	if strings.Contains(read, "hunter2") || strings.Contains(read, "session=abc") || !strings.Contains(read, `"me"`) {
		t.Fatalf("secrets not masked: %s", read)
	}

	call(http.MethodPut, "indexer/3", read)
	call(http.MethodPost, "indexer/test", read)
	for _, body := range received {
		if !strings.Contains(body, "hunter2-secret") || !strings.Contains(body, "session=abc") {
			t.Fatalf("secrets not restored: %s", body)
		}
	}

	// A new indexer, one without secrets and what is not JSON go through as sent.
	for _, body := range []string{
		`{"fields":[{"name":"password","value":"********"}]}`, `{"id":3,"fields":[]}`, "nope",
	} {
		call(http.MethodPost, "indexer/test", body)
		if received[len(received)-1] != body {
			t.Fatalf("changed: %s", received[len(received)-1])
		}
	}

	reading = http.StatusNotFound
	count := len(received)
	if code := call(http.MethodPut, "indexer/3", read).Code; code != http.StatusBadGateway || len(received) != count {
		t.Fatalf("saved without the secrets: %d", code)
	}
}

func TestSecretsOfOtherProvidersAreRestored(t *testing.T) {
	const stored = `{"id":2,"fields":[{"name":"url","value":"https://hook.invalid/?apikey=abc123"}]}`
	var reads, received []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			reads = append(reads, r.URL.Path)
			_, _ = io.WriteString(w, stored)
			return
		}
		body, _ := io.ReadAll(r.Body)
		received = append(received, string(body))
	}))
	defer upstream.Close()
	address, _ := url.Parse(upstream.URL)
	api := New([]config.Instance{{ID: "s", Type: config.Sonarr, URL: address}}, nil, nil, nil)
	send := func(body string) {
		request := httptest.NewRequest(http.MethodPut, "/api/instances/s/api/v5/connection/2", strings.NewReader(body))
		api.ServeHTTP(httptest.NewRecorder(), request)
	}

	send(`{"id":2,"fields":[{"name":"url","value":"https://hook.invalid/?apikey=********"}]}`)
	send(`{"id":2,"fields":[{"name":"url","value":"https://other.invalid/?apikey=********"},{"name":"new","value":"********"}]}`)

	if len(reads) != 2 || reads[0] != "/api/v5/connection/2" {
		t.Fatalf("read: %v", reads)
	}
	if !strings.Contains(received[0], "apikey=abc123") || strings.Contains(received[1], "abc123") {
		t.Fatalf("sent: %v", received)
	}
}
