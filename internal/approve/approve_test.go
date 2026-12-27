package approve

import (
	"os"
	"testing"
)

// The real prompt needs a person, so it only runs when asked:
//
//	MEAD_TEST_APPROVE=1 go test -run Prompt -v ./internal/approve
func TestPrompt(t *testing.T) {
	if os.Getenv("MEAD_TEST_APPROVE") == "" {
		t.Skip("shows a Touch ID prompt; set MEAD_TEST_APPROVE=1 to try it")
	}
	ok, err := Ask("test the approval prompt")
	t.Logf("approved=%v err=%v", ok, err)
}

func TestTimeoutIsShort(t *testing.T) {
	if Timeout.Minutes() > 5 {
		t.Errorf("Timeout = %v; a prompt left open shouldn't wait for long", Timeout)
	}
}

func TestDryRunApprovesWithoutAPrompt(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	ok, err := Ask("install wget")
	if err != nil || !ok {
		t.Errorf("Ask in dry run = %v, %v", ok, err)
	}
}
