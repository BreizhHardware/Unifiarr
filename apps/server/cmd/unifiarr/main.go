// Command unifiarr runs the Unifiarr server.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/BreizhHardware/Unifiarr/apps/server/internal/server"
	"github.com/BreizhHardware/Unifiarr/apps/server/internal/web"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := start(ctx, os.Getenv("UNIFIARR_ADDR"))
	stop()
	if err != nil {
		slog.Error("server failed", "error", err)
		os.Exit(1)
	}
}

// start listens on addr (":8080" when empty) and serves until the context is cancelled.
func start(ctx context.Context, addr string) error {
	if addr == "" {
		addr = ":8080"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	slog.Info("listening", "address", listener.Addr().String())
	return run(ctx, listener)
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
