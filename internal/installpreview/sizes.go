package installpreview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"mead/internal/brew"
)

const (
	// caskSizeTTL is how long a cask's download size is remembered. A
	// bottle's is kept for good, since it's named by its checksum.
	caskSizeTTL = time.Hour
	// maxBody is the most of a registry's answer mead reads.
	maxBody = 8 << 20
	// userAgent is all a size request says about mead.
	userAgent = "mead"
)

// bottleScript asks Homebrew which bottle this Mac takes: its tag, its CPU,
// its macOS and the names of all macOS releases, newest first.
const bottleScript = `t = Utils::Bottles.tag
puts t.to_s
puts t.arch
puts t.system.to_s
puts(MacOSVersion::SYMBOLS.keys.join(",")) rescue puts("")`

// bottleTags are the bottle tags this Mac can use, best first. Homebrew falls
// back to a bottle for an older macOS when there isn't one for this one.
func (p *Previewer) bottleTags(ctx context.Context) ([]string, error) {
	p.mu.Lock()
	tags := p.tags
	p.mu.Unlock()
	if tags != nil {
		return tags, nil
	}
	out, err := p.Brew(ctx, "ruby", "-e", bottleScript)
	if err != nil {
		return nil, err
	}
	tags, err = parseBottleTags(out)
	if err != nil {
		return nil, err
	}
	p.mu.Lock()
	p.tags = tags
	p.mu.Unlock()
	return tags, nil
}

func parseBottleTags(out string) ([]string, error) {
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) < 3 || strings.TrimSpace(lines[0]) == "" {
		return nil, errors.New("Homebrew didn't say which bottle this Mac uses")
	}
	tag, arch, system := strings.TrimSpace(lines[0]), strings.TrimSpace(lines[1]), strings.TrimPrefix(strings.TrimSpace(lines[2]), ":")
	tags := []string{tag}
	if len(lines) > 3 {
		prefix := ""
		if arch == "arm64" {
			prefix = "arm64_"
		}
		releases := strings.Split(strings.TrimSpace(lines[3]), ",")
		if i := slices.Index(releases, system); i >= 0 {
			for _, r := range releases[i:] {
				if t := prefix + r; !slices.Contains(tags, t) {
					tags = append(tags, t)
				}
			}
		}
	}
	return append(tags, "all"), nil
}

// plannedSize is the size brew's own plan gave, if it did.
func plannedSize(pl brew.PlannedInstall) (Bytes, bool) {
	if n, ok := brew.ParseBrewSize(pl.Size); ok {
		return known(n, SourceBrew), true
	}
	return Bytes{}, false
}

const lookupsOffReason = "mead's size lookups are turned off in Settings"

// formulaSizes works out how a formula gets installed and what it weighs.
func (p *Previewer) formulaSizes(ctx context.Context, it *Item, f *formulaInfo, pl brew.PlannedInstall, tags []string, tagsErr error) {
	fromBrew, haveBrew := plannedSize(pl)
	files := f.Bottle.Stable.Files
	if len(files) == 0 {
		it.Build, it.BuildReason = BuildSource, "Homebrew has no bottle for it, so it's built from source on this Mac"
		it.Download = unknownOr(fromBrew, haveBrew, "it's built from source, and mead doesn't measure source downloads")
		it.Disk = unknown("it's built from source, so its size isn't published")
		it.Attestation = Attestation{State: AttestationUnknown, Reason: "there's no bottle to attest"}
		return
	}
	if tagsErr != nil {
		it.Build, it.BuildReason = BuildUnknown, "mead couldn't tell which bottle this Mac uses: "+tagsErr.Error()
		it.Download, it.Disk = unknownOr(fromBrew, haveBrew, it.BuildReason), unknown(it.BuildReason)
		it.Attestation = Attestation{State: AttestationUnknown, Reason: it.BuildReason}
		return
	}
	var file struct{ URL, SHA256, tag string }
	for _, tag := range tags {
		if f, ok := files[tag]; ok {
			file.URL, file.SHA256, file.tag = f.URL, f.SHA256, tag
			break
		}
	}
	if file.URL == "" {
		it.Build, it.BuildReason = BuildSource, "Homebrew has no bottle for this Mac ("+tags[0]+"), so it's built from source"
		it.Download = unknownOr(fromBrew, haveBrew, "it's built from source, and mead doesn't measure source downloads")
		it.Disk = unknown("it's built from source, so its size isn't published")
		it.Attestation = Attestation{State: AttestationUnknown, Reason: "there's no bottle to attest"}
		return
	}
	it.Build = BuildBottle
	if !p.lookupsOn() {
		it.Download = unknownOr(fromBrew, haveBrew, lookupsOffReason)
		it.Disk = unknown(lookupsOffReason)
		it.Attestation = Attestation{State: AttestationUnknown, Reason: lookupsOffReason}
		return
	}
	res := p.bottleLookup(ctx, f, file.URL, file.SHA256, file.tag)
	switch {
	case res.hasDownload:
		it.Download = known(res.download, res.downloadSource)
	case haveBrew:
		it.Download = fromBrew
	default:
		it.Download = unknown(res.downloadWhy)
	}
	if res.hasDisk {
		it.Disk = known(res.disk, SourceManifest)
	} else {
		it.Disk = unknown(res.diskWhy)
	}
	it.Attestation = res.attestation
}

