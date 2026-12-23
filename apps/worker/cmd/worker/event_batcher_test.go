package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/uptimekit/worker/internal/monitor"
)

type recordingEventPusher struct {
	mu        sync.Mutex
	batches   [][]monitor.Result
	pushed    chan struct{}
	attempted chan struct{}
	failures  int
	attempts  int
}

func testSpoolPath(t *testing.T) string {
	t.Helper()
	return filepath.Join(t.TempDir(), "events.json")
}

func (p *recordingEventPusher) PushEvents(results []monitor.Result) error {
	p.mu.Lock()
	p.attempts++
	attempted := p.attempted
	if p.failures > 0 {
		p.failures--
		p.mu.Unlock()
		if attempted != nil {
			select {
			case attempted <- struct{}{}:
			default:
			}
		}
		return errors.New("temporary event delivery failure")
	}
	p.batches = append(p.batches, append([]monitor.Result(nil), results...))
	p.mu.Unlock()
	if attempted != nil {
		select {
		case attempted <- struct{}{}:
		default:
		}
	}

	select {
	case p.pushed <- struct{}{}:
	default:
	}
	return nil
}

func (p *recordingEventPusher) snapshot() [][]monitor.Result {
	p.mu.Lock()
	defer p.mu.Unlock()

	return append([][]monitor.Result(nil), p.batches...)
}

func (p *recordingEventPusher) delivered() []monitor.Result {
	return slices.Concat(p.snapshot()...)
}

func (p *recordingEventPusher) attemptCount() int {
	p.mu.Lock()
	defer p.mu.Unlock()

	return p.attempts
}

func TestEventBatcherFlushesAtMaximumBatchSize(t *testing.T) {
	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher := newEventBatcherWithSpool(
		pusher,
		2,
		time.Hour,
		eventBatchPushAttempts,
		eventBatchRetryDelay,
		testSpoolPath(t),
	)

	batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"})
	batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})

	select {
	case <-pusher.pushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for full batch")
	}
	batcher.Close()

	batches := pusher.snapshot()
	if len(batches) != 1 || len(batches[0]) != 2 {
		t.Fatalf("batches = %#v, want one batch of two results", batches)
	}
}

func TestEventBatcherFlushesPendingResultsOnClose(t *testing.T) {
	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher := newEventBatcherWithSpool(
		pusher,
		10,
		time.Hour,
		eventBatchPushAttempts,
		eventBatchRetryDelay,
		testSpoolPath(t),
	)

	batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"})
	batcher.Close()

	batches := pusher.snapshot()
	if len(batches) != 1 || len(batches[0]) != 1 {
		t.Fatalf("batches = %#v, want one pending result flushed on close", batches)
	}
}

func TestEventBatcherDurablyQueuesBeforeReturning(t *testing.T) {
	spoolPath := testSpoolPath(t)
	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher := newEventBatcherWithSpool(
		pusher,
		10,
		time.Hour,
		eventBatchPushAttempts,
		eventBatchRetryDelay,
		spoolPath,
	)

	if err := batcher.Enqueue(monitor.Result{MonitorID: "durable-monitor"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}

	persisted, err := newEventSpool(spoolPath).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(persisted) != 1 || persisted[0].MonitorID != "durable-monitor" {
		t.Fatalf("persisted = %#v, want the accepted result", persisted)
	}

	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
}

func TestEventBatcherRetriesFailedBatch(t *testing.T) {
	pusher := &recordingEventPusher{
		pushed:   make(chan struct{}, 1),
		failures: 1,
	}
	batcher := newEventBatcherWithSpool(
		pusher,
		2,
		time.Hour,
		3,
		time.Millisecond,
		testSpoolPath(t),
	)

	batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"})
	batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})

	select {
	case <-pusher.pushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for retried batch")
	}
	batcher.Close()

	batches := pusher.snapshot()
	if len(batches) != 1 || len(batches[0]) != 2 {
		t.Fatalf("batches = %#v, want one delivered batch of two results", batches)
	}
	if attempts := pusher.attemptCount(); attempts != 2 {
		t.Fatalf("attempts = %d, want one retry after the transient failure", attempts)
	}
}

