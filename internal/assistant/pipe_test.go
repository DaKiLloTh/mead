package assistant

import (
	"io"
	"strings"
)

// A hand-driven connection for testing rpc: the test feeds what the agent
// would write, and reads what mead wrote.
type pipeR struct {
	r *io.PipeReader
	w *io.PipeWriter
}

func (p *pipeR) feed(s string) { _, _ = p.w.Write([]byte(s)) }
func (p *pipeR) close()        { p.w.Close() }

type pipeW struct{ lines chan string }

func (w *pipeW) Write(b []byte) (int, error) {
	w.lines <- strings.TrimSpace(string(b))
	return len(b), nil
}

func newPipe() (*pipeR, io.Writer) {
	r, w := io.Pipe()
	return &pipeR{r: r, w: w}, &pipeW{lines: make(chan string, 16)}
}
