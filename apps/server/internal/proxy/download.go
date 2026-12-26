// The download links of a search hold the key of Prowlarr, and sometimes of the
// indexer. The browser gets an address of this server instead, which fetches the
// file. A torrent of a private tracker still holds the passkey of its user.
package proxy

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const maxFile = 64 << 20

var downloadPath = regexp.MustCompile(`/(\d+/download)$`)

func (a *API) download(w http.ResponseWriter, r *http.Request) {
	instance, found := a.find(r.PathValue("id"))
	link, known := a.releases.find(r.PathValue("token"))
	if !found || !known || link.instance != instance.ID {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if strings.HasPrefix(link.guid, "magnet:") {
		http.Redirect(w, r, link.guid, http.StatusFound)
		return
	}
	response, err := a.fetch(r, instance, link.guid)
	if err != nil {
		// The address of the failed request holds a key: only its cause is kept.
		var failure *url.Error
		if errors.As(err, &failure) {
			err = failure.Err
		}
		slog.Warn("download failed", "instance", instance.ID, "error", a.masker.text(err.Error()))
		writeError(w, http.StatusBadGateway, "upstream_failed")
		return
	}
	defer func() { _ = response.Body.Close() }()
	if location := response.Header.Get("Location"); strings.HasPrefix(location, "magnet:") {
		http.Redirect(w, r, location, http.StatusFound)
		return
	}
	if response.StatusCode != http.StatusOK {
		writeError(w, http.StatusBadGateway, "upstream_failed")
		return
	}
	// Whatever was sent is saved as a file, never shown in our origin.
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	_, _ = io.Copy(w, io.LimitReader(response.Body, maxFile))
}

// fetch asks Prowlarr for a file, and follows it to the indexer when it
// redirects there, so that the address of the indexer stays on the server.
func (a *API) fetch(r *http.Request, instance config.Instance, link string) (*http.Response, error) {
	parsed, err := url.Parse(link)
	if err != nil {
		return nil, err
	}
	// Only the path is kept: the key is only sent to the configured address.
	path := downloadPath.FindStringSubmatch(parsed.Path)
	if path == nil {
		return nil, errors.New("not a download link")
	}
	address := *instance.URL
	address.Path += "/" + path[1]
	query := parsed.Query()
	query.Del("apikey")
	address.RawQuery = query.Encode()
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, address.String(), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	response, err := a.client.Do(request)
	if err != nil {
		return nil, err
	}
	target, err := response.Location()
	if err != nil || (target.Scheme != "http" && target.Scheme != "https") {
		return response, nil
	}
	_ = response.Body.Close()
	// Without any header of the first request.
	request, err = http.NewRequestWithContext(r.Context(), http.MethodGet, target.String(), nil)
	if err != nil {
		return nil, err
	}
	return a.client.Do(request)
}