func unknownOr(b Bytes, ok bool, reason string) Bytes {
	if ok {
		return b
	}
	return unknown(reason)
}

// bottleResult is what a bottle's registry says about it.
type bottleResult struct {
	download       int64
	hasDownload    bool
	downloadSource string
	downloadWhy    string
	disk           int64
	hasDisk        bool
	diskWhy        string
	attestation    Attestation
}

// bottleLookup asks a bottle's registry for its sizes and whether it has an
// attestation, and falls back to the size the bottle's own download reports.
// A bottle is named by its checksum, so what's found is kept.
func (p *Previewer) bottleLookup(ctx context.Context, f *formulaInfo, blobURL, sha, tag string) bottleResult {
	key := "bottle:" + sha
	if sha == "" {
		key = "bottle:" + blobURL
	}
	if v, ok := p.get(key, 0); ok {
		return v.(bottleResult)
	}
	res := bottleResult{
		diskWhy:     "Homebrew's registry didn't give one",
		attestation: Attestation{State: AttestationUnknown, Reason: "Homebrew's registry didn't answer"},
	}
	u, err := url.Parse(blobURL)
	if err != nil {
		res.downloadWhy = "the bottle's address isn't valid"
		return res
	}
	registry := slices.Contains(p.RegistryHosts, u.Host)
	if i := strings.Index(u.Path, "/blobs/"); registry && i >= 0 {
		base := u.Scheme + "://" + u.Host + u.Path[:i]
		p.registryLookup(ctx, &res, base, f, sha, tag)
	} else {
		res.diskWhy = "this bottle isn't on Homebrew's registry, so it has no published installed size"
		res.attestation.Reason = "this bottle isn't on Homebrew's registry"
	}
	if !res.hasDownload {
		if n, why := p.headSize(ctx, blobURL, registry); why == "" {
			res.download, res.hasDownload, res.downloadSource = n, true, SourceBottle
		} else {
			res.downloadWhy = why
		}
	}
	if res.hasDownload {
		p.put(key, res)
	}
	return res
}

type manifestIndex struct {
	Manifests []struct {
		Digest      string            `json:"digest"`
		Annotations map[string]string `json:"annotations"`
	} `json:"manifests"`
}

// registryLookup reads a bottle's image index for its sizes, then its
// manifest for the attestation. Anything it doesn't find is left as it was.
func (p *Previewer) registryLookup(ctx context.Context, res *bottleResult, base string, f *formulaInfo, sha, tag string) {
	ver := f.pkgVersion()
	if f.Bottle.Stable.Rebuild > 0 {
		ver += "-" + strconv.Itoa(f.Bottle.Stable.Rebuild)
	}
	var idx manifestIndex
	if err := p.getJSON(ctx, base+"/manifests/"+ver, &idx, true); err != nil {
		res.diskWhy = "Homebrew's registry didn't answer (" + err.Error() + ")"
		res.attestation.Reason = res.diskWhy
		return
	}
	for _, m := range idx.Manifests {
		if m.Annotations["sh.brew.bottle.digest"] != sha || sha == "" {
			continue
		}
		if n, err := strconv.ParseInt(m.Annotations["sh.brew.bottle.size"], 10, 64); err == nil && n > 0 {
			res.download, res.hasDownload, res.downloadSource = n, true, SourceManifest
		}
		if n, err := strconv.ParseInt(m.Annotations["sh.brew.bottle.installed_size"], 10, 64); err == nil && n > 0 {
			res.disk, res.hasDisk = n, true
		} else {
			res.diskWhy = "Homebrew didn't publish an installed size for this bottle"
		}
		if m.Digest == "" {
			break
		}
		var one struct {
			Annotations map[string]string `json:"annotations"`
		}
		if err := p.getJSON(ctx, base+"/manifests/"+m.Digest, &one, false); err != nil {
			res.attestation.Reason = "Homebrew's registry didn't answer (" + err.Error() + ")"
		} else if one.Annotations["sh.brew.attestation"] != "" {
			res.attestation = Attestation{State: AttestationPublished}
		} else {
			res.attestation = Attestation{State: AttestationNone}
		}
		return
	}
	res.diskWhy = "Homebrew's registry has no record of this bottle (" + tag + ")"
	res.attestation.Reason = res.diskWhy
}

