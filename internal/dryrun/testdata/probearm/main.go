// Command probearm prints where an Intel Homebrew is looked for, for the build tests.
package main

import (
	"fmt"

	"mead/internal/armmove"
)

func main() { fmt.Print(armmove.DefaultPrefix()) }
