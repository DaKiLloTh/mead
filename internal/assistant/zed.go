package assistant

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
)

// Zed downloads the agents it offers into
// ~/Library/Application Support/Zed/external_agents/registry/<id>/v_<version>_<hash>/
// and lists them in registry.json next to them. mead uses those copies so
// anyone with Zed already has an assistant. It never downloads anything for
// them, and it never changes Zed's folder.

// zedRegistry is the folder Zed keeps downloaded agents in.
func zedRegistry(home string) string {
	return filepath.Join(home, "Library", "Application Support", "Zed", "external_agents", "registry")
}

// zedEntry is what registry.json says about one agent: its name, and the
// program and arguments of its download for this Mac.
type zedEntry struct {
	name string
	cmd  string
	args []string
}

func readZedRegistry(root string) map[string]zedEntry {
	out := map[string]zedEntry{}
	data, err := os.ReadFile(filepath.Join(root, "registry.json"))
	if err != nil {
		return out
	}
	var doc struct {
		Agents []struct {
			ID           string `json:"id"`
			Name         string `json:"name"`
			Distribution struct {
				Binary map[string]struct {
					Cmd  string   `json:"cmd"`
					Args []string `json:"args"`
				} `json:"binary"`
			} `json:"distribution"`
		} `json:"agents"`
	}
	if json.Unmarshal(data, &doc) != nil {
		return out
	}
	platform := "darwin-x86_64"
	if runtime.GOARCH == "arm64" {
		platform = "darwin-aarch64"
	}
	for _, a := range doc.Agents {
		e := zedEntry{name: a.Name}
		if b, ok := a.Distribution.Binary[platform]; ok {
			e.cmd, e.args = strings.TrimPrefix(b.Cmd, "./"), b.Args
		}
		out[a.ID] = e
	}
	return out
}

// versionParts reads "v_0.118.1_hash_hash" as [0 118 1]. Anything else is nil.
func versionParts(dir string) []int {
	fields := strings.Split(dir, "_")
	if len(fields) < 2 || fields[0] != "v" {
		return nil
	}
	var parts []int
	for _, f := range strings.Split(fields[1], ".") {
		n, err := strconv.Atoi(f)
		if err != nil {
			return nil
		}
		parts = append(parts, n)
	}
	return parts
}

func compareVersions(a, b []int) int {
	for i := 0; i < len(a) || i < len(b); i++ {
		var x, y int
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}

// newestVersion is the folder with the highest version in dir, "" if none.
func newestVersion(dir string) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	best, bestParts := "", []int(nil)
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		parts := versionParts(e.Name())
		if parts == nil {
			continue
		}
		if best == "" || compareVersions(parts, bestParts) > 0 || (compareVersions(parts, bestParts) == 0 && e.Name() > best) {
			best, bestParts = e.Name(), parts
		}
	}
	return best
}

// zedProgram finds the program to run in a version folder: the one the
// registry names, else one called after the agent.
func zedProgram(dir, id string, e zedEntry) string {
	candidates := []string{}
	if e.cmd != "" {
		candidates = append(candidates, e.cmd)
	}
	candidates = append(candidates, id, strings.TrimSuffix(id, "-acp")+"-acp", strings.TrimSuffix(id, "-acp"))
	for _, c := range candidates {
		if p := filepath.Join(dir, c); filepath.Dir(p) == filepath.Clean(dir) && isProgram(p) {
			return p
		}
	}
	return ""
}

// DetectZed finds the agents Zed has downloaded, the newest version of each.
// The ID is "zed-" and Zed's own ID for it.
func DetectZed(home string) []Agent {
	if home == "" {
		return []Agent{}
	}
	root := zedRegistry(home)
	entries, err := os.ReadDir(root)
	if err != nil {
		return []Agent{}
	}
	registry := readZedRegistry(root)
	found := []Agent{}
	for _, e := range entries {
		if !e.IsDir() || e.Name() == "icons" || e.Name() == "npx" {
			continue
		}
		id := e.Name()
		v := newestVersion(filepath.Join(root, id))
		if v == "" {
			continue
		}
		entry := registry[id]
		prog := zedProgram(filepath.Join(root, id, v), id, entry)
		if prog == "" {
			continue
		}
		name := entry.name
		if name == "" {
			name = id
		}
		found = append(found, Agent{ID: "zed-" + id, Name: name, Path: prog, Source: SourceZed, Args: slices.Clone(entry.args)})
	}
	slices.SortFunc(found, func(a, b Agent) int { return strings.Compare(a.ID, b.ID) })
	return found
}