// getJSON reads a registry's JSON answer. It sends Homebrew's anonymous
// token, which the registry takes for public packages.
func (p *Previewer) getJSON(ctx context.Context, rawURL string, into any, index bool) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Authorization", "Bearer QQ==")
	accept := "application/vnd.oci.image.manifest.v1+json"
	if index {
		accept = "application/vnd.oci.image.index.v1+json"
	}
	req.Header.Set("Accept", accept)
	resp, err := p.Client.Do(req)
	if err != nil {
		return errors.New("couldn't reach " + req.URL.Host)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%s said %d", req.URL.Host, resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, maxBody)).Decode(into)
}

// headSize asks a download how big it is, without downloading it. Some
// servers refuse HEAD, so it then asks for the first byte and reads the size
// from the answer. The reason is empty when the size is known.
func (p *Previewer) headSize(ctx context.Context, rawURL string, registry bool) (int64, string) {
	host := rawURL
	if u, err := url.Parse(rawURL); err == nil {
		host = u.Host
	}
	why := ""
	for _, method := range []string{http.MethodHead, http.MethodGet} {
		req, err := http.NewRequestWithContext(ctx, method, rawURL, nil)
		if err != nil {
			return 0, "the download address isn't valid"
		}
		req.Header.Set("User-Agent", userAgent)
		req.Header.Set("Accept-Encoding", "identity")
		if registry {
			req.Header.Set("Authorization", "Bearer QQ==")
		}
		if method == http.MethodGet {
			req.Header.Set("Range", "bytes=0-0")
		}
		resp, err := p.Client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return 0, "mead stopped waiting for " + host
			}
			return 0, "couldn't reach " + host
		}
		_ = resp.Body.Close()
		switch {
		case resp.StatusCode == http.StatusPartialContent:
			if n := rangeTotal(resp.Header.Get("Content-Range")); n > 0 {
				return n, ""
			}
			why = host + " didn't say how big the download is"
		case resp.StatusCode >= 200 && resp.StatusCode < 300:
			if method == http.MethodHead && resp.ContentLength > 0 {
				return resp.ContentLength, ""
			}
			if method == http.MethodGet && resp.ContentLength > 1 {
				// It ignored the range and is sending everything.
				return resp.ContentLength, ""
			}
			why = host + " didn't say how big the download is"
		default:
			why = fmt.Sprintf("%s refused the size check (HTTP %d)", host, resp.StatusCode)
		}
	}
	return 0, why
}

// rangeTotal reads the whole size from a Content-Range such as "bytes 0-0/1234".
func rangeTotal(h string) int64 {
	i := strings.LastIndex(h, "/")
	if i < 0 {
		return 0
	}
	n, err := strconv.ParseInt(strings.TrimSpace(h[i+1:]), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

// caskSizes works out what a cask's download weighs. Homebrew doesn't publish
// what a cask takes once installed.
func (p *Previewer) caskSizes(ctx context.Context, it *Item, c *caskInfo, pl brew.PlannedInstall) {
	it.Build = BuildDownload
	it.Disk = unknown("Homebrew doesn't publish how much space a cask takes once installed")
	it.Attestation = Attestation{State: AttestationUnknown, Reason: "casks come with no build attestation"}
	if b, ok := plannedSize(pl); ok {
		it.Download = b
		return
	}
	if !p.lookupsOn() {
		it.Download = unknown(lookupsOffReason)
		return
	}
	u, why := c.downloadURL()
	if u == "" {
		it.Download = unknown(why)
		return
	}
	key := "cask:" + u
	if v, ok := p.get(key, caskSizeTTL); ok {
		it.Download = known(v.(int64), SourceCask)
		return
	}
	n, why := p.headSize(ctx, u, false)
	if why != "" {
		it.Download = unknown(why)
		return
	}
	p.put(key, n)
	it.Download = known(n, SourceCask)
}
