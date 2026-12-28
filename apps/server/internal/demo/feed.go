package demo

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

// feed writes what the calendar of the next weeks holds as an iCal feed.
func (app *server) feed(w http.ResponseWriter) {
	now := time.Now().UTC()
	span := url.Values{
		"start": {now.AddDate(0, 0, -7).Format(time.RFC3339)},
		"end":   {now.AddDate(0, 0, 28).Format(time.RFC3339)},
	}
	w.Header().Set("Content-Type", "text/calendar")
	_, _ = io.WriteString(w, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")
	for _, value := range app.calendar(span) {
		date, _ := value["airDateUtc"].(string)
		if date == "" {
			date, _ = value["digitalRelease"].(string)
		}
		start, _ := time.Parse(time.RFC3339, date)
		title := value["title"]
		if series, ok := value["series"].(item); ok {
			title = fmt.Sprintf("%s - %s", series["title"], title)
		}
		_, _ = fmt.Fprintf(w, "BEGIN:VEVENT\r\nUID:demo_%d\r\nDTSTART:%s\r\nSUMMARY:%s\r\nEND:VEVENT\r\n",
			value["id"], start.Format("20060102T150405Z"), title)
	}
	_, _ = io.WriteString(w, "END:VCALENDAR\r\n")
}
