// Package mcp serves an optional Model Context Protocol server, off until it is
// turned on. Each tool calls the API of Unifiarr, so what it answers is masked as
// what the browser gets, and it can do no more than the interface. It only reads
// until changes, then deletions, are allowed.
package mcp

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// The setting that holds the SHA-256 of the token: a copy of the database
// opens nothing.
const setting = "mcp_token"

// The setting that holds what the tools may do.
const accessSetting = "mcp_access"

// What the tools may do, each level with those before it.
const (
	readAccess = iota
	writeAccess
	deleteAccess
)

var accesses = []string{"read", "write", "delete"}

// The most titles one search answers.
const maxTitles = 50

// Service turns the server on and off, and serves it.
type Service struct {
	db       *sql.DB
	api      http.Handler
	settings *http.ServeMux
	protocol http.Handler
}

// New returns the service. api is the API of Unifiarr, already signed in. The
// routes under /api/ must be behind the sign-in; /mcp checks its own token.
func New(db *sql.DB, api http.Handler) *Service {
	s := &Service{db: db, api: api, settings: http.NewServeMux()}
	s.settings.HandleFunc("GET /api/mcp", s.status)
	s.settings.HandleFunc("POST /api/mcp", s.enable)
	s.settings.HandleFunc("DELETE /api/mcp", s.disable)
	s.settings.HandleFunc("PUT /api/mcp", s.allow)
	// One server a level: a tool that is not allowed is not even listed.
	servers := []*mcp.Server{s.server(readAccess), s.server(writeAccess), s.server(deleteAccess)}
	s.protocol = mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		// An unreadable level leaves the least.
		access, _ := s.access(r.Context())
		return servers[access]
	},
		&mcp.StreamableHTTPOptions{
			Stateless: true, JSONResponse: true,
			// It refuses a reverse proxy on the same host, and the token already
			// stops a page that rebinds a name to this address.
			DisableLocalhostProtection: true,
		})
	return s
}

// ServeHTTP implements http.Handler.
func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		s.settings.ServeHTTP(w, r)
		return
	}
	stored, err := s.stored(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	if stored == "" {
		http.NotFound(w, r)
		return
	}
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || subtle.ConstantTimeCompare([]byte(stored), []byte(digest(token))) != 1 {
		w.Header().Set("WWW-Authenticate", "Bearer")
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	s.protocol.ServeHTTP(w, r)
}

func digest(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *Service) stored(ctx context.Context) (string, error) { return s.value(ctx, setting) }

func (s *Service) access(ctx context.Context) (int, error) {
	value, err := s.value(ctx, accessSetting)
	return max(slices.Index(accesses, value), readAccess), err
}

func (s *Service) keep(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
		key, value)
	return err
}

func (s *Service) value(ctx context.Context, key string) (string, error) {
	var value string
	err := s.db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = ?", key).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return value, err
}

func answer(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, err error) {
	slog.Error("mcp", "error", err)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusInternalServerError)
	_, _ = w.Write([]byte(`{"error":"internal"}`))
}

func (s *Service) status(w http.ResponseWriter, r *http.Request) {
	value, err := s.stored(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	access, err := s.access(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	answer(w, map[string]any{"enabled": value != "", "access": accesses[access]})
}

// allow changes what the tools may do.
func (s *Service) allow(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Access string `json:"access"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&input) != nil ||
		!slices.Contains(accesses, input.Access) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid_request"}`))
		return
	}
	if err := s.keep(r.Context(), accessSetting, input.Access); err != nil {
		fail(w, err)
		return
	}
	slog.Info("the access of the MCP server changed", "access", input.Access)
	answer(w, map[string]string{"access": input.Access})
}

// enable makes a token, which revokes the previous one. It is only shown now.
func (s *Service) enable(w http.ResponseWriter, r *http.Request) {
	token := rand.Text()
	if err := s.keep(r.Context(), setting, digest(token)); err != nil {
		fail(w, err)
		return
	}
	slog.Info("the MCP server is on, with a new token")
	answer(w, map[string]string{"token": token})
}

func (s *Service) disable(w http.ResponseWriter, r *http.Request) {
	// Turned on again, it only reads.
	_, err := s.db.ExecContext(r.Context(), "DELETE FROM settings WHERE key IN (?, ?)", setting, accessSetting)
	if err != nil {
		fail(w, err)
		return
	}
	slog.Info("the MCP server is off")
	answer(w, map[string]bool{"enabled": false})
}

// read answers what a GET on the API would.
func (s *Service) read(ctx context.Context, path string, query url.Values) (json.RawMessage, error) {
	return s.send(ctx, http.MethodGet, path, query, nil)
}

