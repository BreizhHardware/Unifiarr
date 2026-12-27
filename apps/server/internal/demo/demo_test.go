package demo

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestUpstream(t *testing.T) {
	client := &http.Client{Transport: New()}
	do := func(method, address, body string, status int, contains string) {
		t.Helper()
		request, err := http.NewRequest(method, address, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		response, err := client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = response.Body.Close() }()
		data, _ := io.ReadAll(response.Body)
		if response.StatusCode != status || !strings.Contains(string(data), contains) {
			t.Errorf("%s %s = %d %s", method, address, response.StatusCode, data)
		}
	}
	const sonarr = "http://sonarr.demo.invalid/api/v3/"

	for _, instance := range Instances() {
		// Bazarr has no such address.
		if instance.Type == config.Bazarr {
			continue
		}
		do("GET", instance.URL.String()+"/api", "", 200, `"current"`)
	}
	do("GET", sonarr+"system/status", "", 200, "4.0.0-demo")
	do("GET", sonarr+"health", "", 200, "[]")
	do("GET", "http://prowlarr.demo.invalid/api/v1/health", "", 200, "DemoCheck")
	do("GET", sonarr+"series", "", 200, "Orbit of Sparrows")
	do("GET", sonarr+"series/2", "", 200, "Orbit of Sparrows")
	do("GET", "http://sonarr.demo.invalid/MediaCover/1/poster.svg", "", 200, "<svg")

	do("POST", sonarr+"tag", `{"label":"new"}`, 201, `"id":2`)
	do("PUT", sonarr+"tag/2", `{"label":"renamed"}`, 202, "renamed")
	do("GET", sonarr+"tag", "", 200, "renamed")
	do("DELETE", sonarr+"tag/2", "", 200, "")
	do("GET", sonarr+"tag/2", "", 404, "")

	do("POST", sonarr+"tag", "nope", 400, "")
	do("POST", sonarr+"tag", "null", 400, "")
	do("PATCH", sonarr+"tag", "", 405, "")
	do("GET", sonarr+"tag/x", "", 404, "")
	do("GET", sonarr+"movie", "", 404, "")
	do("GET", "http://sonarr.demo.invalid/api/v9/series", "", 404, "")
	do("GET", "http://elsewhere.example/api", "", 404, "")

	const radarr = "http://radarr.demo.invalid/api/v3/"
	do("GET", sonarr+"manualimport?folder=/x", "", 200, `"seasonNumber":2`)
	do("GET", radarr+"manualimport?folder=/x", "", 200, `"movie"`)
	do("POST", sonarr+"manualimport", `[{"id":2}]`, 200, `"rejections":[]`)
	do("POST", sonarr+"manualimport", "nope", 400, "")
	do("GET", sonarr+"parse?title=Copper+Valley+S01", "", 200, "parsedEpisodeInfo")
	do("GET", radarr+"parse?title=junk", "", 200, `{"title":"junk"}`)

	do("GET", sonarr+"blocklist?page=1&pageSize=10&protocols=torrent", "", 200, `"totalRecords":2`)
	do("GET", sonarr+"blocklist?page=1&pageSize=10&protocols=usenet", "", 200, `"totalRecords":0`)
	do("DELETE", sonarr+"blocklist/1", "", 200, "")
	do("DELETE", sonarr+"blocklist/bulk", `{"ids":[2]}`, 200, "")
	do("GET", sonarr+"blocklist/1", "", 404, "")

	do("GET", sonarr+"queue?page=1&pageSize=10", "", 200, `"totalRecords":3`)
	do("GET", sonarr+"queue?page=1&pageSize=10&status=delay&protocol=torrent", "", 200, `"totalRecords":1`)
	do("GET", sonarr+"queue/status", "", 200, `"warnings":true`)
	do("POST", sonarr+"queue/grab/3", "", 200, "")
	do("POST", sonarr+"queue/grab/bulk", `{"ids":[3]}`, 200, "")
	do("DELETE", sonarr+"queue/1", "", 200, "")
	do("DELETE", sonarr+"queue/bulk", `{"ids":[2,3]}`, 200, "")
	do("GET", sonarr+"queue/status", "", 200, `"totalCount":0`)
	do("GET", sonarr+"queue/unknown", "", 404, "")

	do("GET", sonarr+"history?page=1&pageSize=50&eventType=1", "", 200, `"totalRecords":4`)
	do("GET", sonarr+"history/series?seriesId=2&seasonNumber=1", "", 200, "Orbit of Sparrows")
	do("GET", sonarr+"history/series?seriesId=2&seasonNumber=2", "", 200, "[]")
	do("POST", sonarr+"history/failed/2", "", 200, "")
	do("GET", sonarr+"history?page=1&pageSize=50&eventType=4", "", 200, `"totalRecords":1`)
}
