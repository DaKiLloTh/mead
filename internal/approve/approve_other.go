//go:build !darwin

package approve

func ask(string) (bool, error) { return false, ErrUnavailable }
