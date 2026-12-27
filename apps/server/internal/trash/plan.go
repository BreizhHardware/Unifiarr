package trash

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Object is a resource of an instance, kept whole so that nothing it holds is lost.
type Object = map[string]any

// What applying a profile would do to an item.
const (
	Create    = "create"
	Update    = "update"
	Unchanged = "unchanged"
)

// Options are the choices of the user for one profile. They survive synchronisations.
type Options struct {
	// The formats added to those of the profile. Nil means what the guides advise.
	Formats []string `json:"formats"`
	// Scores chosen instead of those of the guides, by format.
	Scores map[string]int `json:"scores"`
	// The kind of quality sizes to apply, or nothing to leave them.
	Sizes string `json:"sizes"`
	// The naming variant to apply to each setting; settings left out are kept.
	Naming map[string]string `json:"naming"`
}

// State is what an instance holds.
type State struct {
	Formats  []Object
	Profiles []Object
	// What a new quality profile starts from.
	Schema      Object
	Languages   []Object
	Definitions []Object
	Naming      Object
	// The kinds of conditions the instance knows.
	Conditions []Object
	// The identifiers of what Unifiarr applied before.
	ManagedFormats map[string]int
	ManagedProfile int
	// Sonarr v5 keeps the sizes in the profiles.
	V5 bool
}

// FormatChange is one custom format of a profile and what would happen to it.
type FormatChange struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Action  string `json:"action"`
	Managed bool   `json:"managed"`
	// The score on the instance, when the profile there has one.
	Current *int `json:"current"`
	Score   int  `json:"score"`
	Guide   int  `json:"guideScore"`
}

// Choice is a format a group offers.
type Choice struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Selected bool   `json:"selected"`
}

// GroupChoice is a group of the guides that suits the profile.
type GroupChoice struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Formats     []Choice `json:"formats"`
}

// Difference is a setting that would change.
type Difference struct {
	Setting string `json:"setting"`
	From    string `json:"from"`
	To      string `json:"to"`
}

// Preview is what applying a profile to an instance would change.
type Preview struct {
	Profile struct {
		Name    string `json:"name"`
		Action  string `json:"action"`
		Managed bool   `json:"managed"`
	} `json:"profile"`
	Differences []Difference   `json:"differences"`
	Formats     []FormatChange `json:"formats"`
	Groups      []GroupChoice  `json:"groups"`
	// The kinds of quality sizes the guides offer.
	SizeKinds []string     `json:"sizeKinds"`
	Sizes     []Difference `json:"sizes"`
	// The naming variants the guides offer, by setting.
	NamingVariants map[string]map[string]string `json:"namingVariants"`
	Naming         []Difference                 `json:"naming"`
	// Pairs of chosen formats the guides say not to score together.
	Conflicts []string `json:"conflicts"`
	Options   Options  `json:"options"`
}

// Write is a custom format to create, or to replace when it has an identifier.
type Write struct {
	ID       string
	Name     string
	Existing int
	Body     Object
	Previous Object
}

// Plan is a preview and what has to be written to make it true.
type Plan struct {
	Preview Preview
	Writes  []Write
	// The profile there now, nil when it is to be created.
	Previous Object
	// The new quality definitions and naming, nil when they stay.
	Definitions []Object
	Naming      Object

	profile  Object
	scores   map[string]int
	disabled map[string]bool
}

// Profile is the quality profile to write, once every format of the instance is
// known.
func (p *Plan) Profile(formats []Object) Object {
	current := map[int]int{}
	for _, entry := range objects(p.Previous["formatItems"]) {
		current[number(entry["format"])] = number(entry["score"])
	}
	items := []Object{}
	for _, format := range formats {
		id, name := number(format["id"]), text(format["name"])
		score := current[id]
		if p.disabled[strings.ToLower(name)] {
			score = 0
		}
		if chosen, ok := p.scores[strings.ToLower(name)]; ok {
			score = chosen
		}
		items = append(items, Object{"format": id, "name": name, "score": score})
	}
	result := maps.Clone(p.profile)
	result["formatItems"] = items
	return result
}

