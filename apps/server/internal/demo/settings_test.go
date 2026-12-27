package demo

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestSettings(t *testing.T) {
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
	const prowlarr = "http://prowlarr.demo.invalid/api/v1/"

	do("GET", sonarr+"downloadclient", "", 200, "Demo client")
	do("GET", sonarr+"downloadclient/schema", "", 200, "Demo preset")
	do("POST", sonarr+"downloadclient/test", "{}", 200, "{}")
	do("POST", sonarr+"downloadclient/testall", "", 200, "isValid")
	do("GET", sonarr+"downloadclient/1", "", 200, "Demo client")
	do("PUT", sonarr+"downloadclient/bulk", `{"ids":[1],"priority":3,"unheld":1}`, 202, `"priority":3`)
	do("PUT", sonarr+"downloadclient/bulk", `{"ids":[]}`, 202, `"priority":3`)
	do("PUT", sonarr+"downloadclient/bulk", "nope", 400, "")
	do("DELETE", sonarr+"downloadclient/bulk", `{"ids":[1]}`, 200, "{}")
	do("GET", sonarr+"downloadclient", "", 200, "[]")
	do("GET", sonarr+"tag/detail", "", 200, "indexerIds")
	do("GET", "http://radarr.demo.invalid/api/v3/importlist", "", 200, "movieOnly")
	do("GET", prowlarr+"applications", "", 200, "fullSync")
	do("GET", prowlarr+"indexerproxy/schema", "", 200, "FlareSolverr")
}