func TestEventBatcherRetriesAtRetryDeadline(t *testing.T) {
	const retryDelay = 25 * time.Millisecond

	pusher := &recordingEventPusher{
		pushed:    make(chan struct{}, 2),
		attempted: make(chan struct{}, 2),
		failures:  1,
	}
	batcher := newEventBatcherWithSpool(
		pusher,
		1,
		time.Hour,
		1,
		retryDelay,
		testSpoolPath(t),
	)

	if err := batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}
	select {
	case <-pusher.attempted:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for initial failed delivery")
	}

	enqueueDone := make(chan error, 1)
	go func() {
		enqueueDone <- batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})
	}()

	select {
	case <-pusher.pushed:
	case <-time.After(500 * time.Millisecond):
		t.Fatal("timed out waiting for retry at its deadline")
	}
	select {
	case err := <-enqueueDone:
		if err != nil {
			t.Fatalf("Enqueue() error = %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("new event remained blocked after retry succeeded")
	}

	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	delivered := pusher.delivered()
	if len(delivered) != 2 || delivered[0].MonitorID != "monitor-1" || delivered[1].MonitorID != "monitor-2" {
		t.Fatalf("delivered = %#v, want ordered retry and newer event", delivered)
	}
}

func TestEventBatcherRequeuesAfterRetryExhaustion(t *testing.T) {
	pusher := &recordingEventPusher{
		pushed:   make(chan struct{}, 1),
		failures: 3,
	}
	batcher := newEventBatcherWithSpool(
		pusher,
		2,
		10*time.Millisecond,
		3,
		time.Millisecond,
		testSpoolPath(t),
	)

	batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"})
	batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})

	select {
	case <-pusher.pushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for requeued batch")
	}
	batcher.Close()

	batches := pusher.snapshot()
	if len(batches) != 1 || len(batches[0]) != 2 {
		t.Fatalf("batches = %#v, want one requeued batch of two results", batches)
	}
	if attempts := pusher.attemptCount(); attempts != 4 {
		t.Fatalf("attempts = %d, want three initial attempts plus one requeue", attempts)
	}
}

func TestEventBatcherPersistsUnsentEventsOnShutdown(t *testing.T) {
	spoolPath := filepath.Join(t.TempDir(), "events.json")
	pusher := &recordingEventPusher{
		pushed:   make(chan struct{}, 1),
		failures: 1000,
	}
	batcher := newEventBatcherWithSpool(
		pusher,
		2,
		time.Hour,
		1,
		time.Millisecond,
		spoolPath,
	)

	batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"})
	batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})

	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	persisted, err := newEventSpool(spoolPath).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(persisted) != 2 {
		t.Fatalf("persisted = %#v, want two unsent results", persisted)
	}
}

