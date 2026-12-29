// Package connections adds servers from the interface to those of the
// configuration file, and applies a change without a restart.
package connections

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"unicode"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/proxy"
)

const jellyfin = "jellyfin"

// Running serves the API of one set of servers until it is stopped.
type Running struct {
	Handler http.Handler
	Feed    func(ctx context.Context, query url.Values) ([]byte, error)
	Stop    func()
}

// Build starts serving a set of servers.
type Build func([]config.Instance, []config.MediaServer) Running

// Service serves the API, with the routes that manage the servers.
type Service struct {
	db        *sql.DB
	file      config.Config
	transport http.RoundTripper
	build     Build
	mux       *http.ServeMux
	running   atomic.Pointer[Running]
	// One change at a time.
	mu sync.Mutex
}

// server is a connection as the interface knows it: its key is never sent.
type server struct {
	ID     string `json:"id"`
	Kind   string `json:"type"`
	Name   string `json:"name"`
	URL    string `json:"url"`
	Sonarr string `json:"sonarr,omitempty"`
	Radarr string `json:"radarr,omitempty"`
	// From the configuration file, which the interface does not change.
	File bool `json:"file"`
	key  config.Secret
}

type input struct {
	ID     string `json:"id"`
	Kind   string `json:"type"`
	Name   string `json:"name"`
	URL    string `json:"url"`
	APIKey string `json:"apiKey"`
	Sonarr string `json:"sonarr"`
	Radarr string `json:"radarr"`
}

// New starts serving the servers of the file and of the database.
func New(ctx context.Context, db *sql.DB, file config.Config, transport http.RoundTripper, build Build) (*Service, error) {
	s := &Service{db: db, file: file, transport: transport, build: build, mux: http.NewServeMux()}
	s.mux.HandleFunc("GET /api/connections", s.list)
	s.mux.HandleFunc("POST /api/connections", s.save)
	s.mux.HandleFunc("PUT /api/connections/{id}", s.save)
	s.mux.HandleFunc("DELETE /api/connections/{id}", s.remove)
	s.mux.HandleFunc("POST /api/connections/test", s.test)
	s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { s.running.Load().Handler.ServeHTTP(w, r) })
	return s, s.apply(ctx)
}

// ServeHTTP implements http.Handler.
func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.mux.ServeHTTP(w, r) }

// Feed is the calendar feed of the servers being served.
func (s *Service) Feed(ctx context.Context, query url.Values) ([]byte, error) {
	return s.running.Load().Feed(ctx, query)
}

// Close stops what follows the servers.
func (s *Service) Close() { s.running.Load().Stop() }

// servers lists the file's connections, then the others.
func (s *Service) servers(ctx context.Context) ([]server, error) {
	found := []server{}
	for _, i := range s.file.Instances {
		found = append(found, server{
			ID: i.ID, Kind: string(i.Type), Name: i.Name, URL: i.URL.String(),
			Sonarr: i.Sonarr, Radarr: i.Radarr, File: true, key: i.APIKey,
		})
	}
	for _, m := range s.file.MediaServers {
		found = append(found, server{
			ID: m.ID, Kind: cmp.Or(m.Kind, jellyfin), Name: m.ID, URL: m.URL.String(), File: true, key: m.APIKey,
		})
	}
	rows, err := s.db.QueryContext(ctx,
		"SELECT id, kind, name, url, api_key, sonarr, radarr FROM connections ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var c server
		var key string
		if err := rows.Scan(&c.ID, &c.Kind, &c.Name, &c.URL, &key, &c.Sonarr, &c.Radarr); err != nil {
			return nil, err
		}
		c.key = config.Secret(key)
		// The file wins over a connection of the same identifier.
		if !slices.ContainsFunc(found, func(other server) bool { return other.ID == c.ID }) {
			found = append(found, c)
		}
	}
	return found, rows.Err()
}

// apply serves the current servers, then stops serving the previous ones.
func (s *Service) apply(ctx context.Context) error {
	found, err := s.servers(ctx)
	if err != nil {
		return err
	}
	var instances []config.Instance
	var media []config.MediaServer
	for _, c := range found {
		address, err := config.ParseURL(c.URL)
		if err != nil {
			slog.Warn("a connection is ignored", "id", c.ID, "error", err)
			continue
		}
		if c.Kind == jellyfin || c.Kind == config.Seerr {
			server := config.MediaServer{ID: c.ID, URL: address, APIKey: c.key}
			if c.Kind == config.Seerr {
				server.Kind = config.Seerr
			}
			media = append(media, server)
			continue
		}
		instances = append(instances, config.Instance{
			ID: c.ID, Name: c.Name, Type: config.Type(c.Kind), URL: address, APIKey: c.key,
			Sonarr: c.Sonarr, Radarr: c.Radarr,
		})
	}
	running := s.build(instances, media)
	if previous := s.running.Swap(&running); previous != nil {
		previous.Stop()
	}
	return nil
}

func (s *Service) list(w http.ResponseWriter, r *http.Request) {
	found, err := s.servers(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"connections": found})
}

