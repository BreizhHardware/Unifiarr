package demo

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestOptions(t *testing.T) {
	client := &http.Client{Transport: New()}
	do := func(method, route, body string, status int, contains string) {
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
		if response.StatusCode != status || !strings.Contains(string(data), contains) {
			t.Errorf("%s %s = %d %s", method, route, response.StatusCode, data)
		}
	}
	do("GET", "config/host", "", 200, "instanceName")
	do("PUT", "config/host/1", `{"instanceName":"Other"}`, 202, "Other")
	do("GET", "config/host", "", 200, "Other")
	do("PUT", "config/host/1", "nope", 400, "")
	do("GET", "config/naming/examples", "", 200, "Copper Valley")
	do("GET", "config/unknown", "", 404, "")
}
