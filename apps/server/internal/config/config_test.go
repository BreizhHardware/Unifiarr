package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func env(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

func TestLoad(t *testing.T) {
	keyFile := write(t, "from-file\n")
	path := write(t, `
instances:
  - id: sonarr
    name: Sonarr
    type: sonarr
    url: http://sonarr:8989/
    apiKeyEnv: SONARR_KEY
  - id: radarr-4k
    name: Radarr 4K
    type: radarr
    url: https://example.test/radarr/
    apiKeyFile: `+keyFile+`
`)

	cfg, err := Load(path, env(map[string]string{"SONARR_KEY": "from-env"}))
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.Instances) != 2 {
		t.Fatalf("got %d instances", len(cfg.Instances))
	}
	first, second := cfg.Instances[0], cfg.Instances[1]
	if first.URL.String() != "http://sonarr:8989" || first.APIKey.Reveal() != "from-env" {
		t.Errorf("first instance: %s %q", first.URL, first.APIKey.Reveal())
	}
	if second.URL.Path != "/radarr" || second.APIKey.Reveal() != "from-file" {
		t.Errorf("second instance: %s %q", second.URL, second.APIKey.Reveal())
	}

	encoded, err := json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	for _, text := range []string{string(encoded), fmt.Sprintf("%v %+v %#v %s", first, first, first, first.APIKey)} {
		if strings.Contains(text, "from-env") {
			t.Errorf("the API key leaks: %s", text)
		}
	}
}

func TestLoadRejects(t *testing.T) {
	const valid = "instances:\n  - {id: a, name: A, type: sonarr, url: 'http://a', apiKeyEnv: KEY}\n"

	for name, tc := range map[string]struct{ content, want string }{
		"unknown field": {"instance: []\n", "field instance not found"},
		"bad id":        {strings.Replace(valid, "id: a", "id: 'A b'", 1), "id must be"},
		"duplicate id":  {valid + strings.TrimPrefix(valid, "instances:\n"), "used twice"},
		"no name":       {strings.Replace(valid, "name: A", "name: ' '", 1), "name is required"},
		"bad type":      {strings.Replace(valid, "sonarr", "lidarr", 1), "type must be"},
		"bad scheme":    {strings.Replace(valid, "http://a", "ftp://a", 1), "http or https"},
		"credentials":   {strings.Replace(valid, "http://a", "http://u:hunter2@a", 1), "must not hold credentials"},
		"no key":        {strings.Replace(valid, ", apiKeyEnv: KEY", "", 1), "set apiKeyEnv or apiKeyFile"},
		"two keys":      {strings.Replace(valid, "apiKeyEnv: KEY", "apiKeyEnv: KEY, apiKeyFile: /x", 1), "not both"},
		"empty key":     {strings.Replace(valid, "apiKeyEnv: KEY", "apiKeyEnv: hunter2", 1), "the variable named by apiKeyEnv is empty"},
		"missing file":  {strings.Replace(valid, "apiKeyEnv: KEY", "apiKeyFile: /does/not/hunter2", 1), "no such file"},
		"inline key":    {strings.Replace(valid, "apiKeyEnv: KEY", "apiKey: abc", 1), "field apiKey not found"},
	} {
		_, err := Load(write(t, tc.content), env(map[string]string{"KEY": "k"}))
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v, want %q", name, err, tc.want)
		} else if strings.Contains(err.Error(), "hunter2") {
			t.Errorf("%s: a secret leaks: %v", name, err)
		}
	}
}

func TestLoadMissingAndEmptyFiles(t *testing.T) {
	if _, err := Load("/does/not/exist", env(nil)); err == nil {
		t.Error("an explicit missing file must fail")
	}
	cfg, err := Load("", env(nil))
	if err != nil || len(cfg.Instances) != 0 {
		t.Errorf("default file: %v %v", cfg, err)
	}
	cfg, err = Load(write(t, ""), env(nil))
	if err != nil || len(cfg.Instances) != 0 {
		t.Errorf("empty file: %v %v", cfg, err)
	}
}

func TestLoadOIDC(t *testing.T) {
	const valid = `
oidc:
  issuer: https://auth.test
  clientId: unifiarr
  clientSecretEnv: SECRET
  redirectUrl: https://unifiarr.test/api/auth/oidc/callback
  allowedGroups: [media]
`
	cfg, err := Load(write(t, valid), env(map[string]string{"SECRET": "s3cret"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.OIDC.ClientSecret.Reveal() != "s3cret" || cfg.OIDC.GroupsClaim != "groups" {
		t.Errorf("%+v", cfg.OIDC)
	}
	custom, err := Load(write(t, valid+"  groupsClaim: roles\n"), env(map[string]string{"SECRET": "s"}))
	if err != nil || custom.OIDC.GroupsClaim != "roles" {
		t.Errorf("%v %v", custom, err)
	}

	_, err = Load(write(t, "oidc: {issuer: nope}\n"), env(nil))
	for _, want := range []string{"issuer must be", "redirectUrl must be", "clientId is required", "set clientSecretEnv or clientSecretFile", "allowedUsers or allowedGroups"} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("missing %q in %v", want, err)
		}
	}
}

func TestBazarrNamesTheInstancesItHandles(t *testing.T) {
	getenv := func(string) string { return "key" }
	declare := func(extra string) string {
		return "instances:\n  - {id: s, name: S, type: sonarr, url: http://s, apiKeyEnv: K}\n" +
			"  - {id: b, name: B, type: bazarr, url: http://b, apiKeyEnv: K" + extra + "}\n"
	}
	cfg, err := parse([]byte(declare(", sonarr: s")), getenv)
	if err != nil || cfg.Instances[1].Sonarr != "s" || cfg.Instances[1].Type.HoldsTitles() || !cfg.Instances[0].Type.HoldsTitles() {
		t.Fatal(err, cfg)
	}
	for _, extra := range []string{"", ", radarr: s", ", sonarr: absent"} {
		if _, err := parse([]byte(declare(extra)), getenv); err == nil {
			t.Error("accepted", extra)
		}
	}
	other := "instances:\n  - {id: s, name: S, type: sonarr, url: http://s, apiKeyEnv: K, radarr: s}\n"
	if _, err := parse([]byte(other), getenv); err == nil {
		t.Error("accepted a sonarr handling radarr")
	}
}

func TestMediaServers(t *testing.T) {
	getenv := func(string) string { return "key" }
	cfg, err := parse([]byte("mediaServers:\n  - {id: j, type: jellyfin, url: http://j, apiKeyEnv: K}\n"), getenv)
	if err != nil || len(cfg.MediaServers) != 1 {
		t.Fatal(err)
	}
	if _, err := parse([]byte("mediaServers:\n  - {id: J, type: plex, url: nope}\n"), getenv); err == nil {
		t.Error("accepted")
	}
}
