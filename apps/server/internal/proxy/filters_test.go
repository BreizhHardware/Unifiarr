package proxy

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func TestLibraryFilters(t *testing.T) {
	db, err := store.OpenMemory(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, demo.New())
	api.UseStore(db)
	send := func(method, path, body string, status int, want string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/"+path, strings.NewReader(body)))
		if recorder.Code != status || !strings.Contains(recorder.Body.String(), want) {
			t.Errorf("%s %s = %d %s", method, path, recorder.Code, recorder.Body)
		}
	}
	const filter = `{"label":" Old ","conditions":[{"field":"year","operator":"lessThan","value":"2000"}]}`
	send("GET", "filters", "", http.StatusOK, "[]")
	send("POST", "filters", `{"label":"x","conditions":[]}`, 400, "invalid_request")
	send("POST", "filters", filter, 201, `"label":"Old"`)
	send("PUT", "filters/1", strings.Replace(filter, "Old", "Older", 1), 200, "Older")
	send("PUT", "filters/9", filter, 404, "not_found")
	send("GET", "filters", "", 200, `"value":"2000"`)
	send("GET", "unified/library", "", 200, `"profile":`)
	send("DELETE", "filters/1", "", 204, "")
	send("GET", "filters", "", 200, "[]")

	_ = db.Close()
	send("GET", "filters", "", 500, "internal")
	send("POST", "filters", filter, 500, "internal")
	send("PUT", "filters/1", filter, 500, "internal")
	send("DELETE", "filters/1", "", 500, "internal")
}
