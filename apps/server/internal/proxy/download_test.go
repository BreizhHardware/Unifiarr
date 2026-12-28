package proxy

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestDownloadsAreRelayed(t *testing.T) {
	const indexerKey = "not-a-real-indexer-key"
	indexer := serve(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Api-Key") != "" {
			t.Error("the key of Prowlarr was sent to the indexer")
		}
		_, _ = io.WriteString(w, "nzb file")
	})
	var links []string
	upstream := serve(t, func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/download") {
			w.Header().Set("Content-Type", "application/json")
			found := []map[string]any{}
			for _, link := range links {
				found = append(found, map[string]any{"guid": "plain", "downloadUrl": link, "magnetUrl": ""})
			}
			_ = json.NewEncoder(w).Encode(found)
			return
		}
		if r.URL.Query().Has("apikey") || r.Header.Get("X-Api-Key") == "" {
			t.Error("the key belongs in the header")
		}
		switch r.URL.Query().Get("link") {
		case "torrent":
			_, _ = io.WriteString(w, "torrent file")
		case "usenet":
			http.Redirect(w, r, indexer.URL+"/get?apikey="+indexerKey, http.StatusMovedPermanently)
		case "magnet":
			http.Redirect(w, r, "magnet:?xt=urn:btih:abc", http.StatusMovedPermanently)
		case "lost":
			http.Redirect(w, r, "http://127.0.0.1:1/file", http.StatusMovedPermanently)
		default:
			w.WriteHeader(http.StatusGone)
		}
	})
	link := func(value string) string {
		return "http://elsewhere.invalid/2/download?apikey=not-a-real-key-of-prowlarr&link=" + value
	}
	links = []string{
		link("torrent"), link("usenet"), link("magnet"), link("lost"), link("gone"),
		"magnet:?xt=urn:btih:def", "http://elsewhere.invalid/api/v1/config/host", "http://[",
	}
	api := newAPI(instance(t, "p", config.Prowlarr, upstream.URL))

	_, body := call(api, "GET", "/api/instances/p/api/v1/search?query=a", "")
	if strings.Contains(body, "not-a-real-key") || strings.Contains(body, "elsewhere") {
		t.Fatalf("answer: %s", body)
	}
	var found []struct{ DownloadURL string }
	if err := json.Unmarshal([]byte(body), &found); err != nil {
		t.Fatal(err)
	}
	wanted := []struct {
		status  int
		content string
	}{
		{200, "torrent file"}, {200, "nzb file"}, {302, "magnet:?xt=urn:btih:abc"}, {502, ""}, {502, ""},
		{302, "magnet:?xt=urn:btih:def"}, {502, ""}, {502, ""},
	}
	for index, want := range wanted {
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest("GET", found[index].DownloadURL, nil))
		got := recorder.Body.String()
		if want.status == http.StatusFound {
			got = recorder.Header().Get("Location")
		}
		if recorder.Code != want.status || !strings.Contains(got, want.content) ||
			strings.Contains(got, indexerKey) {
			t.Errorf("%d: %d %s", index, recorder.Code, got)
		}
	}
	for _, path := range []string{"/api/instances/p/download/unknown", "/api/instances/x/download/unknown"} {
		if response, _ := call(api, "GET", path, ""); response.StatusCode != http.StatusNotFound {
			t.Errorf("%s: %d", path, response.StatusCode)
		}
	}
}
