package signalr_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr/signalrtest"
)

const rs = "\x1e"

func client(t *testing.T, address, key string) signalr.Client {
	t.Helper()
	parsed, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	return signalr.Client{URL: parsed, APIKey: key}
}

func TestListenReceivesMessages(t *testing.T) {
	hub := signalrtest.New(t,
		"{}"+rs+`{"type":1,"target":"receiveMessage","arguments":[{"name":"queue","body":{"a":1}}]}`+rs,
		`{"type":6}`+rs+`{"type":1,"target":"other","arguments":[{"name":"x"}]}`+rs,
		`{"type":1,"target":"receiveMessage","arguments":[{"name":"command"}]}`+rs,
	)

	connected := false
	var names []string
	err := client(t, hub.URL+"/base", signalrtest.Key).Listen(context.Background(),
		func() { connected = true },
		func(message signalr.Message) { names = append(names, message.Name) })

	if err == nil || !connected || strings.Join(names, ",") != "queue,command" {
		t.Fatalf("connected %v, names %v, error %v", connected, names, err)
	}
}

func TestListenFailures(t *testing.T) {
	for name, tc := range map[string]struct{ frame, want string }{
		"refused handshake": {`{"error":"unsupported"}` + rs, "unsupported"},
		"bad handshake":     {"nope" + rs, "handshake"},
		"truncated record":  {"{}", "incomplete record"},
		"invalid record":    {"{}" + rs + "nope" + rs, "invalid record"},
		"close message":     {"{}" + rs + `{"type":7,"error":"bye"}` + rs, "bye"},
	} {
		hub := signalrtest.New(t, tc.frame)
		err := client(t, hub.URL+"/base", signalrtest.Key).Listen(context.Background(), func() {}, func(signalr.Message) {})
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v", name, err)
		}
	}
}

func TestNegotiationFailuresNeverLeakTheKey(t *testing.T) {
	var forwarded atomic.Bool
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { forwarded.Store(true) }))
	defer other.Close()

	answers := map[string]http.HandlerFunc{
		"status 307": func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, other.URL, http.StatusTemporaryRedirect)
		},
		"negotiate:":          func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "<html>") },
		"no connection token": func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "{}") },
		"websocket": func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost {
				_, _ = io.WriteString(w, `{"connectionToken":"t"}`)
			}
		},
	}
	for want, handler := range answers {
		server := httptest.NewServer(handler)
		err := client(t, server.URL, "secret").Listen(context.Background(), func() {}, func(signalr.Message) {})
		server.Close()
		if err == nil || !strings.Contains(err.Error(), want) || strings.Contains(err.Error(), "secret") {
			t.Errorf("%s: got %v", want, err)
		}
	}
	if forwarded.Load() {
		t.Error("the redirect was followed")
	}

	if err := client(t, "http://127.0.0.1:1", "k").Listen(context.Background(), nil, nil); err == nil {
		t.Error("expected a connection error")
	}
}

func TestFollowReconnectsUntilCancelled(t *testing.T) {
	hub := signalrtest.New(t, "{}"+rs+`{"type":1,"target":"receiveMessage","arguments":[{"name":"queue"}]}`+rs)
	ctx, cancel := context.WithCancel(context.Background())
	var count atomic.Int32

	client(t, hub.URL+"/base", signalrtest.Key).Follow(ctx, slog.New(slog.DiscardHandler), func(bool) {}, func(signalr.Message) {
		if count.Add(1) == 2 {
			cancel()
		}
	})

	if count.Load() < 2 {
		t.Fatal("did not reconnect")
	}
}

func TestFollowStopsWhileWaiting(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 1500*1000*1000)
	defer cancel()
	client(t, "http://127.0.0.1:1", "k").Follow(ctx, slog.New(slog.DiscardHandler), func(bool) {}, nil)
}
