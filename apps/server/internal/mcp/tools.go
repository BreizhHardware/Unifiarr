package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type lookup struct {
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr, from list_instances"`
	Term     string `json:"term" jsonschema:"title to search for, or tvdb:ID for a series, tmdb:ID for a movie"`
}

type releases struct {
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ID       int    `json:"id" jsonschema:"movie id on a Radarr, series id on a Sonarr, from search_library"`
	Season   *int   `json:"season,omitempty" jsonschema:"season number, required on a Sonarr"`
}

// target is what releases are searched for, as the applications name it.
func (r releases) target(kind string) (map[string]any, error) {
	if kind == "radarr" {
		return map[string]any{"movieId": r.ID}, nil
	}
	if r.Season == nil {
		return nil, errors.New("give the season")
	}
	return map[string]any{"seriesId": r.ID, "seasonNumber": *r.Season}, nil
}

type addition struct {
	Instance         string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ExternalID       int    `json:"externalId" jsonschema:"tvdbId for a series, tmdbId for a movie, from lookup"`
	QualityProfileID int    `json:"qualityProfileId" jsonschema:"from instance_options"`
	RootFolder       string `json:"rootFolder" jsonschema:"path from instance_options"`
	Unmonitored      bool   `json:"unmonitored,omitempty" jsonschema:"add without monitoring"`
	Search           bool   `json:"search,omitempty" jsonschema:"search for downloads at once"`
}

type update struct {
	Instance         string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ID               int    `json:"id" jsonschema:"movie or series id"`
	Monitored        *bool  `json:"monitored,omitempty"`
	QualityProfileID int    `json:"qualityProfileId,omitempty" jsonschema:"from instance_options"`
}

type season struct {
	Instance  string `json:"instance" jsonschema:"identifier of a Sonarr"`
	SeriesID  int    `json:"seriesId"`
	Season    int    `json:"season"`
	Monitored bool   `json:"monitored"`
}

type downloads struct {
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ID       int    `json:"id" jsonschema:"movie or series id"`
	Season   *int   `json:"season,omitempty" jsonschema:"only this season of a series"`
}

type grab struct {
	releases
	GUID      string `json:"guid" jsonschema:"from find_releases"`
	IndexerID int    `json:"indexerId" jsonschema:"from find_releases"`
}

// Deleting asks for confirm, so that it is never the default of a call.
type confirmed struct {
	Confirm bool `json:"confirm" jsonschema:"true once the user agreed to this deletion"`
}

var errUnconfirmed = errors.New("ask the user, then call again with confirm set to true")

type removal struct {
	confirmed
	Instance     string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ID           int    `json:"id" jsonschema:"movie or series id"`
	DeleteFiles  bool   `json:"deleteFiles,omitempty" jsonschema:"also delete the files: irreversible without a recycle bin"`
	AddExclusion bool   `json:"addExclusion,omitempty" jsonschema:"keep import lists from adding it back"`
}

type fileRemoval struct {
	confirmed
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	FileID   int    `json:"fileId" jsonschema:"id from list_files"`
}

type queueRemoval struct {
	confirmed
	Instance         string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	QueueID          int    `json:"queueId" jsonschema:"id from queue"`
	RemoveFromClient bool   `json:"removeFromClient,omitempty" jsonschema:"also delete the download and its data"`
	Blocklist        bool   `json:"blocklist,omitempty" jsonschema:"do not grab this release again"`
}

type cleanupRemoval struct {
	confirmed
	Items []struct {
		Instance string `json:"instanceId"`
		ID       int    `json:"id"`
		Season   *int   `json:"season,omitempty"`
	} `json:"items" jsonschema:"candidates from cleanup_preview"`
}

type title struct {
	Instance string `json:"instance" jsonschema:"identifier of a Sonarr or Radarr"`
	ID       int    `json:"id" jsonschema:"movie or series id"`
}

