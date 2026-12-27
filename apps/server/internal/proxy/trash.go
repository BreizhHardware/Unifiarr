package proxy

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/trash"
)

// The guides change a few times a day at most.
const guidesAge = 6 * time.Hour

// guides keeps the downloaded guides for a while, and what was applied of them.
type guides struct {
	mu   sync.Mutex
	held map[string]trash.Guide
	read time.Time
	db   *sql.DB
	// One application or restoration at a time.
	writing sync.Mutex
}

// UseStore gives the API the database that remembers what it applied.
func (a *API) UseStore(db *sql.DB) { a.guides.db = db }

func (a *API) trashRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/trash/{id}/profiles", a.trashProfiles)
	mux.HandleFunc("POST /api/trash/{id}/profiles/{profile}/preview", a.trashPreview)
	mux.HandleFunc("POST /api/trash/{id}/profiles/{profile}/apply", a.trashApply)
	mux.HandleFunc("POST /api/trash/{id}/rollback", a.trashRollback)
}

func (a *API) guide(ctx context.Context, app string) (trash.Guide, error) {
	a.guides.mu.Lock()
	defer a.guides.mu.Unlock()
	if time.Since(a.guides.read) > guidesAge {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, trash.Archive, nil)
		if err != nil {
			return trash.Guide{}, err
		}
		response, err := a.client.Do(request)
		if err != nil {
			return trash.Guide{}, err
		}
		defer func() { _ = response.Body.Close() }()
		if response.StatusCode != http.StatusOK {
			return trash.Guide{}, errors.New("the guides cannot be downloaded: " + response.Status)
		}
		held, err := trash.Read(response.Body)
		if err != nil {
			return trash.Guide{}, err
		}
		a.guides.held, a.guides.read = held, time.Now()
	}
	return a.guides.held[app], nil
}

// refusal is what an instance answered instead of doing what was asked.
type refusal struct {
	status int
	body   []byte
}

func (r refusal) Error() string { return "the instance answered " + strconv.Itoa(r.status) }

// target is one instance seen through the API version it speaks.
type target struct {
	api      *API
	instance config.Instance
	version  string
}

// call reads or writes one resource. The result may be nil.
func (t target) call(ctx context.Context, method, path string, body, result any) error {
	var sent io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		sent = bytes.NewReader(data)
	}
	path, query, _ := strings.Cut(path, "?")
	address := t.instance.URL.JoinPath("api", t.version, path)
	address.RawQuery = query
	request, err := http.NewRequestWithContext(ctx, method, address.String(), sent)
	if err != nil {
		return err
	}
	request.Header.Set("X-Api-Key", t.instance.APIKey.Reveal())
	request.Header.Set("Accept", "application/json")
	request.Header.Set("Content-Type", "application/json")
	response, err := t.api.client.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBody))
	if err != nil {
		return err
	}
	if response.StatusCode >= http.StatusMultipleChoices {
		return refusal{response.StatusCode, data}
	}
	if result == nil {
		return nil
	}
	return json.Unmarshal(data, result)
}

// failed answers with what the instance explained, keys masked.
func (a *API) failed(w http.ResponseWriter, instance config.Instance, err error) {
	var refused refusal
	if errors.As(err, &refused) && refused.status == http.StatusBadRequest {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, a.masker.text(string(refused.body)))
		return
	}
	slog.Warn("request to an instance failed", "instance", instance.ID, "error", a.masker.text(err.Error()))
	writeError(w, http.StatusBadGateway, "upstream_failed")
}

// profiled is the instance the request names and its guide, if it has one.
func (a *API) profiled(w http.ResponseWriter, r *http.Request) (target, trash.Guide, bool) {
	instance, found := a.find(r.PathValue("id"))
	if !found || a.guides.db == nil || (instance.Type != config.Sonarr && instance.Type != config.Radarr) {
		writeError(w, http.StatusNotFound, "not_found")
		return target{}, trash.Guide{}, false
	}
	guide, err := a.guide(r.Context(), string(instance.Type))
	if err != nil {
		slog.Warn("the guides cannot be read", "error", a.masker.text(err.Error()))
		writeError(w, http.StatusBadGateway, "guides_unavailable")
		return target{}, guide, false
	}
	var info struct {
		Current string `json:"current"`
	}
	if err := a.get(r.Context(), instance, &info, "api"); err != nil {
		a.failed(w, instance, err)
		return target{}, guide, false
	}
	return target{a, instance, apiVersion(instance.Type, info.Current)}, guide, true
}

// applied is what was last applied of a profile.
type applied struct {
	id      int
	hash    string
	options trash.Options
}

