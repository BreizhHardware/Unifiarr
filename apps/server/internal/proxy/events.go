package proxy

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr"
)

const (
	// connectionEvent reports the state of the live connection of an instance.
	connectionEvent = "unifiarr/connection"
	// A browser that falls this far behind is disconnected.
	backlog      = 256
	writeTimeout = 10 * time.Second
)

// checkInterval is how often a browser connection is pinged and its session checked.
var checkInterval = 30 * time.Second

// Event is a message of an instance, sent to the browsers.
type Event struct {
	InstanceID string          `json:"instanceId"`
	Name       string          `json:"name"`
	Body       json.RawMessage `json:"body,omitempty"`
}

// Monitor keeps the live connections of the instances and spreads their messages.
type Monitor struct {
	masker masker

	mu          sync.Mutex
	up          map[string]bool
	subscribers map[chan []byte]bool
}

// NewMonitor returns a monitor of the instances.
func NewMonitor(instances []config.Instance) *Monitor {
	m := &Monitor{up: map[string]bool{}, subscribers: map[chan []byte]bool{}}
	for _, instance := range instances {
		m.masker.keys = append(m.masker.keys, instance.APIKey.Reveal())
	}
	return m
}

// Follow keeps the live connection of one instance until the context ends.
func (m *Monitor) Follow(ctx context.Context, instance config.Instance) {
	logger := slog.With("instance", instance.ID)
	client := signalr.Client{URL: instance.URL, APIKey: instance.APIKey.Reveal()}
	client.Follow(ctx, logger, func(up bool) { m.setUp(instance.ID, up) }, func(message signalr.Message) {
		logger.Debug("real-time message", "name", message.Name)
		event := Event{InstanceID: instance.ID, Name: message.Name}
		if len(message.Body) > 0 {
			event.Body = m.masker.json(message.Body)
		}
		m.publish(event)
	})
}

// Simulate marks an instance connected without a connection, for the demo.
func (m *Monitor) Simulate(id string) { m.setUp(id, true) }

func (m *Monitor) setUp(id string, up bool) {
	m.mu.Lock()
	changed := m.up[id] != up
	m.up[id] = up
	m.mu.Unlock()
	if changed {
		body, _ := json.Marshal(map[string]bool{"connected": up})
		m.publish(Event{InstanceID: id, Name: connectionEvent, Body: body})
	}
}

func (m *Monitor) connected(id string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.up[id]
}

func (m *Monitor) publish(event Event) {
	data, err := json.Marshal(event)
	if err != nil {
		slog.Warn("invalid real-time message", "instance", event.InstanceID, "name", event.Name)
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for subscriber := range m.subscribers {
		select {
		case subscriber <- data:
		default:
			delete(m.subscribers, subscriber)
			close(subscriber)
		}
	}
}

// Close ends the browser connections, which then come back to the next monitor.
func (m *Monitor) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	for subscriber := range m.subscribers {
		delete(m.subscribers, subscriber)
		close(subscriber)
	}
}

func (m *Monitor) subscribe() (chan []byte, func()) {
	subscriber := make(chan []byte, backlog)
	m.mu.Lock()
	defer m.mu.Unlock()
	m.subscribers[subscriber] = true
	return subscriber, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		delete(m.subscribers, subscriber)
	}
}

// events rebroadcasts the messages to a browser over a WebSocket.
func (a *API) events(signedIn func(*http.Request) bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Subscribe first, so that nothing is lost once the browser is connected.
		messages, unsubscribe := a.monitor.subscribe()
		defer unsubscribe()
		// Accept refuses pages of another origin.
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer func() { _ = conn.CloseNow() }()
		ctx := conn.CloseRead(r.Context())
		ticker := time.NewTicker(checkInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if !signedIn(r) {
					_ = conn.Close(websocket.StatusPolicyViolation, "signed out")
					return
				}
				if err := conn.Ping(ctx); err != nil {
					return
				}
			case data, open := <-messages:
				if !open {
					_ = conn.Close(websocket.StatusTryAgainLater, "too slow")
					return
				}
				write, cancel := context.WithTimeout(ctx, writeTimeout)
				err := conn.Write(write, websocket.MessageText, data)
				cancel()
				if err != nil {
					return
				}
			}
		}
	}
}