// discovery registers what is needed to choose what to change.
func (s *Service) discovery(server *mcp.Server) {
	add(server, "instance_options", "The root folders, quality profiles and tags of one Sonarr or Radarr",
		func(ctx context.Context, input chosen) ([]byte, error) {
			base, _, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			result := map[string]json.RawMessage{}
			for name, path := range map[string]string{"rootFolders": "rootfolder", "qualityProfiles": "qualityprofile", "tags": "tag"} {
				if result[name], err = s.read(ctx, base+path, nil); err != nil {
					return nil, err
				}
			}
			return json.Marshal(result)
		})
	add(server, "lookup", "Searches titles to add", func(ctx context.Context, input lookup) ([]byte, error) {
		base, found, err := s.base(ctx, input.Instance)
		if err != nil {
			return nil, err
		}
		return s.read(ctx, base+route(found.Type)+"/lookup", url.Values{"term": {input.Term}})
	})
	add(server, "find_releases", "Asks the indexers for the releases of a movie or a season",
		func(ctx context.Context, input releases) ([]byte, error) {
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			target, err := input.target(found.Type)
			if err != nil {
				return nil, err
			}
			query := url.Values{}
			for name, value := range target {
				query.Set(name, strconv.Itoa(value.(int)))
			}
			return s.read(ctx, base+"release", query)
		})
	add(server, "list_files", "The files of a movie or a series", func(ctx context.Context, input title) ([]byte, error) {
		base, found, err := s.base(ctx, input.Instance)
		if err != nil {
			return nil, err
		}
		if found.Type == "radarr" {
			return s.read(ctx, base+"moviefile", url.Values{"movieId": {strconv.Itoa(input.ID)}})
		}
		return s.read(ctx, base+"episodefile", url.Values{"seriesId": {strconv.Itoa(input.ID)}})
	})
}

func route(kind string) string {
	if kind == "radarr" {
		return "movie"
	}
	return "series"
}

// change registers a tool that changes something, and logs each use.
func change[In any](
	server *mcp.Server, name, description string, destructive bool, run func(context.Context, In) ([]byte, error),
) {
	mcp.AddTool(server,
		&mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{DestructiveHint: &destructive}},
		func(ctx context.Context, _ *mcp.CallToolRequest, input In) (*mcp.CallToolResult, any, error) {
			data, err := run(ctx, input)
			sent, _ := json.Marshal(input)
			slog.Info("MCP change", "tool", name, "input", string(sent), "failed", err != nil)
			return text(data, err)
		})
}

func (s *Service) changes(server *mcp.Server) {
	change(server, "add_title", "Adds a movie or a series", false, s.addTitle)
	change(server, "update_title", "Changes the monitoring or the quality profile of a movie or a series", false,
		func(ctx context.Context, input update) ([]byte, error) {
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			ids := "movieIds"
			if found.Type == "sonarr" {
				ids = "seriesIds"
			}
			body := map[string]any{ids: []int{input.ID}}
			if input.Monitored != nil {
				body["monitored"] = *input.Monitored
			}
			if input.QualityProfileID != 0 {
				body["qualityProfileId"] = input.QualityProfileID
			}
			if len(body) == 1 {
				return nil, errors.New("give what to change")
			}
			return s.send(ctx, http.MethodPut, base+route(found.Type)+"/editor", nil, body)
		})
	change(server, "monitor_season", "Monitors a season or stops monitoring it", false,
		func(ctx context.Context, input season) ([]byte, error) {
			base, _, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			path := base + "series/" + strconv.Itoa(input.SeriesID)
			data, err := s.read(ctx, path, nil)
			if err != nil {
				return nil, err
			}
			var series map[string]any
			if err := json.Unmarshal(data, &series); err != nil {
				return nil, err
			}
			seasons, _ := series["seasons"].([]any)
			known := false
			for _, entry := range seasons {
				if value, ok := entry.(map[string]any); ok && value["seasonNumber"] == float64(input.Season) {
					value["monitored"], known = input.Monitored, true
				}
			}
			if !known {
				return nil, errors.New("no such season")
			}
			return s.send(ctx, http.MethodPut, path, nil, series)
		})
	change(server, "search_downloads", "Makes the instance search for downloads and grab them", false,
		func(ctx context.Context, input downloads) ([]byte, error) {
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			command := map[string]any{"name": "MoviesSearch", "movieIds": []int{input.ID}}
			if found.Type == "sonarr" {
				command = map[string]any{"name": "SeriesSearch", "seriesId": input.ID}
				if input.Season != nil {
					command["name"], command["seasonNumber"] = "SeasonSearch", *input.Season
				}
			}
			return s.send(ctx, http.MethodPost, base+"command", nil, command)
		})
	change(server, "grab_release", "Downloads a release found by find_releases", false,
		func(ctx context.Context, input grab) ([]byte, error) {
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			body, err := input.target(found.Type)
			if err != nil {
				return nil, err
			}
			// Sonarr v5 names what was searched apart from the release.
			if found.APIVersion == "v5" {
				body = map[string]any{"searchInfo": body}
			}
			body["guid"], body["indexerId"] = input.GUID, input.IndexerID
			return s.send(ctx, http.MethodPost, base+"release", nil, body)
		})
}