func (a *API) applied(ctx context.Context, instance, profile string) (applied, error) {
	var found applied
	var options string
	err := a.guides.db.QueryRowContext(ctx,
		"SELECT instance_id, hash, options FROM trash_profiles WHERE instance = ? AND trash_id = ?",
		instance, profile).Scan(&found.id, &found.hash, &options)
	if errors.Is(err, sql.ErrNoRows) {
		return found, nil
	}
	if err != nil {
		return found, err
	}
	return found, json.Unmarshal([]byte(options), &found.options)
}

func (a *API) managedFormats(ctx context.Context, instance string) (map[string]int, error) {
	rows, err := a.guides.db.QueryContext(ctx,
		"SELECT trash_id, instance_id FROM trash_formats WHERE instance = ?", instance)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	found := map[string]int{}
	for rows.Next() {
		var id string
		var there int
		if err := rows.Scan(&id, &there); err != nil {
			return nil, err
		}
		found[id] = there
	}
	return found, rows.Err()
}

type listed struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Applied     bool   `json:"applied"`
	// The guides changed since it was applied.
	Outdated bool `json:"outdated"`
}

type catalogue struct {
	Profiles []listed `json:"profiles"`
	// When the application that can be undone was made.
	Restorable *time.Time `json:"restorable"`
}

// trashProfiles lists the profiles of the guides for an instance.
func (a *API) trashProfiles(w http.ResponseWriter, r *http.Request) {
	t, guide, ok := a.profiled(w, r)
	if !ok {
		return
	}
	result := catalogue{Profiles: []listed{}}
	for _, profile := range guide.Profiles {
		held, err := a.applied(r.Context(), t.instance.ID, profile.ID)
		if err != nil {
			a.failed(w, t.instance, err)
			return
		}
		result.Profiles = append(result.Profiles, listed{
			ID: profile.ID, Name: profile.Name, Description: profile.Description,
			Applied: held.id != 0, Outdated: held.id != 0 && held.hash != trash.Hash(guide, profile),
		})
	}
	var when int64
	err := a.guides.db.QueryRowContext(r.Context(),
		"SELECT created_at FROM trash_snapshots WHERE instance = ? ORDER BY id DESC LIMIT 1", t.instance.ID).Scan(&when)
	if err == nil {
		made := time.Unix(when, 0).UTC()
		result.Restorable = &made
	}
	writeJSON(w, http.StatusOK, result)
}

type asked struct {
	// Nil to take up what was chosen last time.
	Options *trash.Options `json:"options"`
	// The names of what may be overwritten though Unifiarr did not create it.
	Overwrite []string `json:"overwrite"`
}

// plan reads the instance and plans what the request asks for.
func (a *API) plan(w http.ResponseWriter, r *http.Request, t target, guide trash.Guide) (*trash.Plan, trash.Profile, asked, bool) {
	var request asked
	index := slices.IndexFunc(guide.Profiles, func(p trash.Profile) bool { return p.ID == r.PathValue("profile") })
	if index < 0 {
		writeError(w, http.StatusNotFound, "not_found")
		return nil, trash.Profile{}, request, false
	}
	profile := guide.Profiles[index]
	if err := json.NewDecoder(io.LimitReader(r.Body, maxProviderBody)).Decode(&request); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return nil, profile, request, false
	}
	ctx := r.Context()
	held, err := a.applied(ctx, t.instance.ID, profile.ID)
	state := trash.State{ManagedProfile: held.id, V5: t.version == "v5"}
	if err == nil {
		state.ManagedFormats, err = a.managedFormats(ctx, t.instance.ID)
	}
	read := func(path string, into any) {
		if err == nil {
			err = t.call(ctx, http.MethodGet, path, nil, into)
		}
	}
	read("customformat", &state.Formats)
	read("customformat/schema", &state.Conditions)
	read("qualityprofile", &state.Profiles)
	read("qualityprofile/schema", &state.Schema)
	if t.instance.Type == config.Radarr {
		read("language", &state.Languages)
	}
	if !state.V5 {
		read("qualitydefinition", &state.Definitions)
		read("config/naming", &state.Naming)
	} else {
		read("settings/naming", &state.Naming)
	}
	if err != nil {
		a.failed(w, t.instance, err)
		return nil, profile, request, false
	}
	options := held.options
	if request.Options != nil {
		options = *request.Options
	}
	return trash.Make(guide, profile, state, options), profile, request, true
}

// trashPreview tells what applying a profile would change. It writes nothing.
func (a *API) trashPreview(w http.ResponseWriter, r *http.Request) {
	t, guide, ok := a.profiled(w, r)
	if !ok {
		return
	}
	if plan, _, _, ok := a.plan(w, r, t, guide); ok {
		writeJSON(w, http.StatusOK, plan.Preview)
	}
}

