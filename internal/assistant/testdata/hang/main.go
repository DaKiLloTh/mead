// Command hang is a stand-in for a program that starts and never answers, for
// tests of mead's check. It never reads its input.
package main

import "time"

func main() { time.Sleep(10 * time.Minute) }
