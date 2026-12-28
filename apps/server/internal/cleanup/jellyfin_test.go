package cleanup

import (
	"cmp"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// item is what the fake Jellyfin answers.
type item = map[string]any

type played struct {
	Played, IsFavorite    bool
	PlaybackPositionTicks int64
	LastPlayedDate        *time.Time `json:",omitempty"`
}

// fake is a Jellyfin that filters, sorts and pages as the real one does.
type fake struct {
	users []item
	items []item
	// The titles hidden from a user, and what each user did.
	hidden map[string]map[string]bool
	data   map[string]map[string]played
	// What makes a request fail, and the requests answered.
	fail     func(url.Values) bool
	short    bool
	requests []url.Values
	mu       sync.Mutex
}

func (f *fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	query := r.URL.Query()
	query.Set("path", r.URL.Path)
	f.requests = append(f.requests, query)
	if r.Header.Get("Authorization") != `MediaBrowser Token="key"` || (f.fail != nil && f.fail(query)) {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	if r.URL.Path == "/Users" {
		_ = json.NewEncoder(w).Encode(f.users)
		return
	}
	user := query.Get("userId")
	did := func(i item) played { return f.data[user][i["Id"].(string)] }
	var list []item
	for _, i := range f.items {
		data := did(i)
		kept := map[string]bool{
			"": true, "IsPlayed": data.Played, "IsFavorite": data.IsFavorite,
			"IsResumable": data.PlaybackPositionTicks > 0,
		}[query.Get("filters")]
		kind := slices.Contains(strings.Split(query.Get("includeItemTypes"), ","), i["Type"].(string))
		if kept && kind && !f.hidden[user][i["Id"].(string)] {
			list = append(list, i)
		}
	}
	if query.Has("sortBy") {
		// No date sorts before any date, as in the database of Jellyfin.
		date := func(i item) time.Time {
			if last := did(i).LastPlayedDate; last != nil {
				return *last
			}
			return time.Time{}
		}
		slices.SortStableFunc(list, func(a, b item) int {
			order := cmp.Compare(date(a).Unix(), date(b).Unix())
			if strings.HasPrefix(query.Get("sortOrder"), "Descending") {
				return -order
			}
			return order
		})
	}
	total := len(list)
	if f.short {
		total++
	}
	// Two items at a time, to make the reader page.
	start, _ := strconv.Atoi(query.Get("startIndex"))
	page := []item{}
	for _, i := range list[min(start, len(list)):min(start+2, len(list))] {
		answered := item{"UserData": did(i)}
		for name, value := range i {
			answered[name] = value
		}
		page = append(page, answered)
	}
	_ = json.NewEncoder(w).Encode(item{"Items": page, "TotalRecordCount": total})
}

func (f *fake) read(t *testing.T) (History, error) {
	server := httptest.NewServer(f)
	defer server.Close()
	address, _ := url.Parse(server.URL)
	f.requests = nil
	return Jellyfin(t.Context(), server.Client(), address, "key", now)
}

// catalogueReads counts the readings of the whole catalogue.
func (f *fake) catalogueReads() int {
	count := 0
	for _, query := range f.requests {
		if query.Get("enableUserData") == "false" && query.Get("startIndex") == "0" {
			count++
		}
	}
	return count
}

func movie(id, tmdb string) item {
	return item{"Id": id, "Type": "Movie", "ProviderIds": item{"Tmdb": tmdb}}
}

func episode(id, series string, number int) item {
	return item{"Id": id, "Type": "Episode", "SeriesId": series, "ParentIndexNumber": 1, "IndexNumber": number}
}

func library() *fake {
	date := func(days int) *time.Time { d := ago(days); return &d }
	return &fake{
		users: []item{{"Id": "a"}, {"Id": "b"}},
		items: []item{
			movie("m1", "1"), movie("m2", "2"), movie("m3", "3"), movie("m4", "4"), movie("m5", "5"),
			{"Id": "s", "Type": "Series", "ProviderIds": item{"Tvdb": "9"}},
			{"Id": "s1", "Type": "Season", "SeriesId": "s"},
			{"Id": "f", "Type": "Series", "ProviderIds": item{"Tvdb": "8"}},
			{"Id": "g", "Type": "Series", "ProviderIds": item{"Tvdb": "7"}},
			{"Id": "g1", "Type": "Season", "SeriesId": "g"},
			episode("e1", "s", 1), episode("e2", "s", 2), episode("e3", "s", 3),
			{"Id": "lost", "Type": "Episode"},
		},
		data: map[string]map[string]played{
			"a": {
				"m1": {Played: true, LastPlayedDate: date(300)},
				// Stopped at once: a date, but neither played nor resumable.
				"m2": {LastPlayedDate: date(3)},
				"m3": {Played: true},
				"e1": {Played: true, LastPlayedDate: date(200)},
				"e2": {Played: true, LastPlayedDate: date(150)},
				"f":  {IsFavorite: true},
			},
			"b": {
				"m1": {Played: true, LastPlayedDate: date(10)},
				"m4": {PlaybackPositionTicks: 5},
				"e3": {LastPlayedDate: date(2)},
				"g1": {IsFavorite: true},
			},
		},
	}
}

func TestJellyfin(t *testing.T) {
	f := library()
	history, err := f.read(t)
	if err != nil {
		t.Fatal(err)
	}
	for tmdb, last := range map[string]time.Time{"1": ago(10), "2": ago(3), "3": now, "4": now, "5": {}} {
		if got := history["movie:tmdb:"+tmdb]; got == nil || !got.Last.Equal(last) {
			t.Errorf("movie %s: %+v, want %v", tmdb, got, last)
		}
	}
	show := history["series:tvdb:9"]
	if show.Favourite || !show.Last.Equal(ago(2)) || !show.Seasons[1].Last.Equal(ago(2)) || len(show.Seasons[1].Episodes) != 3 {
		t.Errorf("%+v %+v", show, show.Seasons[1])
	}
	// Hearted as a series, and as a season.
	if !history["series:tvdb:8"].Favourite || !history["series:tvdb:7"].Favourite {
		t.Error("favourites are lost")
	}
	if reads := f.catalogueReads(); reads != 1 {
		t.Error("the catalogue was read", reads, "times")
	}
}

func TestJellyfinReadsWhatEachUserSees(t *testing.T) {
	f := library()
	f.users = []item{{"Id": "a"}, {"Id": "b", "Policy": item{"BlockedTags": []string{"adult"}}}}
	f.hidden = map[string]map[string]bool{"a": {"e3": true}}
	history, err := f.read(t)
	if err != nil {
		t.Fatal(err)
	}
	if reads := f.catalogueReads(); reads != 2 {
		t.Error("the catalogue was read", reads, "times")
	}
	if got := history["series:tvdb:9"]; len(got.Seasons[1].Episodes) != 3 || !got.Last.Equal(ago(2)) {
		t.Errorf("%+v", got)
	}
}

func TestJellyfinNeedsEveryPage(t *testing.T) {
	whole := library()
	if _, err := whole.read(t); err != nil {
		t.Fatal(err)
	}
	// Each request fails in turn.
	for broken := range whole.requests {
		f := library()
		f.fail = func(url.Values) bool { return len(f.requests) == broken+1 }
		if _, err := f.read(t); err == nil {
			t.Error("read despite", whole.requests[broken])
		}
	}
	f := library()
	f.short = true
	if _, err := f.read(t); err == nil {
		t.Error("read an incomplete list")
	}
}

func TestJellyfinWithoutHistory(t *testing.T) {
	// An empty series that Jellyfin calls played is no playback.
	f := &fake{
		users: []item{{"Id": "a"}},
		items: []item{{"Id": "s", "Type": "Series", "ProviderIds": item{"Tvdb": "9"}}},
		data:  map[string]map[string]played{"a": {"s": {Played: true, IsFavorite: true}}},
	}
	if _, err := f.read(t); !errors.Is(err, ErrNoHistory) {
		t.Error(err)
	}
}
