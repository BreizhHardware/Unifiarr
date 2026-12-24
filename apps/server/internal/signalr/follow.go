package signalr

import (
	"context"
	"log/slog"
	"time"
)

const (
	firstDelay = time.Second
	maxDelay   = 30 * time.Second
)

// Follow listens to the hub until the context is cancelled, reconnecting with a
// growing delay. An instance that is down never affects the others.
// state is told when the connection opens and when it closes.
func (c Client) Follow(ctx context.Context, logger *slog.Logger, state func(up bool), handle func(Message)) {
	delay := firstDelay
	down := false
	for ctx.Err() == nil {
		err := c.Listen(ctx, func() {
			logger.Info("real-time connection established")
			delay, down = firstDelay, false
			state(true)
		}, handle)
		state(false)
		if ctx.Err() != nil {
			return
		}
		// Warn once per outage, not at every attempt.
		level := slog.LevelDebug
		if !down {
			level, down = slog.LevelWarn, true
		}
		logger.Log(ctx, level, "real-time connection lost", "error", err)

		select {
		case <-ctx.Done():
		case <-time.After(delay):
		}
		delay = min(delay*2, maxDelay)
	}
}
