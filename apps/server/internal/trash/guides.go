// Package trash reads the TRaSH Guides (MIT, https://github.com/TRaSH-Guides/Guides)
// and compares their quality profiles with what an instance holds.
package trash

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"path"
	"slices"
	"strings"
)

// Archive is where the guides are downloaded from.
const Archive = "https://codeload.github.com/TRaSH-Guides/Guides/tar.gz/refs/heads/master"

// Bounds of what is read from the archive.
const (
	maxArchive = 64 << 20
	maxFile    = 1 << 20
)

// Specification is one condition of a custom format.
type Specification struct {
	Name           string         `json:"name"`
	Implementation string         `json:"implementation"`
	Negate         bool           `json:"negate"`
	Required       bool           `json:"required"`
	Fields         map[string]any `json:"fields"`
}

// Format is a custom format of the guides.
type Format struct {
	ID             string          `json:"trash_id"`
	Name           string          `json:"name"`
	Scores         map[string]int  `json:"trash_scores"`
	Specifications []Specification `json:"specifications"`
}

// Quality is a quality, or a group of them, of a profile.
type Quality struct {
	Name    string   `json:"name"`
	Allowed bool     `json:"allowed"`
	Items   []string `json:"items"`
}

// Profile is a quality profile of the guides.
type Profile struct {
	ID                string `json:"trash_id"`
	Name              string `json:"name"`
	Description       string `json:"trash_description"`
	ScoreSet          string `json:"trash_score_set"`
	UpgradeAllowed    bool   `json:"upgradeAllowed"`
	Cutoff            string `json:"cutoff"`
	MinFormatScore    int    `json:"minFormatScore"`
	CutoffFormatScore int    `json:"cutoffFormatScore"`
	MinUpgradeScore   int    `json:"minUpgradeFormatScore"`
	Language          string `json:"language"`
	// The best first.
	Items []Quality `json:"items"`
	// The identifiers of the formats it scores, by name.
	FormatItems map[string]string `json:"formatItems"`
}

// Score is what a profile gives to a format.
func (p Profile) Score(format Format) int {
	if score, ok := format.Scores[p.ScoreSet]; ok {
		return score
	}
	return format.Scores["default"]
}

// Group is a set of custom formats that suits some profiles.
type Group struct {
	ID          string `json:"trash_id"`
	Name        string `json:"name"`
	Description string `json:"trash_description"`
	// "true" when the guides recommend it.
	Default string `json:"default"`
	Formats []struct {
		ID       string `json:"trash_id"`
		Required bool   `json:"required"`
		Default  bool   `json:"default"`
	} `json:"custom_formats"`
	Profiles struct {
		// The identifiers of the profiles it suits, by name.
		Include map[string]string `json:"include"`
	} `json:"quality_profiles"`
}

// Sizes are the file sizes the guides advise for each quality.
type Sizes struct {
	Type      string `json:"type"`
	Qualities []struct {
		Quality   string  `json:"quality"`
		Min       float64 `json:"min"`
		Preferred float64 `json:"preferred"`
		Max       float64 `json:"max"`
	} `json:"qualities"`
}

// Guide is what the guides hold for one application.
type Guide struct {
	Profiles []Profile
	Formats  map[string]Format
	Groups   []Group
	Sizes    []Sizes
	// The naming formats the guides advise, by setting of the application then
	// by variant.
	Naming map[string]map[string]string
	// Formats that should not be scored together.
	Conflicts [][]string
}

