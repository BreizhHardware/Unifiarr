// Package web embeds the built frontend.
package web

import (
	"embed"
	"io/fs"
)

// The dist directory is filled by the "server:embed" Nx target.
//
//go:embed all:dist
var dist embed.FS

// FS returns the frontend files.
func FS() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // unreachable: "dist" is a valid, embedded path
	}
	return sub
}
