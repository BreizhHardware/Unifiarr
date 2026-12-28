package store

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestOpenKeepsDataAcrossRestarts(t *testing.T) {
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "data")

	db, err := Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, "INSERT INTO settings VALUES ('k', 'v')"); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	db, err = Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	var value string
	if err := db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = 'k'").Scan(&value); err != nil || value != "v" {
		t.Fatalf("got %q, %v", value, err)
	}
}

func TestOpenFails(t *testing.T) {
	ctx := context.Background()

	file := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(file, []byte("not a directory"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(ctx, file); err == nil {
		t.Error("expected an error when the data directory is a file")
	}

	dir := t.TempDir()
	db, err := Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, "PRAGMA user_version = 99"); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()
	if _, err := Open(ctx, dir); err == nil {
		t.Error("expected an error for a newer schema")
	}
}

func TestFailedMigrationLeavesNoTrace(t *testing.T) {
	ctx := context.Background()
	db, err := Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()

	broken := fstest.MapFS{
		"migrations/0001_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0002_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0003_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0004_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0005_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0006_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0007_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0008_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0009_done.sql":   {Data: []byte("SELECT 1;")},
		"migrations/0010_broken.sql": {Data: []byte("CREATE TABLE half (x); NOT SQL;")},
	}
	if err := migrate(ctx, db, broken); err == nil {
		t.Fatal("expected an error")
	}
	var version, tables int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master WHERE name = 'half'").Scan(&tables); err != nil {
		t.Fatal(err)
	}
	if version != 9 || tables != 0 {
		t.Errorf("version %d, tables %d", version, tables)
	}
}

func TestOpenMemory(t *testing.T) {
	db, err := OpenMemory(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	if _, err := db.ExecContext(context.Background(), "INSERT INTO settings VALUES ('k', 'v')"); err != nil {
		t.Fatal(err)
	}
}
