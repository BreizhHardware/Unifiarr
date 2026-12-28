// Command unifiarr runs the Unifiarr server.
package main

import (
	"cmp"
	"context"
	"database/sql"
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

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/auth"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/config"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/connections"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/demo"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/feed"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/mcp"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/proxy"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/server"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/store"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/web"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := start(ctx, os.Getenv, os.Args[1:]...)
	stop()
	if err != nil {
		slog.Error("server failed", "error", err)
		os.Exit(1)
	}
}

// start loads the configuration and the database, then serves until the context is cancelled.
// The reset-users command removes the accounts and returns.
func start(ctx context.Context, getenv func(string) string, args ...string) error {
	var level slog.Level
	if value := getenv("UNIFIARR_LOG_LEVEL"); value != "" {
		if err := level.UnmarshalText([]byte(value)); err != nil {
			return fmt.Errorf("UNIFIARR_LOG_LEVEL: %w", err)
		}
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: level})))

	dataDir := cmp.Or(getenv("UNIFIARR_DATA_DIR"), "data")
	if len(args) > 0 {
		return command(ctx, dataDir, args)
	}
	proxies, err := auth.ParseProxies(getenv("UNIFIARR_TRUSTED_PROXIES"))
	if err != nil {
		return fmt.Errorf("UNIFIARR_TRUSTED_PROXIES: %w", err)
	}

	cfg, transport, account, err := load(getenv)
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
	db, err := open(context.WithoutCancel(ctx), dataDir, account != nil)
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()

	accounts, err := auth.New(context.WithoutCancel(ctx), db, auth.Options{
		SetupCode: getenv("UNIFIARR_SETUP_CODE"), Proxies: proxies, OIDC: cfg.OIDC, Demo: account,
	})
	if err != nil {
		return err
	}

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	// Serves a set of servers, and follows their messages until the next one.
	build := func(instances []config.Instance, media []config.MediaServer) connections.Running {
		monitor := proxy.NewMonitor(instances)
		api := proxy.New(instances, monitor, accounts.SignedIn, transport)
		api.UseStore(db)
		api.UseMediaServers(media)
		following, stop := context.WithCancel(ctx)
		var followers sync.WaitGroup
		for _, instance := range instances {
			// Bazarr has no real-time messages.
			if instance.Type == config.Bazarr {
				continue
			}
			if account != nil {
				monitor.Simulate(instance.ID)
				continue
			}
			followers.Go(func() { monitor.Follow(following, instance) })
		}
		followers.Go(func() { api.Schedule(following, time.Minute, 6*time.Hour) })
		return connections.Running{
			Handler: api,
			Feed:    api.Feed,
			Stop: func() {
				stop()
				followers.Wait()
				monitor.Close()
			},
		}
	}
	api, err := connections.New(context.WithoutCancel(ctx), db, *cfg, transport, build)
	if err != nil {
		return err
	}
	defer api.Close()

	listener, err := net.Listen("tcp", cmp.Or(getenv("UNIFIARR_ADDR"), ":8080"))
	if err != nil {
		return err
	}
	slog.Info("listening", "address", listener.Addr().String())
	return run(ctx, listener, server.New(web.FS(), accounts, api, feed.New(db, api.Feed), mcp.New(db, api)))
}

// load returns the configuration and how to reach the instances. The demo has its
// own instances and account, and never mixes with a real configuration.
func load(getenv func(string) string) (*config.Config, http.RoundTripper, *auth.Account, error) {
	if getenv("UNIFIARR_DEMO") != "true" {
		cfg, err := config.Load(getenv("UNIFIARR_CONFIG"), getenv)
		return cfg, nil, nil, err
	}
	if getenv("UNIFIARR_CONFIG") != "" {
		return nil, nil, nil, errors.New("UNIFIARR_DEMO and UNIFIARR_CONFIG cannot be used together")
	}
	slog.Warn("demonstration mode: fictional data, nothing is saved", "username", demo.Username)
	return &config.Config{Instances: demo.Instances(), MediaServers: demo.MediaServers()}, demo.New(),
		&auth.Account{Username: demo.Username, Password: demo.Password}, nil
}

func open(ctx context.Context, dataDir string, inMemory bool) (*sql.DB, error) {
	if inMemory {
		return store.OpenMemory(ctx)
	}
	return store.Open(ctx, dataDir)
}

func command(ctx context.Context, dataDir string, args []string) error {
	if len(args) != 1 || args[0] != "reset-users" {
		return errors.New("usage: unifiarr [reset-users]")
	}
	db, err := store.Open(context.WithoutCancel(ctx), dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	if err := auth.Reset(context.WithoutCancel(ctx), db); err != nil {
		return err
	}
	slog.Info("accounts removed: restart Unifiarr to create a new one")
	return nil
}

// run serves until the context is cancelled, then shuts down cleanly.
func run(ctx context.Context, listener net.Listener, handler http.Handler) error {
	srv := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second}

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
