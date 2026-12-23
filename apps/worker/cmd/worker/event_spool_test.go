package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/uptimekit/worker/internal/monitor"
)

func TestEventBatcherLoadsAndAppendsLegacyArray(t *testing.T) {
	path := filepath.Join(t.TempDir(), "events.json")
	if err := os.WriteFile(
		path,
		[]byte(`[{"monitorId":"legacy-monitor"}]`),
		0o600,
	); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	batcher := newEventBatcherWithSpool(
		&recordingEventPusher{failures: 1000}, 1000, time.Hour, 1, time.Hour, path,
	)
	if err := batcher.Enqueue(monitor.Result{MonitorID: "new-monitor"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	results, err := newEventSpool(path).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(results) != 2 ||
		results[0].MonitorID != "legacy-monitor" ||
		results[1].MonitorID != "new-monitor" {
		t.Fatalf("results = %#v, want legacy and appended results", results)
	}
}

func TestEventBatcherRecoversFromTornSpoolLine(t *testing.T) {
	path := testSpoolPath(t)
	torn := `{"monitorId":"before"}` + "\n" + `{"monitorId":"torn","sta`
	if err := os.WriteFile(path, []byte(torn), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	batcher := newEventBatcherWithSpool(
		&recordingEventPusher{failures: 1000}, 1000, time.Hour, 1, time.Hour, path,
	)
	for _, id := range []string{"after-1", "after-2"} {
		if err := batcher.Enqueue(monitor.Result{MonitorID: id}); err != nil {
			t.Fatalf("Enqueue() error = %v", err)
		}
	}
	if err := batcher.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	results, err := newEventSpool(path).load()
	if err != nil {
		t.Fatalf("load() error = %v", err)
	}
	if len(results) != 3 || results[0].MonitorID != "before" ||
		results[1].MonitorID != "after-1" || results[2].MonitorID != "after-2" {
		t.Fatalf("results = %#v, want every readable result", results)
	}
}
