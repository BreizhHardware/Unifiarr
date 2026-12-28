package demo

import (
	"io"
	"net/http"
	"strings"
)

// system answers what the system screens read. It tells whether the route was
// one of theirs. Writes change nothing: the demonstration has nothing to run.
func (app *server) system(w http.ResponseWriter, r *http.Request, route string) bool {
	switch {
	case route == "system/task":
		answer(w, http.StatusOK, []item{{
			"id": 1, "name": "Refresh monitored downloads", "taskName": "RefreshMonitoredDownloads",
			"interval": 1, "lastExecution": "2030-01-01T10:00:00Z", "nextExecution": "2030-01-01T10:01:00Z",
		}})
	case route == "system/restart", route == "system/shutdown":
		answer(w, http.StatusOK, item{})
	case route == "system/backup":
		answer(w, http.StatusOK, []item{{
			"id": 1, "name": "demo_backup.zip", "type": "scheduled", "size": 1_500_000,
			"time": "2030-01-01T00:00:00Z",
		}})
	case strings.HasPrefix(route, "system/backup/"):
		answer(w, http.StatusOK, item{})
	case route == "update":
		answer(w, http.StatusOK, []item{
			{
				"version": app.version + ".1", "releaseDate": "2030-02-01T00:00:00Z", "installed": false,
				"installable": true, "latest": true,
				"changes": item{"new": []string{"A fictional feature"}, "fixed": []string{"A fictional bug"}},
			},
			{"version": app.version, "releaseDate": "2030-01-01T00:00:00Z", "installed": true},
		})
	case route == "log":
		level := r.URL.Query().Get("level")
		records := []item{}
		for index, entry := range []string{"info", "warn", "error"} {
			if level == "" || level == entry {
				records = append(records, item{
					"id": index + 1, "time": "2030-01-01T10:00:00Z", "level": entry, "logger": "Demo",
					"message": "A fictional " + entry + " event.",
				})
			}
		}
		answer(w, http.StatusOK, item{"totalRecords": len(records), "records": records})
	case route == "log/file", route == "log/file/update":
		answer(w, http.StatusOK, []item{{"id": 1, "filename": "demo.txt", "lastWriteTime": "2030-01-01T10:00:00Z"}})
	case strings.HasPrefix(route, "log/file/"):
		w.Header().Set("Content-Type", "text/plain")
		_, _ = io.WriteString(w, "A fictional log line.\n")
	case route == "diskspace" && app.kind != "prowlarr":
		answer(w, http.StatusOK, []item{{"path": "/demo", "freeSpace": 512 << 30, "totalSpace": 1 << 40}})
	default:
		return false
	}
	return true
}
