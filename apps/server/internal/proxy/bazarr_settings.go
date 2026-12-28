package proxy

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

// The subtitle providers and their settings, taken from
// frontend/src/pages/Settings/Providers/list.tsx of Bazarr.
// Bazarr is Copyright (c) morpheus65535 and contributors, GPL-3.0.
//
//go:embed bazarr_providers.json
var bazarrProviderList []byte

type providerInput struct {
	Type         string `json:"type"`
	Key          string `json:"key"`
	Name         string `json:"name,omitempty"`
	Description  string `json:"description,omitempty"`
	DefaultValue any    `json:"defaultValue,omitempty"`
	Options      []struct {
		Label string `json:"label"`
		Value string `json:"value"`
	} `json:"options,omitempty"`
}

type subtitleProvider struct {
	Key         string          `json:"key"`
	Name        string          `json:"name,omitempty"`
	Description string          `json:"description,omitempty"`
	Inputs      []providerInput `json:"inputs"`
}

var subtitleProviders = func() []subtitleProvider {
	var providers []subtitleProvider
	if err := json.Unmarshal(bazarrProviderList, &providers); err != nil {
		panic(err)
	}
	return providers
}()

// hidden stands for a secret that is set.
const hidden = "********"

var secretInput = regexp.MustCompile(`password|token|cookie|api_key|passkey|secret`)

func (i providerInput) secret() bool { return i.Type == "password" || secretInput.MatchString(i.Key) }

type bazarrDefault struct {
	Enabled bool `json:"enabled"`
	Profile *int `json:"profile"`
}

// bazarrSettings is the part of the settings of Bazarr that Unifiarr changes.
// The rest, which holds other secrets, never leaves the server.
type bazarrSettings struct {
	Languages        []map[string]any          `json:"languages"`
	Profiles         []map[string]any          `json:"profiles"`
	Series           bazarrDefault             `json:"series"`
	Movies           bazarrDefault             `json:"movies"`
	EnabledProviders []string                  `json:"enabledProviders"`
	Providers        []subtitleProvider        `json:"providers"`
	Values           map[string]map[string]any `json:"values"`
}

// bazarrChange is what to save: what is absent stays as it is.
type bazarrChange struct {
	Languages        []string                  `json:"languages"`
	Profiles         []map[string]any          `json:"profiles"`
	Series           *bazarrDefault            `json:"series"`
	Movies           *bazarrDefault            `json:"movies"`
	EnabledProviders []string                  `json:"enabledProviders"`
	Values           map[string]map[string]any `json:"values"`
}

func (a *API) bazarrSettingsRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/bazarr/{id}/settings", a.readBazarrSettings)
	mux.HandleFunc("POST /api/bazarr/{id}/settings", a.saveBazarrSettings)
}

func (a *API) bazarr(w http.ResponseWriter, r *http.Request) (config.Instance, bool) {
	instance, found := a.find(r.PathValue("id"))
	if !found || instance.Type != config.Bazarr {
		writeError(w, http.StatusNotFound, "not_found")
		return instance, false
	}
	return instance, true
}

func (a *API) bazarrSettingsOf(ctx context.Context, instance config.Instance) (bazarrSettings, error) {
	result := bazarrSettings{Providers: subtitleProviders, Values: map[string]map[string]any{}}
	var settings map[string]json.RawMessage
	err := a.get(ctx, instance, &settings, "api", "system", "settings")
	if err == nil {
		err = a.get(ctx, instance, &result.Languages, "api", "system", "languages")
	}
	if err == nil {
		err = a.get(ctx, instance, &result.Profiles, "api", "system", "languages", "profiles")
	}
	if err != nil {
		return result, err
	}
	var general struct {
		Providers    []string `json:"enabled_providers"`
		SerieEnabled bool     `json:"serie_default_enabled"`
		SerieProfile any      `json:"serie_default_profile"`
		MovieEnabled bool     `json:"movie_default_enabled"`
		MovieProfile any      `json:"movie_default_profile"`
	}
	if err := json.Unmarshal(settings["general"], &general); err != nil {
		return result, errUnexpected
	}
	// Bazarr writes "no profile" as an empty string.
	profile := func(value any) *int {
		number, ok := value.(float64)
		if !ok {
			return nil
		}
		id := int(number)
		return &id
	}
	result.Series = bazarrDefault{general.SerieEnabled, profile(general.SerieProfile)}
	result.Movies = bazarrDefault{general.MovieEnabled, profile(general.MovieProfile)}
	result.EnabledProviders = append([]string{}, general.Providers...)
	for _, provider := range subtitleProviders {
		var section map[string]any
		if json.Unmarshal(settings[provider.Key], &section) != nil {
			continue
		}
		values := map[string]any{}
		for _, input := range provider.Inputs {
			value, found := section[input.Key]
			if !found {
				continue
			}
			if input.secret() && value != "" && value != nil {
				value = hidden
			}
			values[input.Key] = value
		}
		result.Values[provider.Key] = values
	}
	return result, nil
}

