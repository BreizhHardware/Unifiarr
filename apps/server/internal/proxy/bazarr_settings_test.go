package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
)

type recorded struct {
	next http.RoundTripper
	form url.Values
}

func (r *recorded) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.Method == http.MethodPost {
		data, _ := io.ReadAll(request.Body)
		r.form, _ = url.ParseQuery(string(data))
		request.Body = io.NopCloser(strings.NewReader(string(data)))
	}
	return r.next.RoundTrip(request)
}

func TestBazarrSettings(t *testing.T) {
	faults := &faulty{next: demo.New(), fail: map[string]int{}}
	sent := &recorded{next: faults}
	api := New(demo.Instances(), NewMonitor(demo.Instances()), nil, sent)
	send := func(method, id, body string, status int, want ...string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		api.ServeHTTP(recorder, httptest.NewRequest(method, "/api/bazarr/"+id+"/settings", strings.NewReader(body)))
		text := recorder.Body.String()
		if recorder.Code != status {
			t.Errorf("%s %s %s = %d %s", method, id, body, recorder.Code, text)
		}
		for _, part := range want {
			if !strings.Contains(text, part) {
				t.Errorf("%s %s lacks %s: %s", method, id, part, text)
			}
		}
		if strings.Contains(text, "demo-subtitle-secret") || strings.Contains(text, "never-relayed") {
			t.Errorf("a secret was relayed: %s", text)
		}
	}

	send("GET", "bazarr", "", 200, `"password":"********"`, `"username":"demo"`,
		`"series":{"enabled":true,"profile":1}`, `"movies":{"enabled":false,"profile":null}`)

	send("POST", "bazarr", `{"languages":["en","fr"],"enabledProviders":[],`+
		`"series":{"enabled":true,"profile":2},"movies":{"enabled":false,"profile":null},`+
		`"profiles":[{"profileId":2,"name":"G","items":[],"groups":[{"id":1}]},{"profileId":1,"items":[]}],`+
		`"values":{"opensubtitlescom":{"username":"me","password":"********","use_hash":false},`+
		`"legendasdivx":{"skip_wrong_fps":true},"titlovi":{"password":"new"}}}`, 204)
	for name, want := range map[string]string{
		"languages-enabled":                      "en,fr",
		"settings-general-enabled_providers":     "",
		"settings-general-serie_default_profile": "2",
		"settings-general-movie_default_profile": "",
		"settings-opensubtitlescom-username":     "me",
		"settings-opensubtitlescom-use_hash":     "false",
		"settings-titlovi-password":              "new",
	} {
		if got := strings.Join(sent.form[name], ","); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if sent.form.Has("settings-opensubtitlescom-password") {
		t.Error("the placeholder was saved as a password")
	}
	if profiles := sent.form.Get("languages-profiles"); !strings.Contains(profiles, `"items":{"groups":[{"id":1}]}`) {
		t.Error(profiles)
	}
	for _, provider := range subtitleProviders {
		for _, input := range provider.Inputs {
			if input.Type == "chips" {
				send("POST", "bazarr", `{"values":{"`+provider.Key+`":{"`+input.Key+`":["a","b"]}}}`, 204)
			}
		}
	}

	for _, body := range []string{
		`{`, `{"enabledProviders":["nope"]}`, `{"values":{"nope":{}}}`, `{"values":{"titlovi":{"nope":1}}}`,
	} {
		send("POST", "bazarr", body, 400, "invalid_request")
	}
	send("GET", "radarr", "", 404)
	send("POST", "radarr", `{}`, 404)
	faults.fail = map[string]int{"POST /api/system/settings": 406}
	send("POST", "bazarr", `{}`, 502, "upstream_failed")
	for _, path := range []string{"settings", "languages", "languages/profiles"} {
		faults.fail = map[string]int{"GET /api/system/" + path: 500}
		send("GET", "bazarr", "", 502)
		send("POST", "bazarr", `{}`, 502)
	}
}
