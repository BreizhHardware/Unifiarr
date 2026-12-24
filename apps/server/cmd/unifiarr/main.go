// Command unifiarr runs the Unifiarr server.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/server"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/signalr"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/web"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := start(ctx, os.Getenv)
	stop()
	if err != nil {
		slog.Error("server failed", "error", err)
		os.Exit(1)
	}
}

// start loads the configuration and the database, then serves until the context is cancelled.
func start(ctx context.Context, getenv func(string) string) error {
	var level slog.Level
	if value := getenv("UNIFIARR_LOG_LEVEL"); value != "" {
		if err := level.UnmarshalText([]byte(value)); err != nil {
			return fmt.Errorf("UNIFIARR_LOG_LEVEL: %w", err)
		}
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: level})))

	cfg, err := config.Load(getenv("UNIFIARR_CONFIG"), getenv)
	if err != nil {
		return err
	}
	if len(cfg.Instances) == 0 {
		slog.Warn("no instance is configured")
	}
	for _, instance := range cfg.Instances {
		slog.Info("instance configured", "id", instance.ID, "type", instance.Type, "url", instance.URL.String())
	}

	// A stop request must not interrupt a schema migration halfway.
	db, err := store.Open(context.WithoutCancel(ctx), cmp.Or(getenv("UNIFIARR_DATA_DIR"), "data"))
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()

	listener, err := net.Listen("tcp", cmp.Or(getenv("UNIFIARR_ADDR"), ":8080"))
	if err != nil {
		return err
	}
	slog.Info("listening", "address", listener.Addr().String())

	ctx, cancel := context.WithCancel(ctx)
	var connections sync.WaitGroup
	for _, instance := range cfg.Instances {
		connections.Go(func() { follow(ctx, instance) })
	}
	defer func() {
		cancel()
		connections.Wait()
	}()
	return run(ctx, listener)
}

// follow keeps the real-time connection of one instance open.
func follow(ctx context.Context, instance config.Instance) {
	logger := slog.With("instance", instance.ID)
	client := signalr.Client{URL: instance.URL, APIKey: instance.APIKey.Reveal()}
	client.Follow(ctx, logger, func(message signalr.Message) {
		logger.Debug("real-time message", "name", message.Name)
	})
}

// run serves until the context is cancelled, then shuts down cleanly.
func run(ctx context.Context, listener net.Listener) error {
	srv := &http.Server{Handler: server.New(web.FS()), ReadHeaderTimeout: 10 * time.Second}

	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(listener) }()

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
}