// unmanaged are the items that would be overwritten without Unifiarr having
// created them.
func unmanaged(preview trash.Preview) []string {
	found := []string{}
	if preview.Profile.Action == trash.Update && !preview.Profile.Managed {
		found = append(found, preview.Profile.Name)
	}
	for _, format := range preview.Formats {
		if format.Action == trash.Update && !format.Managed {
			found = append(found, format.Name)
		}
	}
	return found
}

// snapshot is what an application replaced.
type snapshot struct {
	Version string `json:"version"`
	// Created items have no previous state.
	ProfileID   int            `json:"profileId"`
	Profile     trash.Object   `json:"profile"`
	Formats     []restored     `json:"formats"`
	Definitions []trash.Object `json:"definitions"`
	Naming      trash.Object   `json:"naming"`
	// What was remembered of the profile before.
	Remembered *remembered `json:"remembered"`
}

type restored struct {
	TrashID  string       `json:"trashId"`
	ID       int          `json:"id"`
	Previous trash.Object `json:"previous"`
}

type remembered struct {
	ID      int    `json:"id"`
	Hash    string `json:"hash"`
	Options string `json:"options"`
}

func naming(version string) string {
	if version == "v5" {
		return "settings/naming"
	}
	return "config/naming"
}

func definitions(version string) string {
	if version == "v5" {
		return "qualitydefinition"
	}
	return "qualitydefinition/update"
}

func id(object trash.Object) string {
	number, _ := object["id"].(float64)
	if whole, ok := object["id"].(int); ok {
		return strconv.Itoa(whole)
	}
	return strconv.Itoa(int(number))
}

