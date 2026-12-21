package brew

import (
	"context"
	"strings"
)

// Doctor is what `brew doctor` warns about, or nothing if all is well.
func Doctor(ctx context.Context) ([]string, error) {
	out, err := RunBrew(ctx, "doctor")
	if err == nil {
		return doctorWarnings(out), nil
	}
	// It exits with an error when it has warnings, which is an answer.
	if warnings := doctorWarnings(err.Error()); len(warnings) > 0 {
		return warnings, nil
	}
	return nil, err
}

// doctorWarnings splits brew doctor's output into its warnings, leaving out
// the note above them.
func doctorWarnings(out string) []string {
	warnings := []string{}
	for i, part := range strings.Split("\n"+out, "\nWarning: ") {
		if part = strings.TrimSpace(part); i > 0 && part != "" {
			warnings = append(warnings, part)
		}
	}
	return warnings
}
