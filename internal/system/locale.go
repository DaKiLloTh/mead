package system

import "strings"

// normalizeLocale turns the raw output of `defaults read -g AppleLocale`
// (e.g. "en_US\n" or "zh_Hans_CN@calendar=chinese") into a BCP-47-ish tag
// i18next can consume ("en-US", "zh-Hans-CN"): trims whitespace, drops any
// "@..." variant suffix (AppleLocale can carry calendar/currency overrides
// there that aren't part of the language tag), and swaps underscores for
// hyphens.
func normalizeLocale(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if i := strings.IndexByte(s, '@'); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	return strings.ReplaceAll(s, "_", "-")
}

// localeFromEnv reads the POSIX locale variables in their order of
// precedence and returns the first one set. The "C" and "POSIX" locales
// mean no language preference, so they count as unset. The charset
// ("en_GB.UTF-8") isn't part of the language tag.
func localeFromEnv(getenv func(string) string) string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		raw := getenv(key)
		if raw == "" {
			continue
		}
		tag, _, _ := strings.Cut(raw, ".")
		if tag == "C" || tag == "POSIX" {
			return ""
		}
		return normalizeLocale(tag)
	}
	return ""
}
