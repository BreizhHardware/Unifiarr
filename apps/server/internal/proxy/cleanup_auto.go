package proxy

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/cleanup"
)

// Schedule runs the automatic cleanup until the context is cancelled.
func (a *API) Schedule(ctx context.Context, first, every time.Duration) {
	timer := time.NewTimer(first)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			// A stop must not interrupt a deletion halfway.
			if a.pass(context.WithoutCancel(ctx), discard{}) {
				a.announce(ctx)
			}
			timer.Reset(every)
		}
	}
}

// discard takes the answer of a pass nobody asked for: its errors are logged.
type discard struct{}

func (discard) Header() http.Header         { return http.Header{} }
func (discard) Write(p []byte) (int, error) { return len(p), nil }
func (discard) WriteHeader(status int) {
	slog.Warn("the automatic cleanup did nothing", "status", status)
}

// pending is a title the automatic cleanup lists, or was told to keep.
type pending struct {
	Instance string    `json:"instanceId"`
	ID       int       `json:"id"`
	Season   *int      `json:"season,omitempty"`
	Title    string    `json:"title"`
	Size     int64     `json:"size"`
	Listed   time.Time `json:"listed"`
	Due      time.Time `json:"due"`
	Kept     bool      `json:"kept"`
	notified bool
}

type pendingKey struct {
	instance   string
	id, season int
}

// The season of a whole title in the database.
func seasonColumn(season *int) int {
	if season == nil {
		return -1
	}
	return *season
}

func (a *API) pendings(ctx context.Context, grace int) ([]pending, error) {
	rows, err := a.guides.db.QueryContext(ctx,
		"SELECT instance, media, season, title, size, listed, kept, notified FROM cleanup_pending ORDER BY listed, title, season")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	found := []pending{}
	for rows.Next() {
		var entry pending
		var season int
		var listed string
		if err := rows.Scan(&entry.Instance, &entry.ID, &season, &entry.Title, &entry.Size, &listed, &entry.Kept, &entry.notified); err != nil {
			return nil, err
		}
		if season >= 0 {
			entry.Season = &season
		}
		entry.Listed, _ = time.Parse(time.RFC3339, listed)
		entry.Due = entry.Listed.AddDate(0, 0, grace)
		found = append(found, entry)
	}
	return found, rows.Err()
}

// forget removes what waits, but not what the user keeps.
func (a *API) forget(ctx context.Context) error {
	_, err := a.guides.db.ExecContext(ctx, "DELETE FROM cleanup_pending WHERE kept = 0")
	return err
}

func (a *API) unlist(ctx context.Context, key pendingKey) error {
	_, err := a.guides.db.ExecContext(ctx,
		"DELETE FROM cleanup_pending WHERE instance = ? AND media = ? AND season = ?", key.instance, key.id, key.season)
	return err
}

// pass lists what the rules newly choose and deletes what has waited its grace
// period and is still chosen. When something cannot be read whole, it changes
// nothing. It answers the request itself on failure.
func (a *API) pass(ctx context.Context, w http.ResponseWriter) bool {
	ctx, cancel := context.WithTimeout(ctx, cleanupTimeout)
	defer cancel()
	deleting.Lock()
	defer deleting.Unlock()
	rules, err := a.rules(ctx)
	if err == nil && (!rules.Enabled || !rules.Automatic) {
		if err = a.forget(ctx); err == nil {
			return true
		}
	}
	if err != nil {
		internalError(w, err)
		return false
	}
	rules, result, err := a.judge(ctx, w)
	if err != nil {
		return false
	}
	if err := a.settle(ctx, rules, result.Candidates, time.Now()); err != nil {
		internalError(w, err)
		return false
	}
	return true
}

func (a *API) settle(ctx context.Context, rules cleanup.Rules, candidates []cleanup.Candidate, now time.Time) error {
	listed, err := a.pendings(ctx, rules.GraceDays)
	if err != nil {
		return err
	}
	chosen := map[pendingKey]bool{}
	for _, c := range candidates {
		chosen[pendingKey{c.Instance, c.ID, seasonColumn(c.Season)}] = true
	}
	known := map[pendingKey]pending{}
	for _, entry := range listed {
		key := pendingKey{entry.Instance, entry.ID, seasonColumn(entry.Season)}
		known[key] = entry
		// Watched again, hearted or excluded since: its grace starts over next time.
		if !entry.Kept && !chosen[key] {
			if err := a.unlist(ctx, key); err != nil {
				return err
			}
		}
	}
	done := 0
	for _, c := range candidates {
		key := pendingKey{c.Instance, c.ID, seasonColumn(c.Season)}
		entry, found := known[key]
		if !found {
			_, err := a.guides.db.ExecContext(ctx,
				"INSERT OR IGNORE INTO cleanup_pending (instance, media, season, title, size, listed) VALUES (?, ?, ?, ?, ?, ?)",
				key.instance, key.id, key.season, c.Title, c.Size, now.UTC().Format(time.RFC3339))
			if err != nil {
				return err
			}
			continue
		}
		if entry.Kept || now.Before(entry.Due) || done >= rules.MaxPerRun {
			continue
		}
		outcome, err := a.deleteLogged(ctx, rules, c)
		if err != nil {
			return err
		}
		if outcome == downloading {
			continue
		}
		done++
		// A failed deletion is listed again, with a new grace period.
		if err := a.unlist(ctx, key); err != nil {
			return err
		}
	}
	return nil
}

// cleanupRun makes a pass now.
func (a *API) cleanupRun(w http.ResponseWriter, r *http.Request) {
	ctx := context.WithoutCancel(r.Context())
	if a.pass(ctx, w) {
		a.announce(ctx)
		w.WriteHeader(http.StatusNoContent)
	}
}

func (a *API) cleanupPending(w http.ResponseWriter, r *http.Request) {
	rules, err := a.rules(r.Context())
	var found []pending
	if err == nil {
		found, err = a.pendings(r.Context(), rules.GraceDays)
	}
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, found)
}

// keepPending tells the automatic cleanup to keep a listed title, or no longer.
func (a *API) keepPending(w http.ResponseWriter, r *http.Request) {
	var input struct {
		selection
		Kept bool `json:"kept"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&input) != nil {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	var changed sql.Result
	changed, err := a.guides.db.ExecContext(r.Context(),
		"UPDATE cleanup_pending SET kept = ?, listed = ?, notified = 0 WHERE instance = ? AND media = ? AND season = ?",
		input.Kept, time.Now().UTC().Format(time.RFC3339), input.Instance, input.ID, seasonColumn(input.Season))
	if err != nil {
		internalError(w, err)
		return
	}
	if rows, _ := changed.RowsAffected(); rows == 0 {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
