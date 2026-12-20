package brew

import "testing"

func TestParseServices(t *testing.T) {
	// `brew services info --all --json` from Homebrew 7.0.21, cut down to the
	// fields mead reads.
	out := `[
  {"name": "redis", "running": true, "pid": 4242, "user": "dev", "status": "started", "file": "/home/dev/.config/systemd/user/sh.brew.redis.service"},
  {"name": "nginx", "running": false, "pid": null, "user": null, "status": "none", "file": "/opt/homebrew/opt/nginx/sh.brew.nginx.plist"},
  {"name": "postgresql@16", "running": false, "pid": null, "exit_code": 1, "user": "dev", "status": "error", "file": "x"}
]`
	got, err := parseServices(out, "darwin")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"redis": true, "nginx": false, "postgresql@16": false}
	if len(got) != len(want) {
		t.Fatalf("got %d services, want %d", len(got), len(want))
	}
	for _, s := range got {
		if s.Running != want[s.Name] {
			t.Errorf("%s: running = %v, want %v", s.Name, s.Running, want[s.Name])
		}
	}
	if got[0].User != "dev" || got[0].PID != 4242 || got[1].PID != 0 {
		t.Errorf("user/pid not read: %+v", got)
	}
	if got, err := parseServices("\n", "darwin"); err != nil || got == nil || len(got) != 0 {
		t.Errorf("with no services got %v, %v; want an empty list", got, err)
	}
	if _, err := parseServices("not json", "darwin"); err == nil {
		t.Error("want an error for bad output")
	}
}
