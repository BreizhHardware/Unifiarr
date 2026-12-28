package proxy

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

func TestFeedsAreJoined(t *testing.T) {
	event := func(uid, summary string) string {
		return "BEGIN:VEVENT\r\nUID:" + uid + "\r\nDTSTART:20260101T000000Z\r\nSUMMARY:" + summary + "\r\nEND:VEVENT\r\n"
	}
	// The instances are asked at the same time.
	var mu sync.Mutex
	var asked []string
	status := http.StatusOK
	instanceOf := func(current, calendar string) string {
		return serve(t, func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api" {
				w.Header().Set("Content-Type", "application/json")
				_, _ = io.WriteString(w, `{"current":"`+current+`"}`)
				return
			}
			mu.Lock()
			asked = append(asked, r.URL.Path+"?"+r.URL.RawQuery)
			mu.Unlock()
			if calendar == "" {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			w.WriteHeader(status)
			_, _ = io.WriteString(w, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"+calendar+"END:VCALENDAR\r\n")
		}).URL
	}
	api := newAPI(
		instance(t, "hd", config.Radarr, instanceOf("v3", event("Radarr_movie_1", "Film with a long \r\n name "+key))),
	)
	calendar, err := api.Feed(context.Background(), url.Values{"unmonitored": {"true"}, "token": {"t"}})
	if err != nil {
		t.Fatal(err)
	}
	text := string(calendar)
	if !strings.Contains(text, "UID:hd-Radarr_movie_1\r\n") || !strings.Contains(text, "SUMMARY:Film with a long name ********") {
		t.Fatalf("calendar: %s", text)
	}
	if len(asked) != 1 || asked[0] != "/feed/v3/calendar/Radarr.ics?unmonitored=true" {
		t.Fatalf("asked: %v", asked)
	}

	// The same event on two instances is listed once; an empty feed adds nothing.
	api = newAPI(
		instance(t, "a", config.Radarr, instanceOf("v3", event("1", "Same"))),
		instance(t, "b", config.Radarr, instanceOf("v3", event("1", "Same")+event("2", "Other"))),
		instance(t, "c", config.Sonarr, instanceOf("v5", "")),
		instance(t, "p", config.Prowlarr, "http://unused.invalid"),
	)
	calendar, err = api.Feed(context.Background(), nil)
	if err != nil || strings.Count(string(calendar), "BEGIN:VEVENT") != 2 {
		t.Fatalf("calendar: %s, %v", calendar, err)
	}

	status = http.StatusInternalServerError
	if _, err := api.Feed(context.Background(), nil); err == nil {
		t.Fatal("expected a failure")
	}
}
