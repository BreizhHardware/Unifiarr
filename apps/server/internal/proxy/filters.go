package proxy

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
)

// The filters of the library span the instances, so Unifiarr keeps them itself.
func (a *API) filterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/filters", a.listFilters)
	mux.HandleFunc("POST /api/filters", a.saveFilter)
	mux.HandleFunc("PUT /api/filters/{id}", a.saveFilter)
	mux.HandleFunc("DELETE /api/filters/{id}", a.deleteFilter)
}

// The interface gives conditions their meaning: they are only kept here.
type condition struct {
	Field    string `json:"field"`
	Operator string `json:"operator"`
	Value    string `json:"value"`
}

type libraryFilter struct {
	ID         int64       `json:"id"`
	Label      string      `json:"label"`
	Conditions []condition `json:"conditions"`
}

func (a *API) listFilters(w http.ResponseWriter, r *http.Request) {
	rows, err := a.guides.db.QueryContext(r.Context(), "SELECT id, label, conditions FROM library_filters ORDER BY label, id")
	if err != nil {
		internalError(w, err)
		return
	}
	defer func() { _ = rows.Close() }()
	found := []libraryFilter{}
	for rows.Next() {
		var entry libraryFilter
		var held string
		err := rows.Scan(&entry.ID, &entry.Label, &held)
		if err == nil {
			err = json.Unmarshal([]byte(held), &entry.Conditions)
		}
		if err != nil {
			internalError(w, err)
			return
		}
		found = append(found, entry)
	}
	if err := rows.Err(); err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, found)
}

// saveFilter creates a filter, or replaces the one named in the address.
func (a *API) saveFilter(w http.ResponseWriter, r *http.Request) {
	var input libraryFilter
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&input)
	input.Label = strings.TrimSpace(input.Label)
	if err != nil || input.Label == "" || len(input.Conditions) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	// Strings and slices of strings always encode.
	held, _ := json.Marshal(input.Conditions)
	if r.Method == http.MethodPost {
		record, err := a.guides.db.ExecContext(r.Context(),
			"INSERT INTO library_filters (label, conditions) VALUES (?, ?)", input.Label, string(held))
		if err == nil {
			input.ID, err = record.LastInsertId()
		}
		if err != nil {
			internalError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, input)
		return
	}
	input.ID, _ = strconv.ParseInt(r.PathValue("id"), 10, 64)
	record, err := a.guides.db.ExecContext(r.Context(),
		"UPDATE library_filters SET label = ?, conditions = ? WHERE id = ?", input.Label, string(held), input.ID)
	if err != nil {
		internalError(w, err)
		return
	}
	if rows, _ := record.RowsAffected(); rows == 0 {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	writeJSON(w, http.StatusOK, input)
}

func (a *API) deleteFilter(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if _, err := a.guides.db.ExecContext(r.Context(), "DELETE FROM library_filters WHERE id = ?", id); err != nil {
		internalError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
