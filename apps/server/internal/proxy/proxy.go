// Package proxy relays requests to the instances. It holds their API keys and
// removes secrets from their answers.
package proxy

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/http/httputil"
	"net/url"
	"path"
	"strconv"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// maxBody bounds the answers that are read in memory to be masked.
const maxBody = 64 << 20

// Request headers relayed to the instances. Cookies and credentials never are.
var relayed = []string{"Accept", "Content-Type", "If-Modified-Since", "If-None-Match", "User-Agent"}

// API serves the routes about instances.
type API struct {
	instances []config.Instance
	masker    masker
	monitor   *Monitor
	client    *http.Client
	handler   http.Handler
	releases  *releases
	guides    guides
	// Where the watch history comes from.
	mediaServers   []config.MediaServer
	requestServers []config.MediaServer
}

// UseMediaServers gives the cleanup the servers whose history it reads, and the
// Seerr whose requests it removes.
func (a *API) UseMediaServers(servers []config.MediaServer) {
	a.mediaServers, a.requestServers = nil, nil
	for _, server := range servers {
		if server.Kind == config.Seerr {
			a.requestServers = append(a.requestServers, server)
		} else {
			a.mediaServers = append(a.mediaServers, server)
		}
	}
	for _, server := range servers {
		a.masker.keys = append(a.masker.keys, server.APIKey.Reveal())
	}
}

