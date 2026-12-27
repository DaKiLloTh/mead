// Command notacp is a stand-in for a program that is not an ACP agent, for
// tests of mead's check. It prints a line that is not JSON and exits with
// a message on its error output.
package main

import (
	"fmt"
	"os"
)

func main() {
	fmt.Println("Usage: notacp [options]")
	fmt.Fprintln(os.Stderr, "notacp: this is not an agent")
	os.Exit(2)
}