// Read extracts the guides of each application from their archive. The folders
// are those metadata.json names.
func Read(archive io.Reader) (map[string]Guide, error) {
	zipped, err := gzip.NewReader(io.LimitReader(archive, maxArchive))
	if err != nil {
		return nil, err
	}
	files := map[string][]byte{}
	for reader := tar.NewReader(zipped); ; {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		// Everything is under one folder named after the branch.
		_, name, _ := strings.Cut(header.Name, "/")
		if header.Typeflag != tar.TypeReg || path.Ext(name) != ".json" || header.Size > maxFile {
			continue
		}
		data, err := io.ReadAll(reader)
		if err != nil {
			return nil, err
		}
		files[name] = data
	}
	var metadata struct {
		Paths map[string]struct {
			Formats   []string `json:"custom_formats"`
			Profiles  []string `json:"quality_profiles"`
			Groups    []string `json:"custom_format_groups"`
			Sizes     []string `json:"qualities"`
			Naming    []string `json:"naming"`
			Conflicts []string `json:"conflicts"`
		} `json:"json_paths"`
	}
	if err := json.Unmarshal(files["metadata.json"], &metadata); err != nil {
		return nil, errors.New("the guides have no readable metadata.json")
	}
	guides := map[string]Guide{}
	for app, paths := range metadata.Paths {
		guide := Guide{Formats: map[string]Format{}}
		for name, data := range files {
			switch folder := path.Dir(name); {
			case slices.Contains(paths.Formats, folder):
				var format Format
				if json.Unmarshal(data, &format) == nil && format.ID != "" {
					guide.Formats[format.ID] = format
				}
			case slices.Contains(paths.Profiles, folder):
				var profile Profile
				if json.Unmarshal(data, &profile) == nil && profile.ID != "" {
					guide.Profiles = append(guide.Profiles, profile)
				}
			case slices.Contains(paths.Groups, folder):
				var group Group
				if json.Unmarshal(data, &group) == nil && group.ID != "" {
					guide.Groups = append(guide.Groups, group)
				}
			case slices.Contains(paths.Sizes, folder):
				var sizes Sizes
				if json.Unmarshal(data, &sizes) == nil && sizes.Type != "" {
					guide.Sizes = append(guide.Sizes, sizes)
				}
			case slices.Contains(paths.Naming, folder):
				guide.Naming = naming(data)
			case slices.Contains(paths.Conflicts, name):
				guide.Conflicts = conflicts(data)
			}
		}
		slices.SortFunc(guide.Profiles, func(a, b Profile) int { return strings.Compare(a.Name, b.Name) })
		slices.SortFunc(guide.Groups, func(a, b Group) int { return strings.Compare(a.Name, b.Name) })
		slices.SortFunc(guide.Sizes, func(a, b Sizes) int { return strings.Compare(a.Type, b.Type) })
		guides[app] = guide
	}
	return guides, nil
}

// The setting each entry of the naming file is for.
var namingSettings = map[string]string{
	// Radarr.
	"folder": "movieFolderFormat", "file": "standardMovieFormat",
	// Sonarr.
	"season": "seasonFolderFormat", "series": "seriesFolderFormat",
	"episodes/standard": "standardEpisodeFormat", "episodes/daily": "dailyEpisodeFormat",
	"episodes/anime": "animeEpisodeFormat",
}

func naming(data []byte) map[string]map[string]string {
	var file map[string]json.RawMessage
	if json.Unmarshal(data, &file) != nil {
		return nil
	}
	found := map[string]map[string]string{}
	var walk func(prefix string, entries map[string]json.RawMessage)
	walk = func(prefix string, entries map[string]json.RawMessage) {
		for name, raw := range entries {
			var variants map[string]string
			var nested map[string]json.RawMessage
			switch setting := namingSettings[prefix+name]; {
			case setting != "" && json.Unmarshal(raw, &variants) == nil:
				found[setting] = variants
			case json.Unmarshal(raw, &nested) == nil:
				walk(prefix+name+"/", nested)
			}
		}
	}
	walk("", file)
	return found
}

func conflicts(data []byte) [][]string {
	var file struct {
		Sets []map[string]any `json:"custom_formats"`
	}
	if json.Unmarshal(data, &file) != nil {
		return nil
	}
	var found [][]string
	for _, set := range file.Sets {
		found = append(found, slices.Sorted(maps.Keys(set)))
	}
	return found
}