// New returns the API. signedIn tells whether a long lived request may go on.
// transport reaches the instances; nil means the network.
func New(instances []config.Instance, monitor *Monitor, signedIn func(*http.Request) bool, transport http.RoundTripper) *API {
	a := &API{
		instances: instances,
		monitor:   monitor,
		releases:  newReleases(),
		client: &http.Client{
			Transport:     transport,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
	for _, instance := range instances {
		a.masker.keys = append(a.masker.keys, instance.APIKey.Reveal())
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/instances", a.list)
	mux.HandleFunc("GET /api/instances/{id}/download/{token}", a.download)
	mux.HandleFunc("/api/instances/{id}/{path...}", a.relay)
	mux.HandleFunc("GET /api/unified/health", a.health)
	mux.HandleFunc("GET /api/unified/library", a.library)
	mux.HandleFunc("GET /api/unified/calendar", a.calendar)
	mux.HandleFunc("GET /api/unified/search", a.search)
	a.trashRoutes(mux)
	a.cleanupRoutes(mux)
	a.filterRoutes(mux)
	a.bazarrSettingsRoutes(mux)
	mux.HandleFunc("GET /api/events", a.events(signedIn))
	a.handler = mux
	return a
}

// ServeHTTP implements http.Handler.
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) { a.handler.ServeHTTP(w, r) }

type summary struct {
	ID   string      `json:"id"`
	Name string      `json:"name"`
	Type config.Type `json:"type"`
}

func (a *API) list(w http.ResponseWriter, _ *http.Request) {
	list := []summary{}
	for _, instance := range a.instances {
		list = append(list, summary{ID: instance.ID, Name: instance.Name, Type: instance.Type})
	}
	writeJSON(w, http.StatusOK, map[string]any{"instances": list})
}

func (a *API) find(id string) (config.Instance, bool) {
	for _, instance := range a.instances {
		if instance.ID == id {
			return instance, true
		}
	}
	return config.Instance{}, false
}

// allowedPath limits the proxy to the API and the artwork of an instance: its
// other pages hold its API key.
func allowedPath(value string) bool {
	if value == "" || strings.Contains(value, "\\") || path.Clean("/" + value)[1:] != strings.TrimSuffix(value, "/") {
		return false
	}
	lower := strings.ToLower(value)
	return strings.HasPrefix(lower, "api/") || strings.HasPrefix(lower, "mediacover/") ||
		// The artwork of titles that are not in the library yet.
		strings.HasPrefix(lower, "mediacoverproxy/")
}

func (a *API) relay(w http.ResponseWriter, r *http.Request) {
	instance, found := a.find(r.PathValue("id"))
	target := r.PathValue("path")
	if !found || !allowedPath(target) || !relayable(instance, r.Method, target) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	searched := releasePath.MatchString(target)
	if searched && r.Method == http.MethodPost {
		if err := a.restore(r); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_request")
			return
		}
	}
	if provider := providerPath.FindStringSubmatch(target); provider != nil &&
		(r.Method == http.MethodPut || r.Method == http.MethodPost) {
		if err := a.unmask(instance, provider[1], r); err != nil {
			writeError(w, http.StatusBadGateway, "upstream_failed")
			return
		}
	}
	if general := generalPath.FindStringSubmatch(target); general != nil && r.Method == http.MethodPut {
		if err := a.restoreGeneral(instance, general[1], r); err != nil {
			writeError(w, http.StatusBadGateway, "upstream_failed")
			return
		}
	}
	// What an instance answers must never run in our origin.
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	proxy := &httputil.ReverseProxy{
		Transport: a.client.Transport,
		Rewrite: func(p *httputil.ProxyRequest) {
			address := *instance.URL
			address.Path += "/" + target
			query := p.In.URL.Query()
			for name := range query {
				if strings.EqualFold(name, "apikey") || strings.EqualFold(name, "access_token") {
					delete(query, name)
				}
			}
			address.RawQuery = query.Encode()
			p.Out.URL = &address
			p.Out.Host = address.Host
			header := http.Header{}
			for _, name := range relayed {
				if values := p.In.Header.Values(name); len(values) > 0 {
					header[name] = values
				}
			}
			header.Set("X-Api-Key", instance.APIKey.Reveal())
			p.Out.Header = header
		},
		ModifyResponse: func(response *http.Response) error {
			// A compressed answer is refused by sanitize.
			if searched && r.Method == http.MethodGet && response.StatusCode == http.StatusOK &&
				response.Header.Get("Content-Encoding") == "" {
				if err := a.hide(instance, response); err != nil {
					return err
				}
			}
			if err := a.sanitize(response); err != nil {
				return err
			}
			cacheArtwork(w, r, response)
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			var failure *url.Error
			if errors.As(err, &failure) {
				err = failure.Err
			}
			slog.Warn("request to an instance failed", "instance", instance.ID, "error", a.masker.text(err.Error()))
			writeError(w, http.StatusBadGateway, "upstream_failed")
		},
	}
	proxy.ServeHTTP(w, r)
}

// cacheArtwork lets the browser keep images, which are large and rarely change.
// Their addresses change with them when they carry a version.
func cacheArtwork(w http.ResponseWriter, r *http.Request, response *http.Response) {
	kind, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if r.Method != http.MethodGet || response.StatusCode != http.StatusOK || !strings.HasPrefix(kind, "image/") {
		return
	}
	age := "max-age=3600"
	if query := r.URL.Query(); query.Has("h") || query.Has("lastWrite") {
		age = "max-age=31536000, immutable"
	}
	// Private: only the signed in browser may keep them.
	w.Header().Del("Cache-Control")
	response.Header.Set("Cache-Control", "private, "+age)
}

// sanitize removes from an answer what must not reach the browser.
func (a *API) sanitize(response *http.Response) error {
	for _, name := range []string{
		"Set-Cookie", "Location", "Www-Authenticate", "Content-Security-Policy",
		"X-Content-Type-Options", "Referrer-Policy", "Cache-Control",
		"Access-Control-Allow-Origin", "Access-Control-Allow-Credentials",
	} {
		response.Header.Del(name)
	}
	status := response.StatusCode
	if status >= 300 && status < 400 && status != http.StatusNotModified {
		return errors.New("the instance answered with a redirect: check its URL")
	}
	kind, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if strings.HasPrefix(kind, "image/") && kind != "image/svg+xml" {
		return nil
	}
	if response.Header.Get("Content-Encoding") != "" {
		return errors.New("the instance compressed an answer we did not ask to be compressed")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBody+1))
	_ = response.Body.Close()
	if err != nil {
		return err
	}
	if len(data) > maxBody {
		return errors.New("the answer is too large")
	}
	switch {
	case len(data) == 0:
	case strings.HasSuffix(kind, "json"):
		data = a.masker.json(data)
	default:
		data = []byte(a.masker.text(string(data)))
	}
	response.Body = io.NopCloser(bytes.NewReader(data))
	response.ContentLength = int64(len(data))
	response.Header.Set("Content-Length", strconv.Itoa(len(data)))
	response.Header.Del("Etag")
	return nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}