// Hash changes when the guides change something a profile depends on.
func Hash(guide Guide, profile Profile) string {
	parts := []any{profile}
	for _, id := range slices.Sorted(maps.Values(profile.FormatItems)) {
		parts = append(parts, guide.Formats[id])
	}
	// Decoded guides can always be encoded.
	data, _ := json.Marshal(parts)
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// Make plans applying a profile of the guides to an instance.
func Make(guide Guide, profile Profile, state State, options Options) *Plan {
	plan := &Plan{scores: map[string]int{}, disabled: map[string]bool{}}
	preview := &plan.Preview
	preview.Differences, preview.Formats, preview.Groups = []Difference{}, []FormatChange{}, []GroupChoice{}
	preview.Sizes, preview.Naming, preview.Conflicts = []Difference{}, []Difference{}, []string{}
	preview.NamingVariants = guide.Naming

	selected, offered := choose(guide, profile, &options, preview)
	preview.Options = options

	held := find(state.Profiles, state.ManagedProfile, profile.Name)
	preview.Profile.Name, preview.Profile.Action = profile.Name, Create
	if held != nil {
		plan.Previous = held
		preview.Profile.Action = Unchanged
		preview.Profile.Managed = state.ManagedProfile != 0 && number(held["id"]) == state.ManagedProfile
	}
	current := map[int]int{}
	for _, entry := range objects(plan.Previous["formatItems"]) {
		current[number(entry["format"])] = number(entry["score"])
	}

	changed := false
	for _, id := range selected {
		format := guide.Formats[id]
		change := FormatChange{ID: id, Name: format.Name, Action: Create, Guide: profile.Score(format)}
		change.Score = change.Guide
		if score, ok := options.Scores[id]; ok {
			change.Score = score
		}
		there := find(state.Formats, state.ManagedFormats[id], format.Name)
		write := Write{ID: id, Name: format.Name, Body: body(format, state.Conditions)}
		if there != nil {
			change.Managed = state.ManagedFormats[id] == number(there["id"])
			change.Action = Update
			if same(format, there) {
				change.Action = Unchanged
			}
			write.Existing, write.Previous = number(there["id"]), there
			write.Body["id"] = write.Existing
			// The user decides whether renaming includes it.
			write.Body["includeCustomFormatWhenRenaming"] = there["includeCustomFormatWhenRenaming"]
			if score, ok := current[write.Existing]; ok && plan.Previous != nil {
				change.Current = &score
			}
			// The instance keeps the name it has: scores are set by it.
			write.Body["name"] = there["name"]
		}
		plan.scores[strings.ToLower(text(write.Body["name"]))] = change.Score
		if change.Action != Unchanged {
			plan.Writes = append(plan.Writes, write)
		}
		changed = changed || change.Action != Unchanged || change.Current == nil || *change.Current != change.Score
		preview.Formats = append(preview.Formats, change)
	}
	slices.SortFunc(preview.Formats, func(a, b FormatChange) int { return strings.Compare(a.Name, b.Name) })

	// What Unifiarr added and the user no longer wants stops counting.
	for _, id := range offered {
		if there := find(state.Formats, state.ManagedFormats[id], ""); there != nil && !slices.Contains(selected, id) {
			plan.disabled[strings.ToLower(text(there["name"]))] = true
			changed = changed || current[number(there["id"])] != 0
		}
	}

	plan.profile = plan.build(guide, profile, state, options)
	if held != nil {
		preview.Differences = differences(profile, held, plan.profile)
		if changed || len(preview.Differences) > 0 || len(preview.Sizes) > 0 && state.V5 {
			preview.Profile.Action = Update
		}
	}
	if !state.V5 {
		plan.definitions(guide, state, options.Sizes)
	}
	plan.naming(guide, state, options.Naming)
	preview.Conflicts = clashes(guide, selected, plan.scores)
	return plan
}

// choose lists the formats to apply and those the groups offer.
func choose(guide Guide, profile Profile, options *Options, preview *Preview) ([]string, []string) {
	var groups []Group
	advised := []string{}
	for _, group := range guide.Groups {
		if !slices.Contains(slices.Collect(maps.Values(group.Profiles.Include)), profile.ID) {
			continue
		}
		groups = append(groups, group)
		for _, format := range group.Formats {
			if group.Default == "true" && (format.Required || format.Default) {
				advised = append(advised, format.ID)
			}
		}
	}
	if options.Formats == nil {
		options.Formats = advised
	}
	selected, offered := []string{}, []string{}
	add := func(id string) {
		if _, known := guide.Formats[id]; known && !slices.Contains(selected, id) {
			selected = append(selected, id)
		}
	}
	for _, id := range slices.Sorted(maps.Values(profile.FormatItems)) {
		add(id)
	}
	for _, group := range groups {
		choice := GroupChoice{Name: group.Name, Description: group.Description, Formats: []Choice{}}
		for _, entry := range group.Formats {
			format, known := guide.Formats[entry.ID]
			if !known {
				continue
			}
			offered = append(offered, entry.ID)
			chosen := slices.Contains(options.Formats, entry.ID)
			if chosen {
				add(entry.ID)
			}
			choice.Formats = append(choice.Formats, Choice{ID: entry.ID, Name: format.Name, Selected: chosen})
		}
		preview.Groups = append(preview.Groups, choice)
	}
	for _, sizes := range guide.Sizes {
		preview.SizeKinds = append(preview.SizeKinds, sizes.Type)
	}
	return selected, offered
}

// body is a custom format as the applications take it.
func body(format Format, conditions []Object) Object {
	specifications := []Object{}
	for _, specification := range format.Specifications {
		fields := []Object{}
		for _, name := range slices.Sorted(maps.Keys(specification.Fields)) {
			fields = append(fields, Object{"name": name, "value": specification.Fields[name]})
		}
		condition := Object{
			"name": specification.Name, "implementation": specification.Implementation,
			"negate": specification.Negate, "required": specification.Required, "fields": fields,
		}
		// Sonarr v5 refuses a condition that does not describe its own kind.
		for _, known := range conditions {
			if text(known["implementation"]) == specification.Implementation {
				condition["implementationName"], condition["infoLink"] = known["implementationName"], known["infoLink"]
			}
		}
		specifications = append(specifications, condition)
	}
	return Object{"name": format.Name, "includeCustomFormatWhenRenaming": false, "specifications": specifications}
}

// same tells whether an instance format already matches the guide. Only the
// settings the guide gives are compared.
func same(guide Format, held Object) bool {
	specifications := objects(held["specifications"])
	if len(guide.Specifications) != len(specifications) {
		return false
	}
	for _, wanted := range guide.Specifications {
		if !slices.ContainsFunc(specifications, func(have Object) bool {
			if text(have["name"]) != wanted.Name || text(have["implementation"]) != wanted.Implementation ||
				(have["negate"] == true) != wanted.Negate || (have["required"] == true) != wanted.Required {
				return false
			}
			values := Object{}
			for _, field := range objects(have["fields"]) {
				values[text(field["name"])] = field["value"]
			}
			for name, value := range wanted.Fields {
				// Both were decoded from JSON: they compare by how they read.
				if fmt.Sprint(values[name]) != fmt.Sprint(value) {
					return false
				}
			}
			return true
		}) {
			return false
		}
	}
	return true
}

// leaves are the qualities of profile items, groups opened.
func leaves(items []Object) []Object {
	var found []Object
	for _, item := range items {
		if item["quality"] != nil {
			found = append(found, item)
		} else {
			found = append(found, leaves(objects(item["items"]))...)
		}
	}
	return found
}

func qualityName(item Object) string {
	quality, _ := item["quality"].(Object)
	return text(quality["name"])
}

// build is the profile to write, without its format scores.
func (p *Plan) build(guide Guide, profile Profile, state State, options Options) Object {
	base := p.Previous
	if base == nil {
		base = state.Schema
	}
	result := maps.Clone(base)
	if p.Previous == nil {
		delete(result, "id")
		result["name"] = profile.Name
	}
	known := map[string]Object{}
	var order []string
	for _, leaf := range leaves(objects(base["items"])) {
		known[qualityName(leaf)] = leaf
		order = append(order, qualityName(leaf))
	}
	advised := p.sizes(guide, known, state, options.Sizes)
	leaf := func(name string, allowed bool) Object {
		item := maps.Clone(known[name])
		item["allowed"], item["items"] = allowed, []Object{}
		if state.V5 {
			maps.Copy(item, advised[name])
		}
		delete(known, name)
		return item
	}
	// The guides list the best first, the applications the worst first.
	items, cutoff, groupID := []Object{}, 0, 1000
	for _, quality := range slices.Backward(profile.Items) {
		var item Object
		if len(quality.Items) == 0 {
			if known[quality.Name] == nil {
				continue
			}
			item = leaf(quality.Name, quality.Allowed)
		} else {
			members := []Object{}
			for _, name := range slices.Backward(quality.Items) {
				if known[name] != nil {
					members = append(members, leaf(name, quality.Allowed))
				}
			}
			groupID++
			item = Object{"id": groupID, "name": quality.Name, "allowed": quality.Allowed, "items": members}
		}
		if quality.Name == profile.Cutoff {
			if found, ok := item["quality"].(Object); ok {
				cutoff = number(found["id"])
			} else {
				cutoff = number(item["id"])
			}
		}
		items = append(items, item)
	}
	// Qualities the guides do not name stay below, and unwanted.
	var others []Object
	for _, name := range order {
		if known[name] != nil {
			others = append(others, leaf(name, false))
		}
	}
	result["items"] = append(others, items...)
	result["cutoff"] = cutoff
	result["upgradeAllowed"] = profile.UpgradeAllowed
	result["minFormatScore"] = profile.MinFormatScore
	result["cutoffFormatScore"] = profile.CutoffFormatScore
	result["minUpgradeFormatScore"] = max(profile.MinUpgradeScore, 1)
	for _, language := range state.Languages {
		if strings.EqualFold(text(language["name"]), profile.Language) {
			result["language"] = language
		}
	}
	return result
}

// sizes are those the guides advise for each quality, as the applications name
// them. Differences of Sonarr v5 profiles are noted here.
func (p *Plan) sizes(guide Guide, held map[string]Object, state State, kind string) map[string]Object {
	advised := map[string]Object{}
	for _, sizes := range guide.Sizes {
		if sizes.Type != kind {
			continue
		}
		for _, quality := range sizes.Qualities {
			advised[quality.Quality] = Object{
				"minSize": quality.Min, "preferredSize": quality.Preferred, "maxSize": quality.Max,
			}
			if there := held[quality.Quality]; state.V5 && there != nil {
				p.compareSizes(quality.Quality, there, advised[quality.Quality])
			}
		}
	}
	return advised
}

func (p *Plan) compareSizes(name string, held, advised Object) {
	show := func(sizes Object) string {
		return fmt.Sprintf("%v / %v / %v", sizes["minSize"], sizes["preferredSize"], sizes["maxSize"])
	}
	if from, to := show(held), show(advised); from != to {
		p.Preview.Sizes = append(p.Preview.Sizes, Difference{name, from, to})
	}
}

func (p *Plan) definitions(guide Guide, state State, kind string) {
	held := map[string]Object{}
	for _, definition := range state.Definitions {
		held[qualityName(definition)] = definition
	}
	advised := p.sizes(guide, held, state, kind)
	result, changed := []Object{}, false
	for _, definition := range state.Definitions {
		updated := maps.Clone(definition)
		if sizes, ok := advised[qualityName(definition)]; ok {
			before := len(p.Preview.Sizes)
			p.compareSizes(qualityName(definition), definition, sizes)
			changed = changed || len(p.Preview.Sizes) > before
			maps.Copy(updated, sizes)
		}
		result = append(result, updated)
	}
	if changed {
		p.Definitions = result
	}
}

func (p *Plan) naming(guide Guide, state State, chosen map[string]string) {
	result, changed := maps.Clone(state.Naming), false
	for _, setting := range slices.Sorted(maps.Keys(chosen)) {
		wanted, known := guide.Naming[setting][chosen[setting]]
		if !known || text(state.Naming[setting]) == wanted {
			continue
		}
		p.Preview.Naming = append(p.Preview.Naming, Difference{setting, text(state.Naming[setting]), wanted})
		result[setting], changed = wanted, true
	}
	if changed {
		p.Naming = result
	}
}

func clashes(guide Guide, selected []string, scores map[string]int) []string {
	found := []string{}
	for _, set := range guide.Conflicts {
		var names []string
		for _, id := range set {
			name := guide.Formats[id].Name
			if slices.Contains(selected, id) && scores[strings.ToLower(name)] != 0 {
				names = append(names, name)
			}
		}
		if len(names) > 1 {
			found = append(found, strings.Join(names, " + "))
		}
	}
	return found
}

// allowed are the names of the qualities and groups a profile accepts.
func allowed(items []Object) string {
	var names []string
	for _, item := range slices.Backward(items) {
		if item["allowed"] != true {
			continue
		}
		if name := qualityName(item); name != "" {
			names = append(names, name)
		} else {
			names = append(names, text(item["name"]))
		}
	}
	return strings.Join(names, ", ")
}

func cutoffName(profile Object) string {
	for _, item := range objects(profile["items"]) {
		if quality, ok := item["quality"].(Object); ok {
			if number(quality["id"]) == number(profile["cutoff"]) {
				return text(quality["name"])
			}
		} else if number(item["id"]) == number(profile["cutoff"]) {
			return text(item["name"])
		}
	}
	return ""
}

func differences(guide Profile, held, wanted Object) []Difference {
	found := []Difference{}
	add := func(setting, from, to string) {
		if from != to {
			found = append(found, Difference{setting, from, to})
		}
	}
	for _, setting := range []string{"upgradeAllowed", "minFormatScore", "cutoffFormatScore", "minUpgradeFormatScore"} {
		add(setting, fmt.Sprint(held[setting]), fmt.Sprint(wanted[setting]))
	}
	add("qualities", allowed(objects(held["items"])), allowed(objects(wanted["items"])))
	add("cutoff", cutoffName(held), cutoffName(wanted))
	if guide.Language != "" {
		have, _ := held["language"].(Object)
		want, _ := wanted["language"].(Object)
		add("language", text(have["name"]), text(want["name"]))
	}
	return found
}

// find is the item with the identifier, or else with the name.
func find(items []Object, id int, name string) Object {
	for _, item := range items {
		if id != 0 && number(item["id"]) == id {
			return item
		}
	}
	for _, item := range items {
		if name != "" && strings.EqualFold(text(item["name"]), name) {
			return item
		}
	}
	return nil
}

func text(value any) string {
	held, _ := value.(string)
	return held
}

// number reads a number decoded from JSON, or set here.
func number(value any) int {
	switch held := value.(type) {
	case float64:
		return int(held)
	case int:
		return held
	}
	return 0
}

// objects reads a list of objects decoded from JSON, or built here.
func objects(value any) []Object {
	if held, ok := value.([]Object); ok {
		return held
	}
	list, _ := value.([]any)
	found := []Object{}
	for _, entry := range list {
		if object, ok := entry.(Object); ok {
			found = append(found, object)
		}
	}
	return found
}
