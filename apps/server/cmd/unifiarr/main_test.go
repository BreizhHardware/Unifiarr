package main

import (
	"context"
	"net"
	"net/http"
	"testing"
)

func TestRunServesAndStops(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- run(ctx, listener) }()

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

	if err := run(context.Background(), listener); err == nil {
		t.Fatal("expected an error on a closed listener")
	}
}

func TestStart(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	if err := start(ctx, "127.0.0.1:0"); err != nil {
		t.Fatalf("start: %v", err)
	}
	if err := start(ctx, "not an address"); err == nil {
		t.Fatal("expected an error on an invalid address")
	}
}
