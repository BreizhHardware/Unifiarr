// The iCal feeds of the instances, joined into one. The applications decide
// what an event is: only the identifiers are made unique.
package proxy

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// The options of the feeds that are passed on to the instances.
var feedOptions = []string{"pastDays", "futureDays", "unmonitored", "premieresOnly", "asAllDay"}

func (a *API) instanceFeed(ctx context.Context, instance config.Instance, parameters url.Values) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	var info struct {
		Current string `json:"current"`
	}
	if err := a.get(ctx, instance, &info, "api"); err != nil {
		return nil, err
	}
	name := "Radarr.ics"
	if instance.Type == config.Sonarr {
		name = "Sonarr.ics"
	}
	address := instance.URL.JoinPath("feed", apiVersion(instance.Type, info.Current), "calendar", name)
	address.RawQuery = parameters.Encode()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address.String(), nil)
	if err != nil {
		return nil, errUnexpected
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	response, err := a.client.Do(request)
	if err != nil {
		return nil, errUnreachable
	}
	defer func() { _ = response.Body.Close() }()
	// Sonarr v5 answers nothing at all when there is no event.
	if response.StatusCode == http.StatusNoContent {
		return nil, nil
	}
	if response.StatusCode != http.StatusOK {
		return nil, errUnexpected
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBody))
	if err != nil {
		return nil, errUnexpected
	}
	return events(a.masker.text(string(data)), instance.ID), nil
}

// events cuts the events out of a calendar, each with an identifier of its own.
func events(calendar, instance string) []string {
	// A long line goes on after a line break and a space.
	calendar = strings.NewReplacer("\r\n ", "", "\n ", "").Replace(calendar)
	var result []string
	var event []string
	for line := range strings.Lines(calendar) {
		line = strings.TrimRight(line, "\r\n")
		if line == "BEGIN:VEVENT" {
			event = []string{line}
			continue
		}
		if event == nil {
			continue
		}
		if value, found := strings.CutPrefix(line, "UID:"); found {
			line = "UID:" + instance + "-" + value
		}
		event = append(event, line)
		if line == "END:VEVENT" {
			result = append(result, strings.Join(event, "\r\n")+"\r\n")
			event = nil
		}
	}
	return result
}

// sameEvent tells apart what two instances of an application both announce.
func sameEvent(event string) string {
	var key []string
	for line := range strings.Lines(event) {
		if strings.HasPrefix(line, "SUMMARY") || strings.HasPrefix(line, "DTSTART") {
			key = append(key, line)
		}
	}
	return strings.Join(key, "")
}

// Feed returns one calendar holding the events of every instance. It fails when
// an instance does: a calendar application then keeps what it already has,
// instead of dropping events.
func (a *API) Feed(ctx context.Context, query url.Values) ([]byte, error) {
	parameters := url.Values{}
	for _, name := range feedOptions {
		if value := query.Get(name); value != "" {
			parameters.Set(name, value)
		}
	}
	found := make([][]string, len(a.instances))
	failures := make([]error, len(a.instances))
	var requests sync.WaitGroup
	for index, instance := range a.instances {
		if instance.Type != config.Prowlarr {
			requests.Go(func() { found[index], failures[index] = a.instanceFeed(ctx, instance, parameters) })
		}
	}
	requests.Wait()
	if err := errors.Join(failures...); err != nil {
		return nil, err
	}

	var calendar strings.Builder
	calendar.WriteString("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Unifiarr//Calendar//EN\r\nNAME:Unifiarr\r\nX-WR-CALNAME:Unifiarr\r\n")
	listed := map[string]bool{}
	for _, list := range found {
		for _, event := range list {
			if key := sameEvent(event); key == "" || !listed[key] {
				listed[key] = true
				calendar.WriteString(event)
			}
		}
	}
	calendar.WriteString("END:VCALENDAR\r\n")
	return []byte(calendar.String()), nil
}