// read validates what the interface sends about the connection with this
// identifier, empty for a new one. It returns the code of what is wrong.
func (s *Service) read(r *http.Request, id string, found []server) (server, string) {
	var in input
	if json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<14)).Decode(&in) != nil {
		return server{}, "invalid_request"
	}
	c := server{
		ID: id, Kind: in.Kind, Name: strings.TrimSpace(in.Name),
		Sonarr: in.Sonarr, Radarr: in.Radarr, key: config.Secret(strings.TrimSpace(in.APIKey)),
	}
	var current *server
	if id == "" {
		// A test of a saved connection names it.
		id = in.ID
	}
	if index := slices.IndexFunc(found, func(other server) bool { return other.ID == id }); index >= 0 {
		current = &found[index]
	}
	if !slices.Contains([]string{"sonarr", "radarr", "prowlarr", "bazarr", jellyfin, config.Seerr}, c.Kind) || c.Name == "" {
		return c, "invalid_request"
	}
	address, err := config.ParseURL(strings.TrimSpace(in.URL))
	if err != nil {
		return c, "invalid_url"
	}
	c.URL = address.String()
	if c.key == "" {
		// A saved key only goes where it already went.
		if current == nil || current.URL != c.URL || current.Kind != c.Kind {
			return c, "key_required"
		}
		c.key = current.key
	}
	if c.Kind != "bazarr" {
		c.Sonarr, c.Radarr = "", ""
		return c, ""
	}
	handles := func(id, kind string) bool {
		return id == "" || slices.ContainsFunc(found, func(other server) bool { return other.ID == id && other.Kind == kind })
	}
	if c.Sonarr+c.Radarr == "" || !handles(c.Sonarr, "sonarr") || !handles(c.Radarr, "radarr") {
		return c, "bazarr_handles"
	}
	return c, ""
}

// identify makes a new identifier out of a name.
func identify(name string, found []server) string {
	base := strings.Trim(strings.Map(func(r rune) rune {
		if r < unicode.MaxASCII && (unicode.IsLetter(r) || unicode.IsDigit(r)) {
			return unicode.ToLower(r)
		}
		return '-'
	}, name), "-")
	if base == "" {
		base = "server"
	}
	base = base[:min(len(base), 36)]
	id := base
	for number := 2; slices.ContainsFunc(found, func(c server) bool { return c.ID == id }); number++ {
		id = base + "-" + strconv.Itoa(number)
	}
	return id
}

// changeable finds a connection that the interface may change.
func changeable(w http.ResponseWriter, id string, found []server) (server, bool) {
	index := slices.IndexFunc(found, func(c server) bool { return c.ID == id })
	switch {
	case index < 0:
		writeError(w, http.StatusNotFound, "not_found")
	case found[index].File:
		writeError(w, http.StatusConflict, "from_file")
	default:
		return found[index], true
	}
	return server{}, false
}

// used tells whether a Bazarr handles this connection.
func used(id string, found []server) bool {
	return slices.ContainsFunc(found, func(c server) bool { return c.Sonarr == id || c.Radarr == id })
}

func (s *Service) save(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ctx := context.WithoutCancel(r.Context())
	found, err := s.servers(ctx)
	if err != nil {
		internalError(w, err)
		return
	}
	id := r.PathValue("id")
	var current server
	if id != "" {
		var ok bool
		if current, ok = changeable(w, id, found); !ok {
			return
		}
	}
	c, problem := s.read(r, id, found)
	if problem != "" {
		writeError(w, http.StatusBadRequest, problem)
		return
	}
	if id != "" && c.Kind != current.Kind && used(id, found) {
		writeError(w, http.StatusConflict, "in_use")
		return
	}
	if id == "" {
		c.ID = identify(c.Name, found)
	}
	_, err = s.db.ExecContext(ctx,
		"INSERT INTO connections (id, kind, name, url, api_key, sonarr, radarr) VALUES (?, ?, ?, ?, ?, ?, ?)"+
			" ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, name = excluded.name, url = excluded.url,"+
			" api_key = excluded.api_key, sonarr = excluded.sonarr, radarr = excluded.radarr",
		c.ID, c.Kind, c.Name, c.URL, c.key.Reveal(), c.Sonarr, c.Radarr)
	if err == nil {
		err = s.apply(ctx)
	}
	if err != nil {
		internalError(w, err)
		return
	}
	slog.Info("connection saved", "id", c.ID, "type", c.Kind, "url", c.URL)
	writeJSON(w, http.StatusOK, c)
}

func (s *Service) remove(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ctx := context.WithoutCancel(r.Context())
	found, err := s.servers(ctx)
	if err != nil {
		internalError(w, err)
		return
	}
	c, ok := changeable(w, r.PathValue("id"), found)
	if !ok {
		return
	}
	if used(c.ID, found) {
		writeError(w, http.StatusConflict, "in_use")
		return
	}
	_, err = s.db.ExecContext(ctx, "DELETE FROM connections WHERE id = ?", c.ID)
	if err == nil {
		err = s.apply(ctx)
	}
	if err != nil {
		internalError(w, err)
		return
	}
	slog.Info("connection removed", "id", c.ID)
	w.WriteHeader(http.StatusNoContent)
}

// test tries a connection without saving it.
func (s *Service) test(w http.ResponseWriter, r *http.Request) {
	found, err := s.servers(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	c, problem := s.read(r, "", found)
	if problem != "" {
		writeError(w, http.StatusBadRequest, problem)
		return
	}
	address, _ := config.ParseURL(c.URL)
	var health proxy.Health
	switch c.Kind {
	case config.Seerr:
		health = proxy.ProbeSeerr(r.Context(), s.transport, config.MediaServer{URL: address, APIKey: c.key})
	case jellyfin:
		health = proxy.ProbeMediaServer(r.Context(), s.transport, config.MediaServer{URL: address, APIKey: c.key})
	default:
		health = proxy.Probe(r.Context(), s.transport, config.Instance{
			ID: "test", Type: config.Type(c.Kind), URL: address, APIKey: c.key,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reachable": health.Reachable, "error": health.Error, "version": health.Version,
	})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}

func internalError(w http.ResponseWriter, err error) {
	if !errors.Is(err, context.Canceled) {
		slog.Error("connections failed", "error", err)
	}
	writeError(w, http.StatusInternalServerError, "internal")
}