// send calls the API as the interface does. A nil body sends none.
func (s *Service) send(ctx context.Context, method, path string, query url.Values, body any) (json.RawMessage, error) {
	target := "/api/" + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	var sent io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		sent = bytes.NewReader(data)
	}
	request := httptest.NewRequestWithContext(ctx, method, target, sent)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	recorder := httptest.NewRecorder()
	s.api.ServeHTTP(recorder, request)
	if recorder.Code >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("unifiarr answered %d: %s", recorder.Code, strings.TrimSpace(recorder.Body.String()))
	}
	if recorder.Body.Len() == 0 {
		return json.RawMessage(`{"done":true}`), nil
	}
	return recorder.Body.Bytes(), nil
}

func text(data []byte, err error) (*mcp.CallToolResult, any, error) {
	if err != nil {
		return nil, nil, err
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(data)}}}, nil, nil
}

type none struct{}

type search struct {
	Query string `json:"query,omitempty" jsonschema:"part of a title; empty lists the first ones"`
}

type period struct {
	Start string `json:"start" jsonschema:"first day, RFC 3339"`
	End   string `json:"end" jsonschema:"last day, RFC 3339, at most 100 days later"`
}

type chosen struct {
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr, from list_instances"`
}

// add registers a tool that only reads.
func add[In any](server *mcp.Server, name, description string, run func(context.Context, In) ([]byte, error)) {
	mcp.AddTool(server,
		&mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true}},
		func(ctx context.Context, _ *mcp.CallToolRequest, input In) (*mcp.CallToolResult, any, error) {
			return text(run(ctx, input))
		})
}

// get is the tool that reads one route as it is.
func (s *Service) get(path string) func(context.Context, none) ([]byte, error) {
	return func(ctx context.Context, _ none) ([]byte, error) { return s.read(ctx, path, nil) }
}

func (s *Service) server(access int) *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "unifiarr", Version: "1"}, nil)
	add(server, "list_instances", "The servers, their state, version and health warnings", s.get("unified/health"))
	add(server, "search_library", "Series and movies of every instance", s.search)
	add(server, "calendar", "Episodes and movie releases between two days",
		func(ctx context.Context, p period) ([]byte, error) {
			return s.read(ctx, "unified/calendar", url.Values{"start": {p.Start}, "end": {p.End}})
		})
	add(server, "queue", "What one Sonarr or Radarr is downloading", s.queue)
	add(server, "cleanup_preview", "What the cleanup rules would delete. Deletes nothing", s.get("cleanup/preview"))
	add(server, "cleanup_log", "The latest deletions of the cleanup", s.get("cleanup/log"))
	s.discovery(server)
	if access >= writeAccess {
		s.changes(server)
	}
	if access >= deleteAccess {
		s.deletions(server)
	}
	return server
}

func (s *Service) search(ctx context.Context, input search) ([]byte, error) {
	data, err := s.read(ctx, "unified/library", nil)
	if err != nil {
		return nil, err
	}
	var library struct {
		Titles      []map[string]any `json:"titles"`
		Unavailable []any            `json:"unavailable"`
	}
	if err := json.Unmarshal(data, &library); err != nil {
		return nil, err
	}
	wanted := strings.ToLower(input.Query)
	library.Titles = slices.DeleteFunc(library.Titles, func(item map[string]any) bool {
		title, _ := item["title"].(string)
		return !strings.Contains(strings.ToLower(title), wanted)
	})
	total := len(library.Titles)
	return json.Marshal(map[string]any{
		"total": total, "titles": library.Titles[:min(total, maxTitles)], "unavailable": library.Unavailable,
	})
}

// base is where the API of a Sonarr or a Radarr is.
func (s *Service) base(ctx context.Context, id string) (string, instance, error) {
	data, err := s.read(ctx, "unified/health", nil)
	if err != nil {
		return "", instance{}, err
	}
	var health struct {
		Instances []instance `json:"instances"`
	}
	if err := json.Unmarshal(data, &health); err != nil {
		return "", instance{}, err
	}
	for _, found := range health.Instances {
		if found.ID == id && found.APIVersion != "" && (found.Type == "sonarr" || found.Type == "radarr") {
			return "instances/" + found.ID + "/api/" + found.APIVersion + "/", found, nil
		}
	}
	return "", instance{}, errors.New("no such Sonarr or Radarr, or it cannot be reached")
}

type instance struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	APIVersion string `json:"apiVersion"`
}

func (s *Service) queue(ctx context.Context, input chosen) ([]byte, error) {
	base, _, err := s.base(ctx, input.Instance)
	if err != nil {
		return nil, err
	}
	return s.read(ctx, base+"queue/details", nil)
}
