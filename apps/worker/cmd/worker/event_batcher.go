package main

import (
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/uptimekit/worker/internal/monitor"
)

const (
	eventBatchMaxSize       = 25
	eventBatchFlushInterval = 250 * time.Millisecond
	eventBatchPushAttempts  = 3
	eventBatchRetryDelay    = time.Second
	// A backlog is sent in larger requests. The dashboard accepts 1000 events
	// and 2 MB per request.
	eventBacklogBatchFactor = 10
	eventBatchMaxBytes      = 1 << 20
	// The dashboard keeps no more of an error than this.
	eventMaxErrorBytes = 2000
	// Bounds memory and disk while the dashboard is unreachable.
	eventBacklogMaxResults = 100_000
)

type eventPusher interface {
	PushEvents([]monitor.Result) error
}

// eventBatcher delivers results in order. Every accepted result is in pending
// and, for restarts, in the spool file. Delivery never holds up a check.
type eventBatcher struct {
	pusher        eventPusher
	maxBatchSize  int
	flushInterval time.Duration
	pushAttempts  int
	retryDelay    time.Duration

	mu         sync.Mutex
	spool      *eventSpool
	pending    []monitor.Result
	maxPending int
	// removed counts every result taken off the front of pending.
	removed int
	// spooled counts the lines in the spool file, delivered ones included.
	spooled int
	// spoolDirty means the file does not match pending and must be rewritten.
	spoolDirty bool

	wake        chan struct{}
	stop        chan struct{}
	stopOnce    sync.Once
	shutdownErr error
	wg          sync.WaitGroup
}

func newEventBatcher(pusher eventPusher) *eventBatcher {
	return newEventBatcherWithSpool(
		pusher,
		eventBatchMaxSize,
		eventBatchFlushInterval,
		eventBatchPushAttempts,
		eventBatchRetryDelay,
		defaultEventSpoolPath(),
	)
}

func newEventBatcherWithSpool(
	pusher eventPusher,
	maxBatchSize int,
	flushInterval time.Duration,
	pushAttempts int,
	retryDelay time.Duration,
	spoolPath string,
) *eventBatcher {
	batcher := &eventBatcher{
		pusher:        pusher,
		maxBatchSize:  maxBatchSize,
		flushInterval: flushInterval,
		pushAttempts:  pushAttempts,
		retryDelay:    retryDelay,
		spool:         newEventSpool(spoolPath),
		maxPending:    eventBacklogMaxResults,
		wake:          make(chan struct{}, 1),
		stop:          make(chan struct{}),
	}
	batcher.loadSpool()
	batcher.wg.Add(1)
	go batcher.run()
	return batcher
}

func (b *eventBatcher) loadSpool() {
	persisted, err := b.spool.load()
	if err != nil {
		log.Printf("Could not load persisted monitor events: %v", err)
		b.spool.setAside()
	}
	for i := range persisted {
		persisted[i].Error = truncateError(persisted[i].Error)
	}
	b.pending = persisted
	b.spooled = len(persisted)
	// Rewriting on the first change drops torn lines and the old file format.
	b.spoolDirty = true

	if len(persisted) > 0 {
		log.Printf("Loaded %d persisted monitor events for retry", len(persisted))
		b.signal()
	}
}

func (b *eventBatcher) signal() {
	select {
	case b.wake <- struct{}{}:
	default:
	}
}

// Enqueue accepts a result and returns without waiting for its delivery. After
// Close it is only stored for the next start. An error means the result is only
// in memory and would not survive a restart.
func (b *eventBatcher) Enqueue(result monitor.Result) error {
	result.Error = truncateError(result.Error)

	b.mu.Lock()
	defer b.mu.Unlock()

	b.pending = append(b.pending, result)
	if overflow := len(b.pending) - b.maxPending; overflow > 0 {
		// Drop a tenth at once, so a full backlog is not rewritten every time.
		dropped := max(overflow, b.maxPending/10)
		b.removeOldest(dropped)
		b.spoolDirty = true
		log.Printf("Event backlog is full; dropped the %d oldest results", dropped)
	}
	if len(b.pending) >= b.maxBatchSize {
		b.signal()
	}

	if b.spoolDirty {
		return b.rewriteSpool()
	}
	if err := b.spool.append(result); err != nil {
		// Part of the line may have been written.
		b.spoolDirty = true
		return fmt.Errorf("durably queuing monitor event: %w", err)
	}
	b.spooled++
	return nil
}

