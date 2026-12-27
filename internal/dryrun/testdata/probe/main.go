// Command probe prints whether dry run is on, for the build tests.
package main

import (
	"fmt"

	"mead/internal/dryrun"
)

func main() { fmt.Print(dryrun.Enabled()) }
