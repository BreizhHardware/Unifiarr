package proxy

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// The libraries and histories of a dry run are read in that time, or not at all.
const cleanupTimeout = 2 * time.Minute

func (a *API) cleanupRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/cleanup/rules", a.cleanupRules)
	mux.HandleFunc("PUT /api/cleanup/rules", a.saveCleanupRules)
	mux.HandleFunc("GET /api/cleanup/preview", a.cleanupPreview)
	mux.HandleFunc("POST /api/cleanup/delete", a.cleanupDelete)
	mux.HandleFunc("GET /api/cleanup/log", a.cleanupLog)
	mux.HandleFunc("GET /api/cleanup/pending", a.cleanupPending)
	mux.HandleFunc("PUT /api/cleanup/pending", a.keepPending)
	mux.HandleFunc("POST /api/cleanup/run", a.cleanupRun)
	mux.HandleFunc("GET /api/cleanup/notification", a.notification)
	mux.HandleFunc("PUT /api/cleanup/notification", a.saveNotification)
	mux.HandleFunc("POST /api/cleanup/notification/test", a.testNotification)
	mux.HandleFunc("GET /api/favourites", a.listFavourites)
	mux.HandleFunc("PUT /api/favourites/{kind}/{id}", a.heart)
	mux.HandleFunc("DELETE /api/favourites/{kind}/{id}", a.heart)
}

func (a *API) rules(ctx context.Context) (cleanup.Rules, error) {
	rules := cleanup.Defaults()
	var held string
	err := a.guides.db.QueryRowContext(ctx, "SELECT rules FROM cleanup_rules WHERE id = 1").Scan(&held)
	if errors.Is(err, sql.ErrNoRows) {
		return rules, nil
	}
	if err != nil {
		return rules, err
	}
	return rules, json.Unmarshal([]byte(held), &rules)
}

func internalError(w http.ResponseWriter, err error) {
	slog.Error("the database cannot be used", "error", err)
	writeError(w, http.StatusInternalServerError, "internal")
}

// cleanupRules answers the rules and whether a media server is declared.
func (a *API) cleanupRules(w http.ResponseWriter, r *http.Request) {
	rules, err := a.rules(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rules": rules, "mediaServers": len(a.mediaServers),
		"requestServers": len(a.requestServers),
	})
}

func (a *API) saveCleanupRules(w http.ResponseWriter, r *http.Request) {
	rules := cleanup.Defaults()
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&rules)
	known := func(id string) bool {
		instance, found := a.find(id)
		return found && instance.Type.HoldsTitles()
	}
	if err != nil || !rules.Valid() || slices.ContainsFunc(rules.Instances, func(id string) bool { return !known(id) }) {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	held, err := json.Marshal(rules)
	if err == nil {
		_, err = a.guides.db.ExecContext(r.Context(),
			"INSERT INTO cleanup_rules (id, rules) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET rules = excluded.rules",
			string(held))
	}
	// Turned off, nothing waits any more.
	if err == nil && (!rules.Enabled || !rules.Automatic) {
		err = a.forget(r.Context())
	}
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rules)
}

type favourite struct {
	Kind string `json:"type"`
	ID   int    `json:"externalId"`
}

func (a *API) favourites(ctx context.Context) ([]favourite, error) {
	rows, err := a.guides.db.QueryContext(ctx, "SELECT kind, external_id FROM favourites ORDER BY kind, external_id")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	found := []favourite{}
	for rows.Next() {
		var entry favourite
		if err := rows.Scan(&entry.Kind, &entry.ID); err != nil {
			return nil, err
		}
		found = append(found, entry)
	}
	return found, rows.Err()
}

func (a *API) listFavourites(w http.ResponseWriter, r *http.Request) {
	found, err := a.favourites(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, found)
}

