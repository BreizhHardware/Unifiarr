package auth

import (
	"sync"
	"time"
)

const (
	window = 15 * time.Minute
	// Attempts allowed per window for one account from one address, and for one address.
	accountAttempts = 5
	addressAttempts = 20
)

type counter struct {
	attempts int
	reset    time.Time
}

// limiter counts authentication attempts in memory.
type limiter struct {
	mu       sync.Mutex
	counters map[string]counter
	now      func() time.Time
}

func newLimiter() *limiter {
	return &limiter{counters: map[string]counter{}, now: time.Now}
}

// take records an attempt and reports whether it is allowed. The address is
// checked first, so that a flood cannot create one counter per account name.
func (l *limiter) take(address, account string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	for key, value := range l.counters {
		if !now.Before(value.reset) {
			delete(l.counters, key)
		}
	}
	return l.count(address, addressAttempts, now) && l.count(address+"\x00"+account, accountAttempts, now)
}

func (l *limiter) count(key string, limit int, now time.Time) bool {
	value, found := l.counters[key]
	if !found {
		value.reset = now.Add(window)
	}
	if value.attempts >= limit {
		return false
	}
	value.attempts++
	l.counters[key] = value
	return true
}

// succeeded forgets the attempts of an account that proved itself.
func (l *limiter) succeeded(address, account string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.counters, address+"\x00"+account)
	delete(l.counters, address)
}
