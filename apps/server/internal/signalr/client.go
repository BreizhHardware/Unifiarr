// Package signalr receives the real-time messages of Sonarr, Radarr and Prowlarr.
//
// It implements the part of the SignalR protocol that these applications use: the
// negotiation, then the JSON hub protocol over a WebSocket.
package signalr

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/coder/websocket"
)

const (
	hubPath         = "/signalr/messages"
	recordSeparator = 0x1e
	// The server pings every 15 seconds and gives a client 30 seconds of silence.
	pingInterval = 15 * time.Second
	idleTimeout  = 45 * time.Second
	readLimit    = 32 << 20
)

const (
	typeInvocation = 1
	typePing       = 6
	typeClose      = 7
)

// Message is one notification of an instance, such as a queue or command update.
type Message struct {
	Name string          `json:"name"`
	Body json.RawMessage `json:"body"`
}

// Client connects to the hub of one instance.
type Client struct {
	// URL is the base address of the instance, with its URL base.
	URL    *url.URL
	APIKey string
}

// Redirects are refused: Go would forward the API key header to the new host.
var httpClient = &http.Client{
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Listen connects and calls handle for each message until the connection ends.
// connected is called once the hub has accepted the connection. The result is never nil.
func (c Client) Listen(ctx context.Context, connected func(), handle func(Message)) error {
	setup, cancelSetup := context.WithTimeout(ctx, idleTimeout)
	defer cancelSetup()

	conn, err := c.dial(setup)
	if err != nil {
		return err
	}
	defer func() { _ = conn.CloseNow() }()
	conn.SetReadLimit(readLimit)

	if err := send(setup, conn, map[string]any{"protocol": "json", "version": 1}); err != nil {
		return err
	}
	records, err := receive(setup, conn)
	if err != nil {
		return fmt.Errorf("handshake: %w", err)
	}
	var handshake struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(records[0], &handshake); err != nil {
		return fmt.Errorf("handshake: %w", err)
	}
	if handshake.Error != "" {
		return fmt.Errorf("handshake: %s", handshake.Error)
	}
	connected()

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go ping(ctx, conn)

	// Messages may arrive in the same frame as the handshake answer.
	for records = records[1:]; ; {
		for _, record := range records {
			if err := dispatch(record, handle); err != nil {
				return err
			}
		}
		read, done := context.WithTimeout(ctx, idleTimeout)
		records, err = receive(read, conn)
		done()
		if err != nil {
			return err
		}
	}
}

func (c Client) dial(ctx context.Context) (*websocket.Conn, error) {
	hub := c.URL.JoinPath(hubPath)
	header := http.Header{"X-Api-Key": {c.APIKey}}

	negotiate := hub.JoinPath("negotiate")
	negotiate.RawQuery = "negotiateVersion=1"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, negotiate.String(), nil)
	if err != nil {
		return nil, err
	}
	request.Header = header.Clone()
	response, err := httpClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("negotiate: %w", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("negotiate: status %d", response.StatusCode)
	}
	var session struct {
		ConnectionToken string `json:"connectionToken"`
	}
	if err := json.NewDecoder(response.Body).Decode(&session); err != nil {
		return nil, fmt.Errorf("negotiate: %w", err)
	}
	if session.ConnectionToken == "" {
		return nil, errors.New("negotiate: no connection token")
	}

	hub.RawQuery = url.Values{"id": {session.ConnectionToken}}.Encode()
	conn, _, err := websocket.Dial(ctx, hub.String(), &websocket.DialOptions{
		HTTPClient: httpClient, HTTPHeader: header,
	})
	if err != nil {
		return nil, fmt.Errorf("websocket: %w", err)
	}
	return conn, nil
}

func send(ctx context.Context, conn *websocket.Conn, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return conn.Write(ctx, websocket.MessageText, append(data, recordSeparator))
}

// receive reads one frame and splits it into its records. It returns at least one.
func receive(ctx context.Context, conn *websocket.Conn) ([][]byte, error) {
	_, data, err := conn.Read(ctx)
	if err != nil {
		return nil, err
	}
	trimmed, complete := bytes.CutSuffix(data, []byte{recordSeparator})
	if !complete {
		return nil, errors.New("incomplete record")
	}
	return bytes.Split(trimmed, []byte{recordSeparator}), nil
}

func dispatch(record []byte, handle func(Message)) error {
	var envelope struct {
		Type      int       `json:"type"`
		Target    string    `json:"target"`
		Arguments []Message `json:"arguments"`
		Error     string    `json:"error"`
	}
	if err := json.Unmarshal(record, &envelope); err != nil {
		return fmt.Errorf("invalid record: %w", err)
	}
	switch envelope.Type {
	case typeInvocation:
		if envelope.Target == "receiveMessage" {
			for _, message := range envelope.Arguments {
				handle(message)
			}
		}
	case typeClose:
		return fmt.Errorf("closed by the instance: %s", envelope.Error)
	}
	return nil
}

func ping(ctx context.Context, conn *websocket.Conn) {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			// A failed write also fails the pending read, which reports it.
			_ = send(ctx, conn, map[string]int{"type": typePing})
		}
	}
}
