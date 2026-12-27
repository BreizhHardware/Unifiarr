package demo

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestProfiles(t *testing.T) {
	client := &http.Client{Transport: New()}
	for address, want := range map[string]string{
		"sonarr.demo.invalid/api/v3/qualityprofile":            "formatItems",
		"sonarr.demo.invalid/api/v3/qualityprofile/schema":     "cutoffFormatScore",
		"sonarr.demo.invalid/api/v3/customformat/schema":       "Release Title",
		"sonarr.demo.invalid/api/v3/autotagging/schema":        "Release Title",
		"sonarr.demo.invalid/api/v3/importlistexclusion/paged": "Excluded show",
		"radarr.demo.invalid/api/v3/exclusions/paged":          "Excluded movie",
		"sonarr.demo.invalid/api/v3/delayprofile/reorder/2":    `"order":2`,
		"sonarr.demo.invalid/api/v3/qualitydefinition/update":  "SDTV",
		"prowlarr.demo.invalid/api/v1/appprofile":              "minimumSeeders",
		"radarr.demo.invalid/api/v3/metadata":                  "Demo metadata",
	} {
		response, err := client.Get("http://" + address)
		if err != nil {
			t.Fatal(err)
		}
		data, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK || !strings.Contains(string(data), want) {
			t.Errorf("%s = %d %s", address, response.StatusCode, data)
		}
	}
}

func TestProfileBulk(t *testing.T) {
	client := &http.Client{Transport: New()}
	do := func(method, route, body string, status int, want string) {
		t.Helper()
		request, err := http.NewRequest(method, "http://sonarr.demo.invalid/api/v3/"+route, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		response, err := client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = response.Body.Close() }()
		data, _ := io.ReadAll(response.Body)
		if response.StatusCode != status || !strings.Contains(string(data), want) {
			t.Errorf("%s %s = %d %s", method, route, response.StatusCode, data)
		}
	}
	do("PUT", "customformat/bulk", `{"ids":[1],"includeCustomFormatWhenRenaming":true}`, 200, "")
	do("GET", "customformat", "", 200, `"includeCustomFormatWhenRenaming":true`)
	do("DELETE", "customformat/bulk", `{"ids":[1]}`, 200, "")
	do("GET", "customformat", "", 200, "null")
	do("DELETE", "importlistexclusion/bulk", "nope", 400, "")
}
