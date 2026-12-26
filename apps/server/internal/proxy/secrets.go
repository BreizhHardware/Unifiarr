// Prowlarr keeps a masked secret only for the fields it masks itself. The
// secrets Unifiarr masks in addition, such as those of definition based
// indexers, are put back before they reach it.
package proxy

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
)

const maxProviderBody = 1 << 20

var providerPath = regexp.MustCompile(`(?i)^api/v1/indexer(/test|/\d+)?/?$`)

// unmask replaces the placeholders of an indexer about to be saved or tested
// with the values the instance holds.
func (a *API) unmask(instance config.Instance, r *http.Request) error {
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
	stored, err := a.stored(r, instance, "api/v1/indexer/"+url.PathEscape(id.String()))
	if err != nil {
		return err
	}
	for _, field := range hidden {
		if value, ok := stored[field["name"]]; ok {
			field["value"] = value
		}
	}
	// Decoded JSON can always be encoded.
	data, _ = json.Marshal(provider)
	replace(data)
	return nil
}

func hiddenFields(provider map[string]any) (hidden []map[string]any) {
	fields, _ := provider["fields"].([]any)
	for _, entry := range fields {
		if field, ok := entry.(map[string]any); ok && field["value"] == masked {
			hidden = append(hidden, field)
		}
	}
	return hidden
}

// stored reads the field values of a provider, secrets included.
func (a *API) stored(r *http.Request, instance config.Instance, target string) (map[any]any, error) {
	address := *instance.URL
	address.Path += "/" + target
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, address.String(), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-Api-Key", instance.APIKey.Reveal())
	response, err := a.client.Do(request)
	if err != nil {
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, errors.New("the stored settings cannot be read")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxProviderBody))
	if err != nil {
		return nil, err
	}
	var provider struct {
		Fields []map[string]any `json:"fields"`
	}
	if err := decode(data, &provider); err != nil {
		return nil, err
	}
	values := map[any]any{}
	for _, field := range provider.Fields {
		values[field["name"]] = field["value"]
	}
	return values, nil
}