func (a *API) readBazarrSettings(w http.ResponseWriter, r *http.Request) {
	instance, found := a.bazarr(w, r)
	if !found {
		return
	}
	settings, err := a.bazarrSettingsOf(r.Context(), instance)
	if err != nil {
		a.failed(w, instance, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

// form writes a change as the settings form of Bazarr does.
func (c bazarrChange) form(enabled []string) (url.Values, bool) {
	form := url.Values{}
	// An empty list is sent as one empty value.
	list := func(name string, values []string) {
		if len(values) == 0 {
			values = []string{""}
		}
		form[name] = values
	}
	if len(c.Languages) > 0 {
		list("languages-enabled", c.Languages)
	}
	if c.Profiles != nil {
		sent := make([]map[string]any, len(c.Profiles))
		for index, profile := range c.Profiles {
			sent[index] = maps.Clone(profile)
			// An enhanced profile is sent as its groups.
			if groups, found := profile["groups"]; found {
				sent[index]["items"] = map[string]any{"groups": groups}
				delete(sent[index], "groups")
			}
		}
		data, err := json.Marshal(sent)
		if err != nil {
			return nil, false
		}
		form.Set("languages-profiles", string(data))
	}
	for name, value := range map[string]*bazarrDefault{"serie": c.Series, "movie": c.Movies} {
		if value == nil {
			continue
		}
		form.Set("settings-general-"+name+"_default_enabled", fmt.Sprint(value.Enabled))
		profile := ""
		if value.Profile != nil {
			profile = fmt.Sprint(*value.Profile)
		}
		form.Set("settings-general-"+name+"_default_profile", profile)
	}
	if c.EnabledProviders != nil {
		for _, key := range c.EnabledProviders {
			known := slices.ContainsFunc(subtitleProviders, func(p subtitleProvider) bool { return p.Key == key })
			if !known && !slices.Contains(enabled, key) {
				return nil, false
			}
		}
		list("settings-general-enabled_providers", c.EnabledProviders)
	}
	for key, values := range c.Values {
		index := slices.IndexFunc(subtitleProviders, func(p subtitleProvider) bool { return p.Key == key })
		if index < 0 {
			return nil, false
		}
		for field, value := range values {
			inputs := subtitleProviders[index].Inputs
			position := slices.IndexFunc(inputs, func(i providerInput) bool { return i.Key == field })
			if position < 0 {
				return nil, false
			}
			name := "settings-" + key + "-" + field
			switch typed := value.(type) {
			case []any:
				items := []string{}
				for _, item := range typed {
					items = append(items, fmt.Sprint(item))
				}
				list(name, items)
			default:
				// A secret sent back as it was read is left alone.
				if typed != hidden {
					form.Set(name, fmt.Sprint(typed))
				}
			}
		}
	}
	return form, true
}

func (a *API) saveBazarrSettings(w http.ResponseWriter, r *http.Request) {
	instance, found := a.bazarr(w, r)
	if !found {
		return
	}
	var change bazarrChange
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&change) != nil {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	current, err := a.bazarrSettingsOf(r.Context(), instance)
	if err != nil {
		a.failed(w, instance, err)
		return
	}
	form, valid := change.form(current.EnabledProviders)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	address := instance.URL.JoinPath("api", "system", "settings")
	request, err := http.NewRequestWithContext(r.Context(), http.MethodPost, address.String(),
		strings.NewReader(form.Encode()))
	if err != nil {
		internalError(w, err)
		return
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := a.client.Do(request)
	if err != nil {
		a.failed(w, instance, errUnreachable)
		return
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode >= http.StatusMultipleChoices {
		// Its explanation may quote what was sent, secrets included: it is not relayed.
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, maxBody))
		slog.Warn("bazarr refused settings", "instance", instance.ID, "status", response.StatusCode)
		writeError(w, http.StatusBadGateway, "upstream_failed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
