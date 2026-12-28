package feed

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
)

func call(s http.Handler, method, target string) (int, string) {
	recorder := httptest.NewRecorder()
	s.ServeHTTP(recorder, httptest.NewRequest(method, target, nil))
	return recorder.Code, recorder.Body.String()
}

func TestTokenOpensTheFeedUntilRevoked(t *testing.T) {
	db, err := store.OpenMemory(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var failure error
	service := New(db, func(context.Context, url.Values) ([]byte, error) {
		return []byte("BEGIN:VCALENDAR"), failure
	})
	expect := func(method, target string, status int, part string) string {
		t.Helper()
		code, body := call(service, method, target)
		if code != status || !strings.Contains(body, part) {
			t.Fatalf("%s %s: %d %s", method, target, code, body)
		}
		return body
	}
	create := func() string {
		body := expect("POST", "/api/calendar-feed", 200, "token")
		return strings.Split(body, `"`)[3]
	}

	expect("GET", "/api/calendar-feed", 200, `false`)
	expect("GET", "/feed/calendar.ics?token=", 401, "")
	first := create()
	expect("GET", "/api/calendar-feed", 200, `true`)
	expect("GET", "/feed/calendar.ics?token="+first, 200, "BEGIN:VCALENDAR")
	expect("GET", "/feed/calendar.ics?token=wrong", 401, "")

	second := create()
	expect("GET", "/feed/calendar.ics?token="+first, 401, "")
	failure = errors.New("unreachable")
	expect("GET", "/feed/calendar.ics?token="+second, 502, "")

	expect("DELETE", "/api/calendar-feed", 200, `false`)
	expect("GET", "/feed/calendar.ics?token="+second, 401, "")

	_ = db.Close()
	for _, request := range [][2]string{
		{"GET", "/api/calendar-feed"}, {"POST", "/api/calendar-feed"},
		{"DELETE", "/api/calendar-feed"}, {"GET", "/feed/calendar.ics"},
	} {
		expect(request[0], request[1], 500, "internal")
	}
}
