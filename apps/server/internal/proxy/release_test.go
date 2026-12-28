package proxy

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestReleaseIdentifiersAreSubstituted(t *testing.T) {
	const secret = "http://indexer/details?id=1&apikey=not-a-real-indexer-key"
	for _, answer := range []string{
		`[{"guid":"` + secret + `","indexerId":2},{"guid":"plain","indexerId":2}]`,
		`[{"release":{"guid":"` + secret + `","indexerId":2}},{"release":{"guid":"plain"}}]`,
	} {
		var grabbed string
		upstream := serve(t, func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost {
				data, _ := io.ReadAll(r.Body)
				grabbed = string(data)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, answer)
		})
		api := newAPI(instance(t, "a", config.Sonarr, upstream.URL))

		_, body := call(api, "GET", "/api/instances/a/api/v3/release?episodeId=1", "")
		if strings.Contains(body, "not-a-real-indexer-key") || !strings.Contains(body, `"plain"`) {
			t.Fatalf("answer: %s", body)
		}
		start := strings.Index(body, substitutePrefix)
		substitute := body[start : start+strings.Index(body[start:], `"`)]

		call(api, "POST", "/api/instances/a/api/v3/release", `{"guid":"`+substitute+`","indexerId":2}`)
		if !strings.Contains(grabbed, `apikey=not-a-real-indexer-key"`) || !strings.Contains(grabbed, `"indexerId":2`) {
			t.Fatalf("grabbed: %s", grabbed)
		}
		// Prowlarr grabs several at once.
		call(api, "POST", "/api/instances/a/api/v1/search/bulk", `[{"guid":"`+substitute+`"},{"guid":"plain"}]`)
		if !strings.Contains(grabbed, "not-a-real-indexer-key") || !strings.Contains(grabbed, `"plain"`) {
			t.Fatalf("grabbed: %s", grabbed)
		}
		// Forgotten substitutes and what is not JSON are passed on as they are.
		api.releases.now = func() time.Time { return time.Now().Add(2 * releaseLifetime) }
		for _, sent := range []string{`{"guid":"` + substitute + `"}`, "not json"} {
			call(api, "POST", "/api/instances/a/api/v3/release", sent)
			if grabbed != sent {
				t.Fatalf("grabbed: %s", grabbed)
			}
		}
		// Expired entries are dropped when others are kept.
		api.releases.keep("a", "other")
		if len(api.releases.known) != 1 {
			t.Fatalf("known: %d", len(api.releases.known))
		}
	}
}
