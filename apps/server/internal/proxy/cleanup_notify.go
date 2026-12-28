package proxy

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const (
	// The announcements of a pass are sent in that time, the rest at the next one.
	notifyTimeout = 2 * time.Minute
	// The longest wait Discord may ask for before the pass gives up.
	notifyRetry = 30 * time.Second
	// Amber: a warning, which the text of the message states too.
	notifyColour = 0xf0ad4e
)

// One sender at a time, so that nothing is announced twice.
var notifying sync.Mutex

type embed struct {
	Author      *embedName   `json:"author,omitempty"`
	Title       string       `json:"title"`
	URL         string       `json:"url,omitempty"`
	Description string       `json:"description"`
	Colour      int          `json:"color"`
	Fields      []embedField `json:"fields,omitempty"`
	Thumbnail   *embedImage  `json:"thumbnail,omitempty"`
	Image       *embedImage  `json:"image,omitempty"`
	Timestamp   string       `json:"timestamp,omitempty"`
}

type embedName struct {
	Name string `json:"name"`
}

type embedField struct {
	Name   string `json:"name"`
	Value  string `json:"value"`
	Inline bool   `json:"inline,omitempty"`
}

type embedImage struct {
	URL string `json:"url"`
}

// webhookURL accepts the address of a Discord webhook, and nothing else.
func webhookURL(value string) bool {
	address, err := url.Parse(value)
	return err == nil && address.Scheme == "https" && address.User == nil &&
		(address.Host == "discord.com" || address.Host == "discordapp.com") &&
		strings.HasPrefix(address.Path, "/api/webhooks/")
}

// webhook is the declared address, empty without one. It holds a token: it is
// never sent to the browser nor logged.
func (a *API) webhook(ctx context.Context) (string, error) {
	var address string
	err := a.guides.db.QueryRowContext(ctx, "SELECT url FROM cleanup_webhook WHERE id = 1").Scan(&address)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return address, err
}

func (a *API) notification(w http.ResponseWriter, r *http.Request) {
	address, err := a.webhook(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"configured": address != ""})
}

// saveNotification declares the webhook, or removes it when empty.
func (a *API) saveNotification(w http.ResponseWriter, r *http.Request) {
	var input struct {
		URL string `json:"url"`
	}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<12)).Decode(&input)
	address := strings.TrimSpace(input.URL)
	if err != nil || (address != "" && !webhookURL(address)) {
		writeError(w, http.StatusBadRequest, "invalid_webhook")
		return
	}
	if address == "" {
		_, err = a.guides.db.ExecContext(r.Context(), "DELETE FROM cleanup_webhook")
	} else {
		_, err = a.guides.db.ExecContext(r.Context(),
			"INSERT INTO cleanup_webhook (id, url) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET url = excluded.url", address)
	}
	if err != nil {
		internalError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) testNotification(w http.ResponseWriter, r *http.Request) {
	address, err := a.webhook(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	if address == "" {
		writeError(w, http.StatusConflict, "no_webhook")
		return
	}
	err = a.post(r.Context(), address, embed{
		Title: "Unifiarr", Colour: notifyColour,
		Description: "Test: upcoming deletions will be announced here.",
	})
	if err != nil {
		slog.Warn("the webhook cannot be used", "error", err)
		writeError(w, http.StatusBadGateway, "webhook_failed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// post sends one embed. Its errors never quote the address.
func (a *API) post(ctx context.Context, address string, message embed) error {
	body, err := json.Marshal(map[string]any{
		"username": "Unifiarr", "embeds": []embed{message},
		// A title must not ping anyone.
		"allowed_mentions": map[string]any{"parse": []string{}},
	})
	if err != nil {
		return err
	}
	for attempt := 0; ; attempt++ {
		request, err := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(body))
		if err != nil {
			return errors.New("invalid webhook address")
		}
		request.Header.Set("Content-Type", "application/json")
		response, err := a.client.Do(request)
		if err != nil {
			return errors.New("discord cannot be reached")
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<16))
		_ = response.Body.Close()
		if response.StatusCode == http.StatusTooManyRequests && attempt == 0 {
			seconds, err := strconv.ParseFloat(response.Header.Get("Retry-After"), 64)
			if wait := time.Duration(seconds * float64(time.Second)); err == nil && wait >= 0 && wait <= notifyRetry {
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(wait):
					continue
				}
			}
		}
		if response.StatusCode >= http.StatusMultipleChoices {
			return fmt.Errorf("discord answered %d", response.StatusCode)
		}
		return nil
	}
}

// announce tells what waits to be deleted and was not told yet. What cannot be
// sent is tried again at the next pass.
func (a *API) announce(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, notifyTimeout)
	defer cancel()
	notifying.Lock()
	defer notifying.Unlock()
	if err := a.announcePending(ctx); err != nil {
		slog.Warn("upcoming deletions were not all announced", "error", err)
	}
}

