package demo

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestSystem(t *testing.T) {
	client := &http.Client{Transport: New()}
	for route, want := range map[string]string{
		"system/task": "taskName", "system/backup": "demo_backup", "system/backup/1": "{}",
		"update": "fictional feature", "log": "warn event", "log?level=error": `"totalRecords":1`,
		"log/file": "demo.txt", "log/file/update": "demo.txt", "log/file/demo.txt": "log line",
		"diskspace": "freeSpace",
	} {
		response, err := client.Get("http://sonarr.demo.invalid/api/v3/" + route)
		if err != nil {
			t.Fatal(err)
		}
		data, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK || !strings.Contains(string(data), want) {
			t.Errorf("%s = %d %s", route, response.StatusCode, data)
		}
	}
}
