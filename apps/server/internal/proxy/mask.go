package proxy

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
)

// masked is the value Sonarr, Radarr and Prowlarr use for hidden secrets: they
// keep the stored one when it is written back.
const masked = "********"

// Shorter keys could match ordinary words.
const minKeyLength = 8

var (
	// Names of JSON properties, or of provider settings, that hold a secret.
	secretNames = map[string]bool{
		"apikey": true, "password": true, "passwordconfirmation": true, "passkey": true,
		"proxypassword": true, "sslcertpassword": true, "oidcclientsecret": true,
		"accesstoken": true, "refreshtoken": true, "cookie": true,
	}
	secretParameter = regexp.MustCompile(`(?i)((?:apikey|api_key|passkey|torrent_pass|access_token)=)[^&\s"'<>\\]+`)
)

// masker removes secrets from what the instances answer.
type masker struct {
	keys []string
}

func (m masker) text(value string) string {
	for _, key := range m.keys {
		if len(key) >= minKeyLength {
			value = strings.ReplaceAll(value, key, masked)
		}
	}
	return secretParameter.ReplaceAllString(value, "${1}"+masked)
}

// json masks a document. What is not valid JSON is masked as text.
func (m masker) json(data []byte) []byte {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var document any
	if err := decoder.Decode(&document); err != nil || decoder.More() {
		return []byte(m.text(string(data)))
	}
	var output bytes.Buffer
	encoder := json.NewEncoder(&output)
	encoder.SetEscapeHTML(false)
	// Decoded JSON can always be encoded.
	_ = encoder.Encode(m.value(document))
	return output.Bytes()
}

func (m masker) value(document any) any {
	switch node := document.(type) {
	case string:
		return m.text(node)
	case []any:
		for index, item := range node {
			node[index] = m.value(item)
		}
	case map[string]any:
		for name, item := range node {
			if text, ok := item.(string); ok && text != "" && secretNames[strings.ToLower(name)] {
				node[name] = masked
				continue
			}
			node[name] = m.value(item)
		}
		// Provider settings are {name, value, privacy} objects.
		name, _ := node["name"].(string)
		privacy, _ := node["privacy"].(string)
		privacy = strings.ToLower(privacy)
		// Definition based indexers of Prowlarr only give the type of a field.
		kind, _ := node["type"].(string)
		if value, ok := node["value"]; ok && value != nil && value != "" &&
			(privacy == "password" || privacy == "apikey" || kind == "password" || secretNames[strings.ToLower(name)]) {
			node["value"] = masked
		}
	}
	return document
}
