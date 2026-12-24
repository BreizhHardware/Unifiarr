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
)

// Instance is one Sonarr, Radarr or Prowlarr server.
type Instance struct {
	// ID is stable: it identifies the instance in routes and in the database.
	ID     string
	Name   string
	Type   Type
	URL    *url.URL
	APIKey Secret
}

// Config is the content of the configuration file.
type Config struct {
	Instances []Instance
}

type file struct {
	Instances []struct {
		ID         string `yaml:"id"`
		Name       string `yaml:"name"`
		Type       Type   `yaml:"type"`
		URL        string `yaml:"url"`
		APIKeyEnv  string `yaml:"apiKeyEnv"`
		APIKeyFile string `yaml:"apiKeyFile"`
	} `yaml:"instances"`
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
		default:
			fail("type must be sonarr, radarr or prowlarr")
		}

		address, err := parseURL(entry.URL)
		if err != nil {
			fail("%w", err)
		}
		key, err := readSecret(entry.APIKeyEnv, entry.APIKeyFile, getenv)
		if err != nil {
			fail("API key: %w", err)
		}

		cfg.Instances = append(cfg.Instances, Instance{
			ID: entry.ID, Name: name, Type: entry.Type, URL: address, APIKey: key,
		})
	}
	if len(problems) > 0 {
		return nil, errors.Join(problems...)
	}
	return cfg, nil
}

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

func readSecret(env, path string, getenv func(string) string) (Secret, error) {
	// Errors never quote env or path: a key pasted there by mistake would be logged.
	var value, source string
	switch {
	case env != "" && path != "":
		return "", errors.New("set apiKeyEnv or apiKeyFile, not both")
	case env != "":
		value, source = getenv(env), "the variable named by apiKeyEnv"
	case path != "":
		content, err := os.ReadFile(path)
		if err != nil {
			var pathError *fs.PathError
			if errors.As(err, &pathError) {
				err = pathError.Err
			}
			return "", fmt.Errorf("cannot read the file named by apiKeyFile: %w", err)
		}
		value, source = string(content), "the file named by apiKeyFile"
	default:
		return "", errors.New("set apiKeyEnv or apiKeyFile")
	}
	if value = strings.TrimSpace(value); value == "" {
		return "", fmt.Errorf("%s is empty", source)
	}
	return Secret(value), nil
}