func (a *API) announcePending(ctx context.Context) error {
	address, err := a.webhook(ctx)
	if err != nil || address == "" {
		return err
	}
	rules, err := a.rules(ctx)
	if err != nil || !rules.Enabled || !rules.Automatic {
		return err
	}
	listed, err := a.pendings(ctx, rules.GraceDays)
	if err != nil {
		return err
	}
	for _, entry := range listed {
		if entry.Kept || entry.notified {
			continue
		}
		instance, found := a.find(entry.Instance)
		if !found {
			continue
		}
		if err := a.post(ctx, address, a.describe(ctx, instance, entry)); err != nil {
			return err
		}
		_, err := a.guides.db.ExecContext(ctx,
			"UPDATE cleanup_pending SET notified = 1 WHERE instance = ? AND media = ? AND season = ?",
			entry.Instance, entry.ID, seasonColumn(entry.Season))
		if err != nil {
			return err
		}
	}
	return nil
}

// describe makes the embed of an entry. Without the details of the instance, it
// says what the list holds.
func (a *API) describe(ctx context.Context, instance config.Instance, entry pending) embed {
	title := entry.Title
	message := embed{Author: &embedName{instance.Name}, Colour: notifyColour, Timestamp: entry.Listed.Format(time.RFC3339)}
	var details struct {
		Year     int      `json:"year"`
		Overview string   `json:"overview"`
		Genres   []string `json:"genres"`
		TMDB     int      `json:"tmdbId"`
		TVDB     int      `json:"tvdbId"`
		IMDB     string   `json:"imdbId"`
		Website  string   `json:"website"`
		YouTube  string   `json:"youTubeTrailerId"`
		// Radarr rates by source, Sonarr once.
		Ratings struct {
			Value float64 `json:"value"`
			TMDB  struct {
				Value float64 `json:"value"`
			} `json:"tmdb"`
		} `json:"ratings"`
		// Only the public address of a picture can be shown by Discord.
		Images []struct {
			Cover string `json:"coverType"`
			URL   string `json:"remoteUrl"`
		} `json:"images"`
	}
	version, err := a.version(ctx, instance)
	if err == nil {
		err = a.get(ctx, instance, &details, "api", version, resourceName(instance.Type), strconv.Itoa(entry.ID))
	}
	if err != nil {
		slog.Warn("an announced title cannot be read", "instance", instance.ID, "error", a.masker.text(err.Error()))
	}
	if details.Year > 0 {
		title += fmt.Sprintf(" (%d)", details.Year)
	}
	if entry.Season != nil {
		title += fmt.Sprintf(" · Season %d", *entry.Season)
	}
	message.Title = shorten(title, 256)
	message.Description = fmt.Sprintf("**Scheduled for deletion** from <t:%d:D> (<t:%[1]d:R>).\n"+
		"Watch it, or keep it in Unifiarr, to prevent this.", entry.Due.Unix())
	field := func(name, value string, inline bool) {
		if value != "" {
			message.Fields = append(message.Fields, embedField{name, shorten(value, 1024), inline})
		}
	}
	field("Overview", details.Overview, false)
	if rating := max(details.Ratings.Value, details.Ratings.TMDB.Value); rating > 0 {
		field("Rating", strconv.FormatFloat(rating, 'f', 1, 64), true)
	}
	field("Size", fmt.Sprintf("%.1f GB", float64(entry.Size)/(1<<30)), true)
	field("Genres", strings.Join(details.Genres, ", "), false)

	var links []string
	link := func(name, address string) {
		links = append(links, "["+name+"]("+address+")")
		if message.URL == "" {
			message.URL = address
		}
	}
	if details.TMDB > 0 {
		kind := "movie"
		if instance.Type == config.Sonarr {
			kind = "tv"
		}
		link("TMDb", fmt.Sprintf("https://www.themoviedb.org/%s/%d", kind, details.TMDB))
	}
	if instance.Type == config.Sonarr && details.TVDB > 0 {
		link("TVDB", fmt.Sprintf("https://thetvdb.com/?tab=series&id=%d", details.TVDB))
	}
	if details.IMDB != "" {
		link("IMDb", "https://www.imdb.com/title/"+url.PathEscape(details.IMDB))
	}
	if details.YouTube != "" {
		link("YouTube", "https://www.youtube.com/watch?v="+url.QueryEscape(details.YouTube))
	}
	if strings.HasPrefix(details.Website, "https://") {
		link("Website", details.Website)
	}
	field("Links", strings.Join(links, " / "), false)

	for _, image := range details.Images {
		if !strings.HasPrefix(image.URL, "https://") {
			continue
		}
		switch image.Cover {
		case "poster":
			message.Thumbnail = &embedImage{image.URL}
		case "fanart":
			message.Image = &embedImage{image.URL}
		}
	}
	return message
}

// shorten cuts a text to the length Discord accepts.
func shorten(text string, length int) string {
	runes := []rune(text)
	if len(runes) <= length {
		return text
	}
	return string(runes[:length-1]) + "…"
}