func truncateError(message string) string {
	if len(message) <= eventMaxErrorBytes {
		return message
	}
	return strings.ToValidUTF8(message[:eventMaxErrorBytes], "")
}

// nextBatch copies the oldest results that fit in one request. The caller
// holds mu.
func (b *eventBatcher) nextBatch() []monitor.Result {
	limit := min(len(b.pending), b.maxBatchSize*eventBacklogBatchFactor)
	bytes := 0
	for i, result := range b.pending[:limit] {
		encoded, err := json.Marshal(result)
		if err != nil {
			continue
		}
		bytes += len(encoded) + 1
		// One result always goes out, or it would block the rest forever.
		if bytes > eventBatchMaxBytes && i > 0 {
			limit = i
			break
		}
	}
	return append([]monitor.Result(nil), b.pending[:limit]...)
}

// removeOldest takes results off the front of pending. The caller holds mu.
func (b *eventBatcher) removeOldest(count int) {
	clear(b.pending[:count])
	b.pending = b.pending[count:]
	b.removed += count
}

// rewriteSpool makes the file match pending. The caller holds mu.
func (b *eventBatcher) rewriteSpool() error {
	if err := b.spool.replace(b.pending); err != nil {
		b.spoolDirty = true
		return fmt.Errorf("rewriting event spool: %w", err)
	}
	b.spooled = len(b.pending)
	b.spoolDirty = false
	return nil
}

// Close tries to deliver what is left and stops. Results that could not be
// delivered stay in the spool file.
func (b *eventBatcher) Close() error {
	b.stopOnce.Do(func() { close(b.stop) })
	b.wg.Wait()
	return b.shutdownErr
}

func (b *eventBatcher) pushBatch(results []monitor.Result) error {
	attempts := max(b.pushAttempts, 1)

	var lastErr error
	for attempt := 1; attempt <= attempts; attempt++ {
		if lastErr = b.pusher.PushEvents(results); lastErr == nil {
			return nil
		}

		if attempt < attempts && b.retryDelay > 0 {
			time.Sleep(b.retryDelay)
		}
	}

	return lastErr
}

// deliverNext sends the oldest results and reports how many are left.
func (b *eventBatcher) deliverNext() (int, error) {
	b.mu.Lock()
	batch := b.nextBatch()
	end := b.removed + len(batch)
	b.mu.Unlock()

	if len(batch) == 0 {
		return 0, nil
	}
	err := b.pushBatch(batch)

	b.mu.Lock()
	defer b.mu.Unlock()

	if err != nil {
		return len(b.pending), err
	}
	// Part of the batch may have been dropped from a full backlog meanwhile.
	if delivered := end - b.removed; delivered > 0 {
		b.removeOldest(delivered)
	}
	// Rewriting after every batch would copy a long backlog over and over. A
	// restart may send some results again; the dashboard ignores known ids.
	if len(b.pending) == 0 || b.spooled >= 2*len(b.pending) {
		if err := b.rewriteSpool(); err != nil {
			log.Printf("Could not remove delivered events from spool: %v", err)
		}
	}
	return len(b.pending), nil
}

func (b *eventBatcher) run() {
	defer b.wg.Done()

	ticker := time.NewTicker(b.flushInterval)
	defer ticker.Stop()

	for {
		select {
		case <-b.stop:
			b.shutdownErr = b.finish()
			return
		case <-ticker.C:
		case <-b.wake:
		}

		b.deliverPending()
	}
}

// deliverPending sends until less than a full batch is left, retrying failures.
func (b *eventBatcher) deliverPending() {
	for {
		remaining, err := b.deliverNext()
		if err == nil {
			if remaining < b.maxBatchSize {
				return
			}
			select {
			case <-b.stop:
				return
			default:
				continue
			}
		}

		log.Printf("Push events failed with %d waiting; will retry: %v", remaining, err)
		select {
		case <-b.stop:
			return
		case <-time.After(b.retryDelay):
		}
	}
}

func (b *eventBatcher) finish() error {
	for {
		remaining, err := b.deliverNext()
		if err == nil && remaining == 0 {
			return nil
		}
		if err == nil {
			continue
		}

		log.Printf(
			"Could not deliver events during shutdown; %d are kept for the next start: %v",
			remaining,
			err,
		)
		b.mu.Lock()
		defer b.mu.Unlock()
		if b.spoolDirty {
			return b.rewriteSpool()
		}
		return nil
	}
}
