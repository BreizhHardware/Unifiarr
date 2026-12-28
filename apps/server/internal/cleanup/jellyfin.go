package cleanup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ErrNoHistory means that nobody has played anything: deleting on such a history
// would take everything for unwatched.
var ErrNoHistory = errors.New("nothing was ever played on the media server")

const (
	jellyfinPage = 500
	// The users read at once.
	jellyfinReaders = 4
	// The items without a date in a row that end the reading by date.
	jellyfinUndated = 100
)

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

// owner is the movie or the series an item belongs to.
func (i jellyfinItem) owner() string {
	if i.Type == "Episode" || i.Type == "Season" {
		return i.SeriesID
	}
	return i.ID
}

// jellyfinUser holds what decides which titles a user is shown.
type jellyfinUser struct {
	ID     string `json:"Id"`
	Policy struct {
		EnableAllFolders                                                                 bool
		EnabledFolders, BlockedMediaFolders, BlockedTags, AllowedTags, BlockUnratedItems []string
		MaxParentalRating, MaxParentalSubRating                                          *int
	}
	Configuration struct{ DisplayMissingEpisodes bool }
}

// Jellyfin reads what every user of a Jellyfin server watched and hearted.
// Any failure fails the whole reading: a partial history is not used.
func Jellyfin(ctx context.Context, client *http.Client, address *url.URL, key string, now time.Time) (History, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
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

	var users []jellyfinUser
	if err := get(&users, "Users", nil); err != nil {
		return nil, err
	}
	// list reads the items a query selects, page after page, until the list ends
	// or enough says that the pages left hold nothing wanted.
	list := func(query url.Values, take func(jellyfinItem), enough func([]jellyfinItem) bool) (int, error) {
		query.Set("recursive", "true")
		query.Set("enableImages", "false")
		query.Set("limit", strconv.Itoa(jellyfinPage))
		for read, pages := 0, 1; ; pages++ {
			var page struct {
				Items            []jellyfinItem
				TotalRecordCount int
			}
			query.Set("startIndex", strconv.Itoa(read))
			if err := get(&page, "Items", query); err != nil {
				return pages, err
			}
			for _, item := range page.Items {
				take(item)
			}
			read += len(page.Items)
			if read >= page.TotalRecordCount || (len(page.Items) > 0 && enough != nil && enough(page.Items)) {
				return pages, nil
			}
			if len(page.Items) == 0 {
				return pages, errors.New("jellyfin answered an incomplete list")
			}
		}
	}

	// What was watched and the shared identifiers of each title, by its Jellyfin one.
	titles, keys := map[string]*Watch{}, map[string]map[string]bool{}
	watch := func(id string) *Watch {
		if titles[id] == nil {
			titles[id] = &Watch{Seasons: map[int]*Season{}}
		}
		return titles[id]
	}
	// catalogue reads what a user sees: the titles, their identifiers and episodes.
	catalogue := func(user string) (map[string]jellyfinItem, error) {
		items := map[string]jellyfinItem{}
		_, err := list(url.Values{
			"userId": {user}, "includeItemTypes": {"Movie,Series,Season,Episode"},
			"fields": {"ProviderIds"}, "enableUserData": {"false"},
		}, func(item jellyfinItem) {
			items[item.ID] = item
			owner := item.owner()
			if owner == "" {
				return
			}
			held := watch(owner)
			if item.Type == "Episode" && item.Season != nil && item.Number != nil {
				season := held.Seasons[*item.Season]
				if season == nil {
					season = &Season{Episodes: map[int]bool{}}
					held.Seasons[*item.Season] = season
				}
				season.Episodes[*item.Number] = true
			}
			if item.Type == "Movie" || item.Type == "Series" {
				if keys[item.ID] == nil {
					keys[item.ID] = map[string]bool{}
				}
				for source, id := range item.ProviderIDs {
					keys[item.ID][Key(item.Type == "Series", strings.ToLower(source), id)] = true
				}
			}
		}, nil)
		return items, err
	}

	// Users who see the same titles share one reading of the catalogue.
	catalogues := map[string]map[string]jellyfinItem{}
	seen := make([]map[string]jellyfinItem, len(users))
	for index, user := range users {
		sight, err := json.Marshal([]any{user.Policy, user.Configuration})
		if err != nil {
			return nil, err
		}
		items, found := catalogues[string(sight)]
		if !found {
			if items, err = catalogue(user.ID); err != nil {
				return nil, err
			}
			catalogues[string(sight)] = items
		}
		seen[index] = items
	}

	// did reads what a user did with the titles.
	did := func(user string) ([]jellyfinItem, error) {
		var found []jellyfinItem
		take := func(item jellyfinItem) { found = append(found, item) }
		query := func(types, filter, order string) url.Values {
			values := url.Values{"userId": {user}, "includeItemTypes": {types}, "enableUserData": {"true"}}
			if filter != "" {
				values.Set("filters", filter)
			}
			if order != "" {
				values.Set("sortBy", "DatePlayed,SortName")
				values.Set("sortOrder", order+",Ascending")
			}
			return values
		}
		dated := func(item jellyfinItem) bool { return !item.UserData.LastPlayedDate.IsZero() }
		undated := func(item jellyfinItem) bool { return !dated(item) }

		// Every item with a playback date, the latest first. Playing one can leave
		// it neither played nor resumable, so no filter selects them all.
		latest := query("Movie,Episode", "", "Descending")
		pages, err := list(latest, take, func(page []jellyfinItem) bool {
			return len(page) >= jellyfinUndated && !slices.ContainsFunc(page[len(page)-jellyfinUndated:], dated)
		})
		if err != nil {
			return nil, err
		}
		// What was played again during the reading moved to the first page.
		if pages > 1 {
			if _, err := list(latest, take, func([]jellyfinItem) bool { return true }); err != nil {
				return nil, err
			}
		}
		// Played or started without a date: those come first.
		for _, filter := range []string{"IsPlayed", "IsResumable"} {
			_, err := list(query("Movie,Episode", filter, "Ascending"), take,
				func(page []jellyfinItem) bool { return !slices.ContainsFunc(page, undated) })
			if err != nil {
				return nil, err
			}
		}
		_, err = list(query("Movie,Series,Season,Episode", "IsFavorite", ""), take, nil)
		return found, err
	}

	// The first failure cancels the other readings.
	activity := make([][]jellyfinItem, len(users))
	var wait sync.WaitGroup
	var failure error
	var once sync.Once
	free := make(chan struct{}, jellyfinReaders)
	for index, user := range users {
		free <- struct{}{}
		if ctx.Err() != nil {
			break
		}
		wait.Go(func() {
			defer func() { <-free }()
			found, err := did(user.ID)
			if err != nil {
				once.Do(func() {
					failure = err
					cancel()
				})
			}
			activity[index] = found
		})
	}
	wait.Wait()
	if failure == nil {
		failure = ctx.Err()
	}
	if failure != nil {
		return nil, failure
	}

	played := false
	for index := range users {
		for _, found := range activity[index] {
			// A copy that Jellyfin leaves out of the catalogue, to merge it with
			// another, is left out here too.
			item, known := seen[index][found.ID]
			if !known {
				continue
			}
			data := found.UserData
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
			owner := item.owner()
			if owner == "" {
				continue
			}
			held := watch(owner)
			held.Favourite = held.Favourite || data.IsFavorite
			if last.After(held.Last) {
				held.Last = last
			}
			if item.Type == "Episode" && item.Season != nil && item.Number != nil {
				if season := held.Seasons[*item.Season]; last.After(season.Last) {
					season.Last = last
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