// heart adds or removes a favourite.
func (a *API) heart(w http.ResponseWriter, r *http.Request) {
	kind := r.PathValue("kind")
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 || (kind != "movie" && kind != "series") {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	query := "INSERT OR IGNORE INTO favourites (kind, external_id) VALUES (?, ?)"
	if r.Method == http.MethodDelete {
		query = "DELETE FROM favourites WHERE kind = ? AND external_id = ?"
	}
	if _, err := a.guides.db.ExecContext(r.Context(), query, kind, id); err != nil {
		internalError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// media reads the titles of an instance that have files.
func (a *API) media(ctx context.Context, instance config.Instance) ([]cleanup.Media, error) {
	version, err := a.version(ctx, instance)
	if err != nil {
		return nil, err
	}
	var tags []struct {
		ID    int    `json:"id"`
		Label string `json:"label"`
	}
	if err := a.get(ctx, instance, &tags, "api", version, "tag"); err != nil {
		return nil, err
	}
	var titles []struct {
		ID         int    `json:"id"`
		Title      string `json:"title"`
		Year       int    `json:"year"`
		TMDB       int    `json:"tmdbId"`
		TVDB       int    `json:"tvdbId"`
		IMDB       string `json:"imdbId"`
		Tags       []int  `json:"tags"`
		Collection struct {
			Title string `json:"title"`
		} `json:"collection"`
		MovieFile *struct {
			ID    int       `json:"id"`
			Size  int64     `json:"size"`
			Added time.Time `json:"dateAdded"`
		} `json:"movieFile"`
		Statistics struct {
			Files int `json:"episodeFileCount"`
		} `json:"statistics"`
	}
	series := instance.Type == config.Sonarr
	if err := a.get(ctx, instance, &titles, "api", version, resourceName(instance.Type)); err != nil {
		return nil, err
	}
	var result []cleanup.Media
	for _, title := range titles {
		media := cleanup.Media{
			Instance: instance.ID, ID: title.ID, Series: series, Title: title.Title, Year: title.Year,
			TMDB: title.TMDB, TVDB: title.TVDB, IMDB: title.IMDB, Collection: title.Collection.Title,
		}
		for _, tag := range tags {
			if slices.Contains(title.Tags, tag.ID) {
				media.Tags = append(media.Tags, tag.Label)
			}
		}
		if !series && title.MovieFile != nil {
			media.Files = []cleanup.Files{{
				Count: 1, Size: title.MovieFile.Size, Added: title.MovieFile.Added, IDs: []int{title.MovieFile.ID},
			}}
		}
		if series && title.Statistics.Files > 0 {
			var files []struct {
				ID     int       `json:"id"`
				Season int       `json:"seasonNumber"`
				Size   int64     `json:"size"`
				Added  time.Time `json:"dateAdded"`
			}
			parameters := map[string][]string{"seriesId": {strconv.Itoa(title.ID)}}
			if err := a.query(ctx, instance, &files, parameters, "api", version, "episodefile"); err != nil {
				return nil, err
			}
			seasons := map[int]cleanup.Files{}
			for _, file := range files {
				held := seasons[file.Season]
				held.Season, held.Count, held.Size = file.Season, held.Count+1, held.Size+file.Size
				held.IDs = append(held.IDs, file.ID)
				if file.Added.After(held.Added) {
					held.Added = file.Added
				}
				seasons[file.Season] = held
			}
			for _, held := range seasons {
				media.Files = append(media.Files, held)
			}
			slices.SortFunc(media.Files, func(a, b cleanup.Files) int { return a.Season - b.Season })
		}
		result = append(result, media)
	}
	return result, nil
}

// errUnjudged is why nothing could be judged, already told to the client.
var errUnjudged = errors.New("nothing is judged")

// judge applies the rules to what the instances and the media servers hold now.
// It answers the request itself when something cannot be read whole.
func (a *API) judge(ctx context.Context, w http.ResponseWriter) (cleanup.Rules, cleanup.Result, error) {
	var result cleanup.Result
	rules, err := a.rules(ctx)
	hearted := []favourite{}
	if err == nil {
		hearted, err = a.favourites(ctx)
	}
	if err != nil {
		internalError(w, err)
		return rules, result, errUnjudged
	}
	if !rules.Enabled || len(a.mediaServers) == 0 {
		writeError(w, http.StatusConflict, "cleanup_disabled")
		return rules, result, errUnjudged
	}
	now := time.Now()
	// The histories of several media servers add up.
	history := cleanup.History{}
	for _, server := range a.mediaServers {
		found, err := cleanup.Jellyfin(ctx, a.client, server.URL, server.APIKey.Reveal(), now)
		if errors.Is(err, cleanup.ErrNoHistory) {
			writeError(w, http.StatusConflict, "history_empty")
			return rules, result, errUnjudged
		}
		if err != nil {
			slog.Warn("the media server cannot be read", "server", server.ID, "error", a.masker.text(err.Error()))
			writeError(w, http.StatusBadGateway, "media_server_unavailable")
			return rules, result, errUnjudged
		}
		history.Merge(found)
	}
	var library []cleanup.Media
	for _, id := range rules.Instances {
		instance, found := a.find(id)
		if !found {
			continue
		}
		media, err := a.media(ctx, instance)
		if err != nil {
			a.failed(w, instance, err)
			return rules, result, errUnjudged
		}
		library = append(library, media...)
	}
	for index, media := range library {
		external, kind := media.TMDB, "movie"
		if media.Series {
			external, kind = media.TVDB, "series"
		}
		library[index].Favourite = slices.Contains(hearted, favourite{kind, external})
	}
	return rules, cleanup.Evaluate(rules, library, history, now), nil
}

// cleanupPreview is the dry run: what the rules would delete. It deletes nothing,
// and answers nothing when an instance or the media server cannot be read whole.
func (a *API) cleanupPreview(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), cleanupTimeout)
	defer cancel()
	if _, result, err := a.judge(ctx, w); err == nil {
		writeJSON(w, http.StatusOK, result)
	}
}
