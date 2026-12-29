// Package config reads the configuration file and the secrets it points to.
package config

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"

	"go.yaml.in/yaml/v3"
)

// DefaultPath is read when UNIFIARR_CONFIG is not set. It may be absent.
const DefaultPath = "/config/config.yaml"

// Type is the application behind an instance.
type Type string

// Supported instance types.
const (
	Sonarr   Type = "sonarr"
	Radarr   Type = "radarr"
	Prowlarr Type = "prowlarr"
	Bazarr   Type = "bazarr"
)

// HoldsTitles tells whether the application has a library of series or movies.
func (t Type) HoldsTitles() bool { return t == Sonarr || t == Radarr }

// Instance is one Sonarr, Radarr, Prowlarr or Bazarr server.
type Instance struct {
	// ID is stable: it identifies the instance in routes and in the database.
	ID     string
	Name   string
	Type   Type
	URL    *url.URL
	APIKey Secret
	// The instances whose subtitles a Bazarr handles.
	Sonarr string
	Radarr string
}

// Seerr is the kind of the server that holds the requests of the users.
const Seerr = "seerr"

// MediaServer is what the cleanup talks to beside the instances: where the watch
// history comes from, or Seerr.
type MediaServer struct {
	ID string
	// Seerr, or empty for Jellyfin.
	Kind   string
	URL    *url.URL
	APIKey Secret
}

// OIDC is the optional single sign-on provider.
type OIDC struct {
	Issuer       string
	ClientID     string
	ClientSecret Secret
	RedirectURL  string
	// A user needs to match one of these lists.
	AllowedUsers  []string
	AllowedGroups []string
	GroupsClaim   string
}

// Config is the content of the configuration file.
type Config struct {
	Instances    []Instance
	MediaServers []MediaServer
	// OIDC is nil when single sign-on is not configured.
	OIDC *OIDC
}

type file struct {
	Instances []struct {
		ID         string `yaml:"id"`
		Name       string `yaml:"name"`
		Type       Type   `yaml:"type"`
		URL        string `yaml:"url"`
		APIKeyEnv  string `yaml:"apiKeyEnv"`
		APIKeyFile string `yaml:"apiKeyFile"`
		Sonarr     string `yaml:"sonarr"`
		Radarr     string `yaml:"radarr"`
	} `yaml:"instances"`
	MediaServers []struct {
		ID         string `yaml:"id"`
		Type       string `yaml:"type"`
		URL        string `yaml:"url"`
		APIKeyEnv  string `yaml:"apiKeyEnv"`
		APIKeyFile string `yaml:"apiKeyFile"`
	} `yaml:"mediaServers"`
	OIDC *oidcFile `yaml:"oidc"`
}

type oidcFile struct {
	Issuer           string   `yaml:"issuer"`
	ClientID         string   `yaml:"clientId"`
	ClientSecretEnv  string   `yaml:"clientSecretEnv"`
	ClientSecretFile string   `yaml:"clientSecretFile"`
	RedirectURL      string   `yaml:"redirectUrl"`
	AllowedUsers     []string `yaml:"allowedUsers"`
	AllowedGroups    []string `yaml:"allowedGroups"`
	GroupsClaim      string   `yaml:"groupsClaim"`
}

var idPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)

