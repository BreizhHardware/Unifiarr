package cleanup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// ErrNoHistory means that nobody has played anything: deleting on such a history
// would take everything for unwatched.
var ErrNoHistory = errors.New("nothing was ever played on the media server")

const jellyfinPage = 500

type jellyfinItem struct {
	ID          string `json:"Id"`
	Type        string
	SeriesID    string            `json:"SeriesId"`
	Season      *int              `json:"ParentIndexNumber"`
	Number      *int              `json:"IndexNumber"`
	ProviderIDs map[string]string `json:"ProviderIds"`
	UserData    struct {
		IsFavorite            bool
		Played                bool
		PlaybackPositionTicks int64
		LastPlayedDate        time.Time
	}
}

// Jellyfin reads what every user of a Jellyfin server watched and hearted.
// Any failure fails the whole reading: a partial history is not used.
func Jellyfin(ctx context.Context, client *http.Client, address *url.URL, key string, now time.Time) (History, error) {
	get := func(result any, path string, query url.Values) error {
		target := *address
		target.Path += "/" + path
		target.RawQuery = query.Encode()
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
		if err != nil {
			return err
		}
		request.Header.Set("Authorization", `MediaBrowser Token="`+key+`"`)
		response, err := client.Do(request)
		if err != nil {
			return err
		}
		defer func() { _ = response.Body.Close() }()
		if response.StatusCode != http.StatusOK {
			return fmt.Errorf("jellyfin answered %d to %s", response.StatusCode, path)
		}
		return json.NewDecoder(response.Body).Decode(result)
	}

	var users []struct {
		ID string `json:"Id"`
	}
	if err := get(&users, "Users", nil); err != nil {
		return nil, err
	}
	// What was watched and the shared identifiers of each title, by its Jellyfin one.
	titles, keys := map[string]*Watch{}, map[string]map[string]bool{}
	played := false
	for _, user := range users {
		var items []jellyfinItem
		for {
			var page struct {
				Items            []jellyfinItem
				TotalRecordCount int
			}
			err := get(&page, "Items", url.Values{
				"userId": {user.ID}, "recursive": {"true"}, "includeItemTypes": {"Movie,Series,Season,Episode"},
				"fields": {"ProviderIds"}, "enableUserData": {"true"},
				"startIndex": {strconv.Itoa(len(items))}, "limit": {strconv.Itoa(jellyfinPage)},
			})
			if err != nil {
				return nil, err
			}
			items = append(items, page.Items...)
			if len(items) >= page.TotalRecordCount {
				break
			}
			if len(page.Items) == 0 {
				return nil, errors.New("jellyfin answered an incomplete list")
			}
		}
		watch := func(id string) *Watch {
			if titles[id] == nil {
				titles[id] = &Watch{Seasons: map[int]*Season{}}
			}
			return titles[id]
		}
		for _, item := range items {
			data := item.UserData
			// Only films and episodes are played: Jellyfin calls a series without
			// any episode played.
			var last time.Time
			if item.Type == "Movie" || item.Type == "Episode" {
				last = data.LastPlayedDate
				// Played or started at an unknown date: taken for today.
				if last.IsZero() && (data.Played || data.PlaybackPositionTicks > 0) {
					last = now
				}
			}
			played = played || !last.IsZero()
			owner := item.ID
			if item.Type == "Episode" || item.Type == "Season" {
				owner = item.SeriesID
			}
			if owner == "" {
				continue
			}
			held := watch(owner)
			held.Favourite = held.Favourite || data.IsFavorite
			if item.Type == "Season" {
				continue
			}
			if last.After(held.Last) {
				held.Last = last
			}
			if item.Type == "Episode" && item.Season != nil && item.Number != nil {
				season := held.Seasons[*item.Season]
				if season == nil {
					season = &Season{Episodes: map[int]bool{}}
					held.Seasons[*item.Season] = season
				}
				season.Episodes[*item.Number] = true
				if last.After(season.Last) {
					season.Last = last
				}
			}
			if item.Type == "Movie" || item.Type == "Series" {
				if keys[item.ID] == nil {
					keys[item.ID] = map[string]bool{}
				}
				for source, id := range item.ProviderIDs {
					keys[item.ID][Key(item.Type == "Series", strings.ToLower(source), id)] = true
				}
			}
		}
	}
	if !played {
		return nil, ErrNoHistory
	}
	// Only now that everything is read: copies of a title add up.
	history := History{}
	for id, known := range keys {
		for key := range known {
			history.add(key, titles[id])
		}
	}
	return history, nil
}