func TestEventBatcherLoadsPersistedEvents(t *testing.T) {
	spoolPath := filepath.Join(t.TempDir(), "events.json")
	spool := newEventSpool(spoolPath)
	if err := spool.replace([]monitor.Result{{MonitorID: "persisted-monitor"}}); err != nil {
		t.Fatalf("replace() error = %v", err)
	}

	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher := newEventBatcherWithSpool(
		pusher,
		2,
		time.Hour,
		1,
		0,
		spoolPath,
	)

	select {
	case <-pusher.pushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for persisted event retry")
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	batches := pusher.snapshot()
	if len(batches) != 1 || len(batches[0]) != 1 {
		t.Fatalf("batches = %#v, want one persisted event", batches)
	}
	if batches[0][0].MonitorID != "persisted-monitor" {
		t.Fatalf("monitor id = %q, want persisted-monitor", batches[0][0].MonitorID)
	}
	persisted, err := spool.load()
	if err != nil {
		t.Fatalf("load() after delivery error = %v", err)
	} else if len(persisted) != 0 {
		t.Fatalf("spool still contains delivered events: %#v", persisted)
	}
}

func TestEventBatcherAcceptsResultsWhileDeliveryFails(t *testing.T) {
	spoolPath := testSpoolPath(t)
	pusher := &recordingEventPusher{
		attempted: make(chan struct{}, 1),
		failures:  1000,
	}
	batcher := newEventBatcherWithSpool(pusher, 1, time.Hour, 1, time.Hour, spoolPath)

	const count = 500
	enqueued := make(chan struct{})
	go func() {
		defer close(enqueued)
		for i := range count {
			if err := batcher.Enqueue(monitor.Result{MonitorID: strconv.Itoa(i)}); err != nil {
				t.Errorf("Enqueue() error = %v", err)
			}
		}
	}()
	select {
	case <-enqueued:
	case <-time.After(10 * time.Second):
		t.Fatal("Enqueue() waited for a delivery that keeps failing")
	}

	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	// A check that ends during shutdown is still kept for the next start.
	if err := batcher.Enqueue(monitor.Result{MonitorID: strconv.Itoa(count)}); err != nil {
		t.Fatalf("Enqueue() after Close() error = %v", err)
	}

	restarted := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher = newEventBatcherWithSpool(restarted, 1, time.Hour, 1, time.Hour, spoolPath)
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() after restart error = %v", err)
	}

	delivered := restarted.delivered()
	if len(delivered) != count+1 {
		t.Fatalf("delivered %d results, want %d", len(delivered), count+1)
	}
	for i, result := range delivered {
		if result.MonitorID != strconv.Itoa(i) {
			t.Fatalf("result %d is %q, want the original order", i, result.MonitorID)
		}
	}
	if persisted, err := newEventSpool(spoolPath).load(); err != nil || len(persisted) != 0 {
		t.Fatalf("load() = %v, %v, want an empty spool", persisted, err)
	}
}

func TestEventBatcherDropsOldestWhenBacklogIsFull(t *testing.T) {
	spoolPath := testSpoolPath(t)
	batcher := newEventBatcherWithSpool(
		&recordingEventPusher{failures: 1000}, 1000, time.Hour, 1, time.Hour, spoolPath,
	)
	batcher.mu.Lock()
	batcher.maxPending = 20
	batcher.mu.Unlock()

	for i := range 21 {
		if err := batcher.Enqueue(monitor.Result{MonitorID: strconv.Itoa(i)}); err != nil {
			t.Fatalf("Enqueue() error = %v", err)
		}
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	persisted, err := newEventSpool(spoolPath).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(persisted) != 19 || persisted[0].MonitorID != "2" || persisted[18].MonitorID != "20" {
		t.Fatalf("persisted = %#v, want results 2 to 20", persisted)
	}
}

func TestEventBatcherSpoolsConcurrentResultsDuringBackpressure(t *testing.T) {
	spoolPath := filepath.Join(t.TempDir(), "events.json")
	pusher := &recordingEventPusher{
		attempted: make(chan struct{}, 1),
		failures:  1000,
	}
	batcher := newEventBatcherWithSpool(
		pusher,
		1,
		time.Hour,
		1,
		time.Hour,
		spoolPath,
	)
	t.Cleanup(func() {
		_ = batcher.Close()
	})

	if err := batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}
	select {
	case <-pusher.attempted:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for failed batch")
	}

	firstDone := make(chan error, 1)
	go func() {
		firstDone <- batcher.Enqueue(monitor.Result{MonitorID: "monitor-2"})
	}()
	waitForSpoolCount(t, spoolPath, 2)

	secondDone := make(chan error, 1)
	go func() {
		secondDone <- batcher.Enqueue(monitor.Result{MonitorID: "monitor-3"})
	}()
	waitForSpoolCount(t, spoolPath, 3)

	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if err := <-firstDone; err != nil {
		t.Fatalf("first blocked Enqueue() error = %v", err)
	}
	if err := <-secondDone; err != nil {
		t.Fatalf("second blocked Enqueue() error = %v", err)
	}

	persisted, err := newEventSpool(spoolPath).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(persisted) != 3 ||
		persisted[0].MonitorID != "monitor-1" ||
		persisted[1].MonitorID != "monitor-2" ||
		persisted[2].MonitorID != "monitor-3" {
		t.Fatalf("persisted = %#v, want all concurrent results in order", persisted)
	}
}