// trashApply applies a profile, after saving what it replaces.
func (a *API) trashApply(w http.ResponseWriter, r *http.Request) {
	a.guides.writing.Lock()
	defer a.guides.writing.Unlock()
	t, guide, ok := a.profiled(w, r)
	if !ok {
		return
	}
	plan, profile, request, ok := a.plan(w, r, t, guide)
	if !ok {
		return
	}
	var refused []string
	for _, name := range unmanaged(plan.Preview) {
		if !slices.Contains(request.Overwrite, name) {
			refused = append(refused, name)
		}
	}
	if len(refused) > 0 {
		writeJSON(w, http.StatusConflict, map[string]any{"error": "confirmation_required", "names": refused})
		return
	}
	// A page that is closed must not leave the instance half written.
	ctx := context.WithoutCancel(r.Context())
	if err := a.apply(ctx, t, plan, profile, trash.Hash(guide, profile)); err != nil {
		a.failed(w, t.instance, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) apply(ctx context.Context, t target, plan *trash.Plan, profile trash.Profile, hash string) error {
	saved := snapshot{Version: t.version, Profile: plan.Previous}
	var before remembered
	err := a.guides.db.QueryRowContext(ctx,
		"SELECT instance_id, hash, options FROM trash_profiles WHERE instance = ? AND trash_id = ?",
		t.instance.ID, profile.ID).Scan(&before.ID, &before.Hash, &before.Options)
	if err == nil {
		saved.Remembered = &before
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	result, err := a.guides.db.ExecContext(ctx,
		"INSERT INTO trash_snapshots (instance, profile, created_at, data) VALUES (?, ?, ?, '{}')",
		t.instance.ID, profile.ID, time.Now().Unix())
	if err != nil {
		return err
	}
	// An insert always has an identifier.
	row, _ := result.LastInsertId()
	// Saved after each write: what was done can be undone even if the rest fails.
	keep := func() error {
		data, err := json.Marshal(saved)
		if err != nil {
			return err
		}
		_, err = a.guides.db.ExecContext(ctx, "UPDATE trash_snapshots SET data = ? WHERE id = ?", data, row)
		return err
	}
	if err := keep(); err != nil {
		return err
	}

	for _, write := range plan.Writes {
		method, path := http.MethodPost, "customformat"
		if write.Existing != 0 {
			method, path = http.MethodPut, "customformat/"+strconv.Itoa(write.Existing)
		}
		var made struct {
			ID int `json:"id"`
		}
		if err := t.call(ctx, method, path, write.Body, &made); err != nil {
			return err
		}
		saved.Formats = append(saved.Formats, restored{write.ID, made.ID, write.Previous})
		if err := keep(); err != nil {
			return err
		}
		if write.Existing == 0 {
			if _, err := a.guides.db.ExecContext(ctx, "INSERT OR REPLACE INTO trash_formats VALUES (?, ?, ?)",
				t.instance.ID, write.ID, made.ID); err != nil {
				return err
			}
		}
	}

	var formats []trash.Object
	if err := t.call(ctx, http.MethodGet, "customformat", nil, &formats); err != nil {
		return err
	}
	method, path := http.MethodPost, "qualityprofile"
	body := plan.Profile(formats)
	if plan.Previous != nil {
		method, path = http.MethodPut, "qualityprofile/"+id(plan.Previous)
	}
	var made struct {
		ID int `json:"id"`
	}
	if err := t.call(ctx, method, path, body, &made); err != nil {
		return err
	}
	saved.ProfileID = made.ID
	if err := keep(); err != nil {
		return err
	}
	options, err := json.Marshal(plan.Preview.Options)
	if err != nil {
		return err
	}
	if _, err := a.guides.db.ExecContext(ctx, "INSERT OR REPLACE INTO trash_profiles VALUES (?, ?, ?, ?, ?)",
		t.instance.ID, profile.ID, made.ID, hash, options); err != nil {
		return err
	}

	if plan.Definitions != nil {
		if err := t.call(ctx, http.MethodGet, "qualitydefinition", nil, &saved.Definitions); err != nil {
			return err
		}
		if err := keep(); err != nil {
			return err
		}
		if err := t.call(ctx, http.MethodPut, definitions(t.version), plan.Definitions, nil); err != nil {
			return err
		}
	}
	if plan.Naming != nil {
		if err := t.call(ctx, http.MethodGet, naming(t.version), nil, &saved.Naming); err != nil {
			return err
		}
		if err := keep(); err != nil {
			return err
		}
		return t.call(ctx, http.MethodPut, naming(t.version)+"/"+id(plan.Naming), plan.Naming, nil)
	}
	return nil
}

// trashRollback restores what the last application replaced.
func (a *API) trashRollback(w http.ResponseWriter, r *http.Request) {
	a.guides.writing.Lock()
	defer a.guides.writing.Unlock()
	t, _, ok := a.profiled(w, r)
	if !ok {
		return
	}
	ctx := context.WithoutCancel(r.Context())
	var row int64
	var profile, data string
	err := a.guides.db.QueryRowContext(ctx,
		"SELECT id, profile, data FROM trash_snapshots WHERE instance = ? ORDER BY id DESC LIMIT 1",
		t.instance.ID).Scan(&row, &profile, &data)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	var saved snapshot
	if err == nil {
		err = json.Unmarshal([]byte(data), &saved)
	}
	if err == nil {
		t.version = saved.Version
		err = a.undo(ctx, t, profile, saved)
	}
	if err == nil {
		_, err = a.guides.db.ExecContext(ctx, "DELETE FROM trash_snapshots WHERE id = ?", row)
	}
	if err != nil {
		a.failed(w, t.instance, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) undo(ctx context.Context, t target, profile string, saved snapshot) error {
	if saved.Naming != nil {
		if err := t.call(ctx, http.MethodPut, naming(t.version)+"/"+id(saved.Naming), saved.Naming, nil); err != nil {
			return err
		}
	}
	if saved.Definitions != nil {
		if err := t.call(ctx, http.MethodPut, definitions(t.version), saved.Definitions, nil); err != nil {
			return err
		}
	}
	// The profile goes first: it may score formats that are to be deleted.
	if saved.ProfileID != 0 {
		var err error
		if saved.Profile == nil {
			err = gone(t.call(ctx, http.MethodDelete, "qualityprofile/"+strconv.Itoa(saved.ProfileID), nil, nil))
		} else {
			err = t.call(ctx, http.MethodPut, "qualityprofile/"+id(saved.Profile), saved.Profile, nil)
		}
		if err != nil {
			return err
		}
	}
	for _, format := range saved.Formats {
		path := "customformat/" + strconv.Itoa(format.ID)
		if format.Previous != nil {
			if err := t.call(ctx, http.MethodPut, path, format.Previous, nil); err != nil {
				return err
			}
			continue
		}
		if err := gone(t.call(ctx, http.MethodDelete, path, nil, nil)); err != nil {
			return err
		}
		if _, err := a.guides.db.ExecContext(ctx, "DELETE FROM trash_formats WHERE instance = ? AND trash_id = ?",
			t.instance.ID, format.TrashID); err != nil {
			return err
		}
	}
	if saved.Remembered == nil {
		_, err := a.guides.db.ExecContext(ctx, "DELETE FROM trash_profiles WHERE instance = ? AND trash_id = ?",
			t.instance.ID, profile)
		return err
	}
	_, err := a.guides.db.ExecContext(ctx, "INSERT OR REPLACE INTO trash_profiles VALUES (?, ?, ?, ?, ?)",
		t.instance.ID, profile, saved.Remembered.ID, saved.Remembered.Hash, saved.Remembered.Options)
	return err
}

// gone takes what is already absent as deleted.
func gone(err error) error {
	var refused refusal
	if errors.As(err, &refused) && refused.status == http.StatusNotFound {
		return nil
	}
	return err
}