// Load reads the file at path, or at DefaultPath when path is empty.
// Only the default file may be missing, which yields an empty configuration.
func Load(path string, getenv func(string) string) (*Config, error) {
	explicit := path != ""
	if !explicit {
		path = DefaultPath
	}
	content, err := os.ReadFile(path)
	if !explicit && errors.Is(err, fs.ErrNotExist) {
		return &Config{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read configuration: %w", err)
	}
	cfg, err := parse(content, getenv)
	if err != nil {
		return nil, fmt.Errorf("configuration %s: %w", path, err)
	}
	return cfg, nil
}

func parse(content []byte, getenv func(string) string) (*Config, error) {
	var raw file
	decoder := yaml.NewDecoder(bytes.NewReader(content))
	decoder.KnownFields(true)
	if err := decoder.Decode(&raw); err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}

	cfg := &Config{}
	seen := map[string]bool{}
	var problems []error
	for index, entry := range raw.Instances {
		fail := func(format string, args ...any) {
			problems = append(problems, fmt.Errorf("instances[%d] %q: "+format, append([]any{index, entry.ID}, args...)...))
		}

		if !idPattern.MatchString(entry.ID) {
			fail("id must be 1 to 40 lowercase letters, digits or dashes")
		} else if seen[entry.ID] {
			fail("id is used twice")
		}
		seen[entry.ID] = true

		name := strings.TrimSpace(entry.Name)
		if name == "" {
			fail("name is required")
		}
		switch entry.Type {
		case Sonarr, Radarr, Prowlarr:
			if entry.Sonarr != "" || entry.Radarr != "" {
				fail("sonarr and radarr are settings of bazarr")
			}
		case Bazarr:
			if entry.Sonarr == "" && entry.Radarr == "" {
				fail("set sonarr, radarr or both to the id of the instance bazarr handles")
			}
		default:
			fail("type must be sonarr, radarr, prowlarr or bazarr")
		}

		address, err := parseURL(entry.URL)
		if err != nil {
			fail("%w", err)
		}
		key, err := readSecret("apiKey", entry.APIKeyEnv, entry.APIKeyFile, getenv)
		if err != nil {
			fail("API key: %w", err)
		}

		cfg.Instances = append(cfg.Instances, Instance{
			ID: entry.ID, Name: name, Type: entry.Type, URL: address, APIKey: key,
			Sonarr: entry.Sonarr, Radarr: entry.Radarr,
		})
	}
	for _, instance := range cfg.Instances {
		for _, handled := range []struct {
			id   string
			kind Type
		}{{instance.Sonarr, Sonarr}, {instance.Radarr, Radarr}} {
			if handled.id != "" && !slices.ContainsFunc(cfg.Instances, func(other Instance) bool {
				return other.ID == handled.id && other.Type == handled.kind
			}) {
				problems = append(problems, fmt.Errorf("instance %q: %q is no %s instance", instance.ID, handled.id, handled.kind))
			}
		}
	}
	for index, entry := range raw.MediaServers {
		fail := func(format string, args ...any) {
			problems = append(problems, fmt.Errorf("mediaServers[%d] %q: "+format, append([]any{index, entry.ID}, args...)...))
		}
		if !idPattern.MatchString(entry.ID) {
			fail("id must be 1 to 40 lowercase letters, digits or dashes")
		}
		kind := ""
		switch entry.Type {
		case "jellyfin":
		case Seerr:
			kind = Seerr
		default:
			fail("type must be jellyfin or seerr")
		}
		address, err := parseURL(entry.URL)
		if err != nil {
			fail("%w", err)
		}
		key, err := readSecret("apiKey", entry.APIKeyEnv, entry.APIKeyFile, getenv)
		if err != nil {
			fail("API key: %w", err)
		}
		cfg.MediaServers = append(cfg.MediaServers, MediaServer{ID: entry.ID, Kind: kind, URL: address, APIKey: key})
	}
	if raw.OIDC != nil {
		oidc, err := parseOIDC(*raw.OIDC, getenv)
		if err != nil {
			problems = append(problems, fmt.Errorf("oidc: %w", err))
		}
		cfg.OIDC = oidc
	}
	if len(problems) > 0 {
		return nil, errors.Join(problems...)
	}
	return cfg, nil
}

func parseOIDC(raw oidcFile, getenv func(string) string) (*OIDC, error) {
	var problems []error
	for field, value := range map[string]string{"issuer": raw.Issuer, "redirectUrl": raw.RedirectURL} {
		address, err := url.Parse(value)
		if err != nil || (address.Scheme != "http" && address.Scheme != "https") || address.Host == "" {
			problems = append(problems, fmt.Errorf("%s must be an http or https address", field))
		}
	}
	if raw.ClientID == "" {
		problems = append(problems, errors.New("clientId is required"))
	}
	secret, err := readSecret("clientSecret", raw.ClientSecretEnv, raw.ClientSecretFile, getenv)
	if err != nil {
		problems = append(problems, fmt.Errorf("client secret: %w", err))
	}
	if len(raw.AllowedUsers) == 0 && len(raw.AllowedGroups) == 0 {
		problems = append(problems, errors.New("set allowedUsers or allowedGroups"))
	}
	groupsClaim := raw.GroupsClaim
	if groupsClaim == "" {
		groupsClaim = "groups"
	}
	return &OIDC{
		Issuer: raw.Issuer, ClientID: raw.ClientID, ClientSecret: secret, RedirectURL: raw.RedirectURL,
		AllowedUsers: raw.AllowedUsers, AllowedGroups: raw.AllowedGroups, GroupsClaim: groupsClaim,
	}, errors.Join(problems...)
}

// ParseURL accepts a base URL as the configuration file does.
func ParseURL(value string) (*url.URL, error) { return parseURL(value) }

// parseURL accepts a base URL, with an optional URL base path.
// Errors never quote the value, which could hold a password.
func parseURL(value string) (*url.URL, error) {
	address, err := url.Parse(value)
	if err != nil || (address.Scheme != "http" && address.Scheme != "https") || address.Host == "" {
		return nil, errors.New("url must be an http or https address")
	}
	if address.User != nil || address.RawQuery != "" || address.Fragment != "" {
		return nil, errors.New("url must not hold credentials, a query or a fragment")
	}
	address.Path = strings.TrimRight(address.Path, "/")
	address.RawPath = ""
	return address, nil
}

// readSecret reads the secret named by the fields <name>Env or <name>File.
func readSecret(name, env, path string, getenv func(string) string) (Secret, error) {
	// Errors never quote env or path: a secret pasted there by mistake would be logged.
	var value, source string
	switch {
	case env != "" && path != "":
		return "", fmt.Errorf("set %sEnv or %sFile, not both", name, name)
	case env != "":
		value, source = getenv(env), "the variable named by "+name+"Env"
	case path != "":
		content, err := os.ReadFile(path)
		if err != nil {
			var pathError *fs.PathError
			if errors.As(err, &pathError) {
				err = pathError.Err
			}
			return "", fmt.Errorf("cannot read the file named by %sFile: %w", name, err)
		}
		value, source = string(content), "the file named by "+name+"File"
	default:
		return "", fmt.Errorf("set %sEnv or %sFile", name, name)
	}
	if value = strings.TrimSpace(value); value == "" {
		return "", fmt.Errorf("%s is empty", source)
	}
	return Secret(value), nil
}