func waitForSpoolCount(t *testing.T, spoolPath string, want int) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		persisted, err := newEventSpool(spoolPath).load()
		if err != nil {
			t.Fatalf("load() error = %v", err)
		}
		if len(persisted) >= want {
			return
		}
		time.Sleep(time.Millisecond)
	}

	persisted, err := newEventSpool(spoolPath).load()
	if err != nil {
		t.Fatalf("load() after timeout error = %v", err)
	}
	t.Fatalf("persisted = %#v, want at least %d results", persisted, want)
}

func TestEventBatcherDeliversWhenSpoolFails(t *testing.T) {
	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	notADirectory := testSpoolPath(t)
	if err := os.WriteFile(notADirectory, nil, 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	batcher := newEventBatcherWithSpool(
		pusher, 1, time.Hour, 1, time.Millisecond, filepath.Join(notADirectory, "events.json"),
	)

	if err := batcher.Enqueue(monitor.Result{MonitorID: "monitor-1"}); err == nil {
		t.Fatal("Enqueue() error = nil, want durable queue failure")
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if delivered := pusher.delivered(); len(delivered) != 1 {
		t.Fatalf("delivered = %#v, want the result that could not be stored", delivered)
	}
}

func TestEventBatcherSplitsBacklogByRequestSize(t *testing.T) {
	spoolPath := testSpoolPath(t)
	// JSON encodes "&" as six bytes, and older versions stored whole errors.
	results := make([]monitor.Result, 250)
	for i := range results {
		results[i] = monitor.Result{MonitorID: strconv.Itoa(i), Error: strings.Repeat("&", 10_000)}
	}
	if err := newEventSpool(spoolPath).replace(results); err != nil {
		t.Fatalf("replace() error = %v", err)
	}

	pusher := &recordingEventPusher{pushed: make(chan struct{}, 1)}
	batcher := newEventBatcherWithSpool(pusher, 25, time.Hour, 1, 0, spoolPath)
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	if delivered := pusher.delivered(); len(delivered) != len(results) {
		t.Fatalf("delivered %d results, want %d", len(delivered), len(results))
	}
	for _, batch := range pusher.snapshot() {
		encoded, err := json.Marshal(batch)
		if err != nil {
			t.Fatalf("Marshal() error = %v", err)
		}
		if len(encoded) > 2*1024*1024 {
			t.Fatalf("request of %d bytes exceeds what the dashboard accepts", len(encoded))
		}
	}
}

func TestEventBatcherKeepsUnreadableSpool(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root can read every file")
	}
	spoolPath := testSpoolPath(t)
	if err := os.WriteFile(spoolPath, []byte(`{"monitorId":"kept"}`), 0o000); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	batcher := newEventBatcherWithSpool(
		&recordingEventPusher{pushed: make(chan struct{}, 1)}, 1, time.Hour, 1, 0, spoolPath,
	)
	if err := batcher.Enqueue(monitor.Result{MonitorID: "new"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	kept, err := filepath.Glob(spoolPath + ".unreadable-*")
	if err != nil || len(kept) != 1 {
		t.Fatalf("kept = %v, %v, want the unreadable spool", kept, err)
	}
	if err := os.Chmod(kept[0], 0o600); err != nil {
		t.Fatalf("Chmod() error = %v", err)
	}
	if results, err := newEventSpool(kept[0]).load(); err != nil || len(results) != 1 {
		t.Fatalf("load() = %v, %v, want the kept result", results, err)
	}
}
