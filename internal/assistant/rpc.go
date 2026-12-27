package assistant

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// ACP is JSON-RPC 2.0, one message per line, over the agent's standard input
// and output.

// Standard JSON-RPC error codes.
const (
	codeMethodNotFound = -32601
	codeInvalidParams  = -32602
	// codeRefused is for a request mead won't allow.
	codeRefused = -32000
)

// rpcError is an error the other side sent.
type rpcError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *rpcError) Error() string { return e.Message }

type message struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

var errClosed = errors.New("the agent stopped")

// rpc is one JSON-RPC connection.
type rpc struct {
	w       io.Writer
	wmu     sync.Mutex
	mu      sync.Mutex
	next    int64
	pending map[string]chan message
	closed  bool
	done    chan struct{}
	// onRequest answers a request from the agent. onNotify handles a
	// notification; both are called in the order messages arrive, and
	// requests run on their own goroutine so a slow one doesn't hold up
	// updates.
	onRequest func(method string, params json.RawMessage) (any, *rpcError)
	onNotify  func(method string, params json.RawMessage)
}

func newRPC(w io.Writer) *rpc {
	return &rpc{w: w, pending: map[string]chan message{}, done: make(chan struct{})}
}

func (c *rpc) send(m message) error {
	m.JSONRPC = "2.0"
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	c.wmu.Lock()
	defer c.wmu.Unlock()
	_, err = c.w.Write(append(b, '\n'))
	return err
}

// call sends a request and waits for the answer, decoding it into out.
func (c *rpc) call(ctx context.Context, method string, params, out any) error {
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return errClosed
	}
	c.next++
	id := fmt.Sprint(c.next)
	ch := make(chan message, 1)
	c.pending[id] = ch
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
	}()
	if err := c.send(message{ID: json.RawMessage(id), Method: method, Params: raw}); err != nil {
		return err
	}
	select {
	case m := <-ch:
		if m.Error != nil {
			return m.Error
		}
		if out != nil && len(m.Result) > 0 {
			return json.Unmarshal(m.Result, out)
		}
		return nil
	case <-c.done:
		return errClosed
	case <-ctx.Done():
		return ctx.Err()
	}
}

// notify sends a notification, which has no answer.
func (c *rpc) notify(method string, params any) error {
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	return c.send(message{Method: method, Params: raw})
}

// serve reads messages until the agent closes its output.
func (c *rpc) serve(r io.Reader) {
	defer func() {
		c.mu.Lock()
		c.closed = true
		c.mu.Unlock()
		close(c.done)
	}()
	br := bufio.NewReaderSize(r, 1<<16)
	for {
		line, err := br.ReadBytes('\n')
		if len(line) > 0 {
			c.dispatch(line)
		}
		if err != nil {
			return
		}
	}
}

func (c *rpc) dispatch(line []byte) {
	var m message
	if json.Unmarshal(line, &m) != nil {
		return // not JSON: some agents print log lines
	}
	hasID := len(m.ID) > 0 && string(m.ID) != "null"
	switch {
	case m.Method != "" && hasID:
		go func() {
			result, rerr := c.onRequest(m.Method, m.Params)
			reply := message{ID: m.ID}
			if rerr != nil {
				reply.Error = rerr
			} else {
				b, _ := json.Marshal(result)
				reply.Result = b
			}
			_ = c.send(reply)
		}()
	case m.Method != "":
		if c.onNotify != nil {
			c.onNotify(m.Method, m.Params)
		}
	case hasID:
		c.mu.Lock()
		ch := c.pending[string(m.ID)]
		c.mu.Unlock()
		if ch != nil {
			// Never block the reader: a second answer to the same ID is dropped.
			select {
			case ch <- m:
			default:
			}
		}
	}
}
