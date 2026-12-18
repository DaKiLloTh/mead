package brew

import "testing"

func TestParseServices(t *testing.T) {
	// `brew services list --json` from Homebrew 7.0.21 on Linux, with
	// stopped and errored services added. macOS prints the same fields.
	out := `[
  {"name": "redis", "status": "started", "user": "dev", "file": "/home/dev/.config/systemd/user/sh.brew.redis.service", "exit_code": null},
  {"name": "nginx", "status": "none", "user": null, "file": "/opt/homebrew/opt/nginx/sh.brew.nginx.plist", "exit_code": null},
  {"name": "postgresql@16", "status": "error", "user": "dev", "file": "x", "exit_code": 1},
  {"name": "old", "status": "other", "running": true, "pid": 42}
]`
	got, err := parseServices(out)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"redis": true, "nginx": false, "postgresql@16": false, "old": true}
	if len(got) != len(want) {
		t.Fatalf("got %d services, want %d", len(got), len(want))
	}
	for _, s := range got {
		if s.Running != want[s.Name] {
			t.Errorf("%s: running = %v, want %v", s.Name, s.Running, want[s.Name])
		}
	}
	if got[0].User != "dev" || got[3].PID != 42 {
		t.Errorf("user/pid not read: %+v", got)
	}
	if _, err := parseServices("not json"); err == nil {
		t.Error("want an error for bad output")
	}
}
