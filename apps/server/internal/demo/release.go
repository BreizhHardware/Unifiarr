package demo

import "net/http"

// search answers with what a fictional indexer offers. The identifier of one
// release is a link that carries a key, as some indexers do.
func search(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		answer(w, http.StatusOK, item{})
		return
	}
	release := func(guid, title, quality string, age int, allowed bool, rejections []string) item {
		return item{
			"guid": guid, "indexerId": 1, "indexer": "Demo Indexer", "title": title,
			"size": 1_500_000_000, "age": age, "protocol": "torrent", "seeders": 12, "leechers": 3,
			"quality":   item{"quality": item{"name": quality}},
			"languages": []item{{"name": "English"}}, "customFormatScore": 0,
			"downloadAllowed": allowed, "rejections": rejections,
			"downloadUrl": "https://prowlarr.demo.invalid/1/download?link=demo",
			"magnetUrl":   "magnet:?xt=urn:btih:0000000000000000000000000000000000000000",
			"categories":  []item{{"id": 5040, "name": "TV/HD"}},
		}
	}
	answer(w, http.StatusOK, []item{
		release("https://indexer.demo.invalid/details?id=1&apikey=demo-indexer-key-not-a-secret",
			"Demo.Release.1080p.WEB-DL", "WEBDL-1080p", 2, true, []string{}),
		release("demo-release-2", "Demo.Release.480p.HDTV", "SDTV", 40, true, []string{"Quality is not wanted"}),
		release("demo-release-3", "Unrecognised.Release", "Unknown", 400, false, []string{"Unknown title"}),
	})
}
