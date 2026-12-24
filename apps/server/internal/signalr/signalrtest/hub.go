// Package signalrtest is a fake SignalR hub for tests.
package signalrtest

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/coder/websocket"
)

// Key is the API key the fake hub expects.
const Key = "test-key"

// New serves a hub under /base that answers the handshake with the first frame,
// then sends the others and closes the connection.
func New(t *testing.T, frames ...string) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /base/signalr/messages/negotiate", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Api-Key") != Key {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = io.WriteString(w, `{"connectionToken":"token"}`)
	})
	mux.HandleFunc("GET /base/signalr/messages", func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer func() { _ = conn.CloseNow() }()
		if _, _, err := conn.Read(r.Context()); err != nil || r.URL.Query().Get("id") != "token" {
			return
		}
		for _, frame := range frames {
			if err := conn.Write(r.Context(), websocket.MessageText, []byte(frame)); err != nil {
				return
			}
		}
		_ = conn.Close(websocket.StatusNormalClosure, "")
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}
