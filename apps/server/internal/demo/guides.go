package demo

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"maps"
	"slices"
)

// The demonstration answers in place of the download of the TRaSH Guides, with
// fictional ones.
const guidesHost = "codeload.github.com"

func guidesArchive() []byte {
	format := func(id, name string, score int) item {
		return item{"trash_id": id, "name": name, "trash_scores": item{"default": score}, "specifications": []item{{
			"name": name, "implementation": "ReleaseTitleSpecification", "negate": false, "required": true,
			"fields": item{"value": name},
		}}}
	}
	files, paths := map[string]any{}, item{}
	for _, app := range []string{"radarr", "sonarr"} {
		paths[app] = item{
			"custom_formats": []string{app + "/cf"}, "quality_profiles": []string{app + "/qp"},
			"custom_format_groups": []string{app + "/groups"}, "qualities": []string{app + "/sizes"},
			"naming": []string{app + "/naming"}, "conflicts": []string{app + "/conflicts.json"},
		}
		files[app+"/cf/multi.json"] = format("demo-multi", "Demo MULTi", 500)
		files[app+"/cf/x265.json"] = format("demo-x265", "Demo x265", -10000)
		files[app+"/cf/hdr.json"] = format("demo-hdr", "Demo HDR", 100)
		files[app+"/qp/french.json"] = item{
			"trash_id": "demo-french", "name": "[French] HD Bluray + WEB", "trash_description": "A fictional profile.",
			"upgradeAllowed": true, "cutoff": "Bluray|WEB 1080p", "minFormatScore": 0, "cutoffFormatScore": 10000,
			"language": "French",
			"items": []item{
				{"name": "Bluray|WEB 1080p", "allowed": true, "items": []string{"Bluray-1080p", "WEBDL-1080p"}},
				{"name": "SDTV", "allowed": false},
			},
			"formatItems": item{"Demo MULTi": "demo-multi"},
		}
		files[app+"/groups/optional.json"] = item{
			"trash_id": "demo-optional", "name": "[Optional] Demo", "trash_description": "Fictional extras.",
			"default": "true",
			"custom_formats": []item{
				{"trash_id": "demo-x265", "default": true},
				{"trash_id": "demo-hdr"},
			},
			"quality_profiles": item{"include": item{"[French] HD Bluray + WEB": "demo-french"}},
		}
		kind := map[string]string{"radarr": "movie", "sonarr": "series"}[app]
		files[app+"/sizes/"+kind+".json"] = item{"type": kind, "qualities": []item{
			{"quality": "SDTV", "min": 3, "preferred": 50, "max": 90},
		}}
		files[app+"/conflicts.json"] = item{"custom_formats": []item{{"demo-x265": item{}, "demo-hdr": item{}}}}
	}
	files["radarr/naming/names.json"] = item{"folder": item{"default": "{Movie CleanTitle} ({Release Year})"}}
	files["sonarr/naming/names.json"] = item{"episodes": item{"standard": item{"default": "{Series TitleYear} - S{season:00}E{episode:00}"}}}
	files["metadata.json"] = item{"json_paths": paths}

	output := &bytes.Buffer{}
	zipped := gzip.NewWriter(output)
	writer := tar.NewWriter(zipped)
	for _, name := range slices.Sorted(maps.Keys(files)) {
		// Writing what was built here in memory cannot fail.
		data, _ := json.Marshal(files[name])
		_ = writer.WriteHeader(&tar.Header{Name: "Guides-master/" + name, Size: int64(len(data)), Mode: 0o600, Typeflag: tar.TypeReg})
		_, _ = writer.Write(data)
	}
	_ = writer.Close()
	_ = zipped.Close()
	return output.Bytes()
}