func (s *Service) addTitle(ctx context.Context, input addition) ([]byte, error) {
	base, found, err := s.base(ctx, input.Instance)
	if err != nil {
		return nil, err
	}
	external, prefix := "tmdbId", "tmdb:"
	if found.Type == "sonarr" {
		external, prefix = "tvdbId", "tvdb:"
	}
	// The instance wants back what it answers to its own search.
	data, err := s.read(ctx, base+route(found.Type)+"/lookup",
		url.Values{"term": {prefix + strconv.Itoa(input.ExternalID)}})
	if err != nil {
		return nil, err
	}
	var results []map[string]any
	if err := json.Unmarshal(data, &results); err != nil {
		return nil, err
	}
	for _, result := range results {
		if result[external] != float64(input.ExternalID) {
			continue
		}
		result["qualityProfileId"] = input.QualityProfileID
		result["rootFolderPath"] = input.RootFolder
		result["monitored"] = !input.Unmonitored
		monitor := "none"
		if found.Type == "radarr" {
			if !input.Unmonitored {
				monitor = "movieOnly"
			}
			result["minimumAvailability"] = "released"
			result["addOptions"] = map[string]any{"monitor": monitor, "searchForMovie": input.Search}
		} else {
			if !input.Unmonitored {
				monitor = "all"
			}
			result["seasonFolder"] = true
			result["addOptions"] = map[string]any{"monitor": monitor, "searchForMissingEpisodes": input.Search}
		}
		return s.send(ctx, http.MethodPost, base+route(found.Type), nil, result)
	}
	return nil, errors.New("the instance found no such title")
}

func (s *Service) deletions(server *mcp.Server) {
	change(server, "delete_title", "Removes a movie or a series, and its files only if asked", true,
		func(ctx context.Context, input removal) ([]byte, error) {
			if !input.Confirm {
				return nil, errUnconfirmed
			}
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			// Sonarr and Radarr name the same option differently.
			exclusion := "addImportExclusion"
			if found.Type == "sonarr" {
				exclusion = "addImportListExclusion"
			}
			return s.send(ctx, http.MethodDelete, base+route(found.Type)+"/"+strconv.Itoa(input.ID), url.Values{
				"deleteFiles": {strconv.FormatBool(input.DeleteFiles)},
				exclusion:     {strconv.FormatBool(input.AddExclusion)},
			}, nil)
		})
	change(server, "delete_file", "Deletes one file of a movie or an episode", true,
		func(ctx context.Context, input fileRemoval) ([]byte, error) {
			if !input.Confirm {
				return nil, errUnconfirmed
			}
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			files := "moviefile/"
			if found.Type == "sonarr" {
				files = "episodefile/"
			}
			return s.send(ctx, http.MethodDelete, base+files+strconv.Itoa(input.FileID), nil, nil)
		})
	change(server, "remove_from_queue", "Removes a download from the queue", true,
		func(ctx context.Context, input queueRemoval) ([]byte, error) {
			if !input.Confirm {
				return nil, errUnconfirmed
			}
			base, found, err := s.base(ctx, input.Instance)
			if err != nil {
				return nil, err
			}
			// Sonarr v5 takes the two choices as they are, the v3 APIs as flags.
			query := url.Values{
				"removeFromClient": {strconv.FormatBool(input.RemoveFromClient)},
				"blocklist":        {strconv.FormatBool(input.Blocklist)},
			}
			if found.APIVersion == "v5" {
				method, list := "ignore", "doNotBlocklist"
				if input.RemoveFromClient {
					method = "removeFromClient"
				}
				if input.Blocklist {
					list = "blocklistAndSearch"
				}
				query = url.Values{"removalMethod": {method}, "blocklistMethod": {list}}
			}
			return s.send(ctx, http.MethodDelete, base+"queue/"+strconv.Itoa(input.QueueID), query, nil)
		})
	change(server, "cleanup_delete", "Deletes candidates of the cleanup, under its own safeguards", true,
		func(ctx context.Context, input cleanupRemoval) ([]byte, error) {
			if !input.Confirm {
				return nil, errUnconfirmed
			}
			return s.send(ctx, http.MethodPost, "cleanup/delete", nil, map[string]any{"items": input.Items})
		})
}
