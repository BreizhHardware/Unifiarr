package main

import (
	"context"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestRunServesAndStops(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- run(ctx, listener, http.NotFoundHandler()) }()

	response, err := http.Get("http://" + listener.Addr().String() + "/api/health")
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()

	cancel()
	if err := <-done; err != nil {
		t.Fatalf("run: %v", err)
	}
}

func TestRunReportsServeErrors(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_ = listener.Close()

	if err := run(context.Background(), listener, http.NotFoundHandler()); err == nil {
		t.Fatal("expected an error on a closed listener")
	}
}

func TestStart(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	dir := t.TempDir()
	instances := filepath.Join(dir, "config.yaml")
	content := "instances:\n  - {id: a, name: A, type: sonarr, url: 'http://a', apiKeyEnv: KEY}\n"
	if err := os.WriteFile(instances, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	for name, tc := range map[string]struct {
		env map[string]string
		ok  bool
	}{
		"no instance":   {nil, true},
		"one instance":  {map[string]string{"UNIFIARR_CONFIG": instances, "KEY": "k", "UNIFIARR_LOG_LEVEL": "debug"}, true},
		"bad level":     {map[string]string{"UNIFIARR_LOG_LEVEL": "loud"}, false},
		"bad config":    {map[string]string{"UNIFIARR_CONFIG": instances}, false},
		"bad data dir":  {map[string]string{"UNIFIARR_DATA_DIR": instances}, false},
		"bad proxies":   {map[string]string{"UNIFIARR_TRUSTED_PROXIES": "nope"}, false},
		"bad code":      {map[string]string{"UNIFIARR_SETUP_CODE": "short"}, false},
		"demo":          {map[string]string{"UNIFIARR_DEMO": "true"}, true},
		"demo + config": {map[string]string{"UNIFIARR_DEMO": "true", "UNIFIARR_CONFIG": instances}, false},
		"bad address":   {map[string]string{"UNIFIARR_ADDR": "not an address"}, false},
	} {
		values := map[string]string{"UNIFIARR_ADDR": "127.0.0.1:0", "UNIFIARR_DATA_DIR": filepath.Join(dir, "data")}
		for key, value := range tc.env {
			values[key] = value
		}
		err := start(ctx, func(key string) string { return values[key] })
		if (err == nil) != tc.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestCommand(t *testing.T) {
	dir := t.TempDir()
	getenv := func(key string) string { return map[string]string{"UNIFIARR_DATA_DIR": dir}[key] }
	if err := start(context.Background(), getenv, "reset-users"); err != nil {
		t.Fatal(err)
	}
	if err := start(context.Background(), getenv, "nope"); err == nil {
		t.Error("expected a usage error")
	}
}
