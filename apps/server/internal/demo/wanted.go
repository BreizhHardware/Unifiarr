package demo

import (
	"net/url"
	"strconv"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// wanted lists the items without a file, or those with one below the wanted
// quality: in the demonstration, any that has a file.
func (app *server) wanted(missing bool, query url.Values) item {
	name := "movie"
	if app.kind == config.Sonarr {
		name = "episode"
	}
	records := []item{}
	for _, value := range app.collections[name] {
		hasFile, _ := value["hasFile"].(bool)
		monitored, _ := value["monitored"].(bool)
		if hasFile == missing || strconv.FormatBool(monitored) != query.Get("monitored") {
			continue
		}
		record := item{}
		for key, field := range value {
			record[key] = field
		}
		for _, series := range app.collections["series"] {
			if series["id"] == value["seriesId"] {
				record["series"] = item{"title": series["title"]}
			}
		}
		records = append(records, record)
	}
	return paged(records, query)
}

// paged cuts the records into the page the request asks for.
func paged(records []item, query url.Values) item {
	page, _ := strconv.Atoi(query.Get("page"))
	size, _ := strconv.Atoi(query.Get("pageSize"))
	total := len(records)
	start := min(total, max(0, page-1)*max(0, size))
	return item{
		"page": page, "pageSize": size, "totalRecords": total,
		"records": records[start:min(total, start+max(0, size))],
	}
}
