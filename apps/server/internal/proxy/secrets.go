// The applications keep a masked secret only for the fields they mask
// themselves. The secrets Unifiarr masks in addition, such as those of
// definition based indexers, are put back before they reach them.
package proxy

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const maxProviderBody = 1 << 20

// The routes that save or test a provider. The first group is its resource.
var providerPath = regexp.MustCompile(`(?i)^(api/v[135]/(?:indexer|indexerproxy|downloadclient|notification|connection|importlist|applications|metadata))(?:/test|/\d+)?/?$`)

// unmask replaces the placeholders of a provider about to be saved or tested
// with the values the instance holds.
func (a *API) unmask(instance config.Instance, resource string, r *http.Request) error {
	data, err := io.ReadAll(io.LimitReader(r.Body, maxProviderBody))
	if err != nil {
		return err
	}
	replace := func(data []byte) {
		r.Body = io.NopCloser(bytes.NewReader(data))
		r.ContentLength = int64(len(data))
	}
	replace(data)
	var provider map[string]any
	if decode(data, &provider) != nil {
		return nil
	}
	hidden := hiddenFields(provider)
	id, _ := provider["id"].(json.Number)
	// A new provider has nothing stored.
	if len(hidden) == 0 || id == "" || id == "0" {
		return nil
	}
	stored, err := a.stored(r, instance, resource+"/"+url.PathEscape(id.String()))
	if err != nil {
		return err
	}
	for _, field := range hidden {
		// Only what still reads as it was shown is put back: an edited value is kept.
		value, ok := stored[field["name"]]
		if !ok {
			continue
		}
		if text, isText := value.(string); field["value"] == masked || (isText && a.masker.text(text) == field["value"]) {
			field["value"] = value
		}
	}
	// Decoded JSON can always be encoded.
	data, _ = json.Marshal(provider)
	replace(data)
	return nil
}

// The general settings hold their secrets as plain properties.
var generalPath = regexp.MustCompile(`(?i)^(api/(?:v[13]/config/host|v5/settings/general))(?:/\d+)?/?$`)

// restoreGeneral puts back the secrets of general settings about to be saved.
// The applications would otherwise keep the placeholder, API key included.
func (a *API) restoreGeneral(instance config.Instance, resource string, r *http.Request) error {
	data, err := io.ReadAll(io.LimitReader(r.Body, maxProviderBody))
	if err != nil {
		return err
	}
	var settings map[string]any
	if err := decode(data, &settings); err != nil {
		return err
	}
	var stored map[string]any
	if err := a.read(r.Context(), instance, resource, &stored); err != nil {
		return err
	}
	for name, value := range settings {
		if value == masked {
			settings[name] = stored[name]
		}
	}
	// Decoded JSON can always be encoded.
	data, _ = json.Marshal(settings)
	r.Body = io.NopCloser(bytes.NewReader(data))
	r.ContentLength = int64(len(data))
	return nil
}

// read decodes one resource of an instance.
func (a *API) read(ctx context.Context, instance config.Instance, target string, into any) error {
	address := *instance.URL
	address.Path += "/" + target
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address.String(), nil)
	if err != nil {
		return err
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	response, err := a.client.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return errors.New("the stored settings cannot be read")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxProviderBody))
	if err != nil {
		return err
	}
	return decode(data, into)
}

// hiddenFields are the settings holding a placeholder, alone or within an address.
func hiddenFields(provider map[string]any) (hidden []map[string]any) {
	fields, _ := provider["fields"].([]any)
	for _, entry := range fields {
		if field, ok := entry.(map[string]any); ok {
			if text, isText := field["value"].(string); isText && strings.Contains(text, masked) {
				hidden = append(hidden, field)
			}
		}
	}
	return hidden
}

// stored reads the field values of a provider, secrets included.
func (a *API) stored(r *http.Request, instance config.Instance, target string) (map[any]any, error) {
	var provider struct {
		Fields []map[string]any `json:"fields"`
	}
	if err := a.read(r.Context(), instance, target, &provider); err != nil {
		return nil, err
	}
	values := map[any]any{}
	for _, field := range provider.Fields {
		values[field["name"]] = field["value"]
	}
	return values, nil
}
