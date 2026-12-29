package proxy

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// What became of a title asked to be deleted.
const (
	deleted = "deleted"
	// The rules no longer choose it.
	kept = "kept"
	// Something of it is in the queue.
	downloading = "downloading"
	failed      = "failed"
	// Written before the deletion starts: left so if the server stops in between.
	started = "started"
)

// One cleanup deletes at a time, even across a change of the connections.
var deleting sync.Mutex

// selection names a candidate of the dry run.
type selection struct {
	Instance string `json:"instanceId"`
	ID       int    `json:"id"`
	Season   *int   `json:"season"`
}

func (s selection) names(c cleanup.Candidate) bool {
	sameSeason := (s.Season == nil && c.Season == nil) ||
		(s.Season != nil && c.Season != nil && *s.Season == *c.Season)
	return s.Instance == c.Instance && s.ID == c.ID && sameSeason
}

type outcome struct {
	selection
	Title   string `json:"title,omitempty"`
	Outcome string `json:"outcome"`
}

// cleanupDelete deletes the chosen candidates. The rules are applied again first:
// only what they still choose is deleted, and only the files they judged.
func (a *API) cleanupDelete(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Items []selection `json:"items"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&input) != nil || len(input.Items) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	// Once started, leaving the page does not stop a deletion halfway.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), cleanupTimeout)
	defer cancel()
	deleting.Lock()
	defer deleting.Unlock()
	rules, result, err := a.judge(ctx, w)
	if err != nil {
		return
	}
	if len(input.Items) > rules.MaxPerRun {
		writeError(w, http.StatusBadRequest, "too_many")
		return
	}
	outcomes := make([]outcome, 0, len(input.Items))
	for _, item := range input.Items {
		found := slices.IndexFunc(result.Candidates, item.names)
		if found < 0 {
			outcomes = append(outcomes, outcome{selection: item, Outcome: kept})
			continue
		}
		candidate := result.Candidates[found]
		// Named twice, deleted once.
		result.Candidates = slices.Delete(result.Candidates, found, found+1)
		done, err := a.deleteLogged(ctx, rules, candidate)
		if err != nil {
			internalError(w, err)
			return
		}
		outcomes = append(outcomes, outcome{item, candidate.Title, done})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": outcomes})
}

// deleteLogged deletes a candidate and keeps track of it. Nothing is deleted when
// the log cannot be written.
func (a *API) deleteLogged(ctx context.Context, rules cleanup.Rules, c cleanup.Candidate) (string, error) {
	instance, _ := a.find(c.Instance)
	version, err := a.version(ctx, instance)
	var busy bool
	if err == nil {
		busy, err = a.queued(ctx, instance, version, c.ID)
	}
	if err != nil {
		slog.Warn("a title cannot be checked before deletion", "instance", instance.ID, "error", a.masker.text(err.Error()))
		return failed, nil
	}
	if busy {
		return downloading, nil
	}
	record, err := a.guides.db.ExecContext(ctx,
		"INSERT INTO cleanup_log (at, instance, title, season, size, watched, since, outcome)"+
			" VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		time.Now().UTC().Format(time.RFC3339), c.Instance, c.Title, c.Season, c.Size, c.Watched,
		c.Since.UTC().Format(time.RFC3339), started)
	if err != nil {
		return "", err
	}
	id, err := record.LastInsertId()
	if err != nil {
		return "", err
	}
	done := deleted
	if err := a.remove(ctx, rules, target{a, instance, version}, c); err != nil {
		slog.Warn("a deletion failed", "instance", instance.ID, "title", c.Title, "error", a.masker.text(err.Error()))
		done = failed
	}
	if done == deleted {
		a.withdraw(ctx, c)
	}
	_, err = a.guides.db.ExecContext(ctx, "UPDATE cleanup_log SET outcome = ? WHERE id = ?", done, id)
	return done, err
}

// queued tells whether something of a title is in the queue of its instance.
func (a *API) queued(ctx context.Context, instance config.Instance, version string, id int) (bool, error) {
	var queue []struct {
		SeriesID int `json:"seriesId"`
		MovieID  int `json:"movieId"`
	}
	if err := a.get(ctx, instance, &queue, "api", version, "queue", "details"); err != nil {
		return false, err
	}
	for _, entry := range queue {
		if instance.Type == config.Sonarr && entry.SeriesID == id || instance.Type == config.Radarr && entry.MovieID == id {
			return true, nil
		}
	}
	return false, nil
}

// remove deletes through the instance. A title is unmonitored before its files go,
// so that nothing downloads them again in between.
func (a *API) remove(ctx context.Context, rules cleanup.Rules, t target, c cleanup.Candidate) error {
	id := strconv.Itoa(c.ID)
	whole := c.Season == nil
	if rules.After == cleanup.Exclude && whole {
		query, resource := "addImportExclusion", "movie"
		if c.Series {
			query, resource = "addImportListExclusion", "series"
		}
		return t.call(ctx, http.MethodDelete, resource+"/"+id+"?deleteFiles=true&"+query+"=true", nil, nil)
	}
	if rules.After != cleanup.KeepMonitored {
		if err := a.unmonitor(ctx, t, c); err != nil {
			return err
		}
	}
	if !c.Series {
		return t.call(ctx, http.MethodDelete, "moviefile/"+strconv.Itoa(c.Files[0]), nil, nil)
	}
	return t.call(ctx, http.MethodDelete, "episodefile/bulk", map[string]any{"episodeFileIds": c.Files}, nil)
}

func (a *API) unmonitor(ctx context.Context, t target, c cleanup.Candidate) error {
	if !c.Series {
		return t.call(ctx, http.MethodPut, "movie/editor", map[string]any{"movieIds": []int{c.ID}, "monitored": false}, nil)
	}
	if c.Season == nil {
		return t.call(ctx, http.MethodPut, "series/editor", map[string]any{"seriesIds": []int{c.ID}, "monitored": false}, nil)
	}
	// Sent back whole, with one season changed.
	var series map[string]any
	path := "series/" + strconv.Itoa(c.ID)
	if err := t.call(ctx, http.MethodGet, path, nil, &series); err != nil {
		return err
	}
	seasons, _ := series["seasons"].([]any)
	for _, entry := range seasons {
		if season, ok := entry.(map[string]any); ok && season["seasonNumber"] == float64(*c.Season) {
			season["monitored"] = false
		}
	}
	return t.call(ctx, http.MethodPut, path, series, nil)
}

type deletion struct {
	ID       int       `json:"id"`
	At       time.Time `json:"at"`
	Instance string    `json:"instanceId"`
	Title    string    `json:"title"`
	Season   *int      `json:"season,omitempty"`
	Size     int64     `json:"size"`
	Watched  bool      `json:"watched"`
	Since    time.Time `json:"since"`
	Outcome  string    `json:"outcome"`
}

// cleanupLog answers the latest deletions, the newest first.
func (a *API) cleanupLog(w http.ResponseWriter, r *http.Request) {
	rows, err := a.guides.db.QueryContext(r.Context(),
		"SELECT id, at, instance, title, season, size, watched, since, outcome FROM cleanup_log ORDER BY id DESC LIMIT 200")
	if err != nil {
		internalError(w, err)
		return
	}
	defer func() { _ = rows.Close() }()
	found := []deletion{}
	for rows.Next() {
		var entry deletion
		var at, since string
		if err := rows.Scan(&entry.ID, &at, &entry.Instance, &entry.Title, &entry.Season, &entry.Size,
			&entry.Watched, &since, &entry.Outcome); err != nil {
			internalError(w, err)
			return
		}
		entry.At, _ = time.Parse(time.RFC3339, at)
		entry.Since, _ = time.Parse(time.RFC3339, since)
		found = append(found, entry)
	}
	if err := rows.Err(); err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, found)
}
