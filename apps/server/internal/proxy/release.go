// The identifier of a release is often a link of its indexer, with its API key
// in it. The browser only gets a substitute, which the server turns back into
// the identifier when the release is grabbed.
package proxy

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const (
	substitutePrefix = "unifiarr-release-"
	// The applications forget what they found after 30 minutes.
	releaseLifetime = time.Hour
	maxGrabBody     = 1 << 20
)

// Sonarr and Radarr call them releases, Prowlarr a search.
var releasePath = regexp.MustCompile(`(?i)^api/v\d+/(release|search(/bulk)?)/?$`)

type original struct {
	instance string
	guid     string
	expires  time.Time
}

// releases remembers what the substitutes stand for.
type releases struct {
	mu    sync.Mutex
	known map[string]original
	now   func() time.Time
}

func newReleases() *releases {
	return &releases{known: map[string]original{}, now: time.Now}
}

func (s *releases) keep(instance, guid string) string {
	sum := sha256.Sum256([]byte(instance + "\x00" + guid))
	substitute := substitutePrefix + hex.EncodeToString(sum[:])
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	for name, entry := range s.known {
		if now.After(entry.expires) {
			delete(s.known, name)
		}
	}
	s.known[substitute] = original{instance: instance, guid: guid, expires: now.Add(releaseLifetime)}
	return substitute
}

func (s *releases) find(substitute string) (original, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entry, found := s.known[substitute]
	return entry, found && !s.now().After(entry.expires)
}

// decode reads a JSON document without losing the precision of its numbers.
func decode(data []byte, document any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	return decoder.Decode(document)
}

// hide substitutes, in the releases an instance found, the identifiers that
// masking would otherwise damage.
func (a *API) hide(instance config.Instance, response *http.Response) error {
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBody+1))
	_ = response.Body.Close()
	if err != nil {
		return err
	}
	var found []map[string]any
	if decode(data, &found) == nil {
		for _, item := range found {
			// Sonarr v5 nests what comes from the indexer.
			if nested, ok := item["release"].(map[string]any); ok {
				item = nested
			}
			if guid, ok := item["guid"].(string); ok && a.masker.text(guid) != guid {
				item["guid"] = a.releases.keep(instance.ID, guid)
			}
			if instance.Type != config.Prowlarr {
				continue
			}
			for _, name := range []string{"downloadUrl", "magnetUrl"} {
				if link, ok := item[name].(string); ok && link != "" {
					item[name] = "/api/instances/" + url.PathEscape(instance.ID) + "/download/" +
						a.releases.keep(instance.ID, link)
				}
			}
		}
		// Decoded JSON can always be encoded.
		data, _ = json.Marshal(found)
	}
	response.Body = io.NopCloser(bytes.NewReader(data))
	return nil
}

// restore puts the identifiers back in the request that grabs releases: one, or
// a list of them.
func (a *API) restore(r *http.Request) error {
	data, err := io.ReadAll(io.LimitReader(r.Body, maxGrabBody))
	if err != nil {
		return err
	}
	var grab any
	if decode(data, &grab) == nil {
		found := []any{grab}
		if list, ok := grab.([]any); ok {
			found = list
		}
		changed := false
		for _, entry := range found {
			release, _ := entry.(map[string]any)
			guid, ok := release["guid"].(string)
			if !ok || !strings.HasPrefix(guid, substitutePrefix) {
				continue
			}
			// An unknown substitute is left: the instance asks to search again.
			if value, known := a.releases.find(guid); known {
				release["guid"] = value.guid
				changed = true
			}
		}
		if changed {
			data, _ = json.Marshal(grab)
		}
	}
	r.Body = io.NopCloser(bytes.NewReader(data))
	r.ContentLength = int64(len(data))
	return nil
}
