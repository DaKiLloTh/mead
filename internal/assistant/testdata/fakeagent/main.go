// Command fakeagent is a stand-in for an ACP agent, for tests. It never talks
// to a model. What it does depends on the words in the user's message:
//
//	hello          a reply in two chunks
//	search NAME    calls mead's search tool over MCP and reports what it got
//	install NAME   calls mead's install tool over MCP and reports what it got
//	uimap WORDS    calls ui_map over MCP
//	uiopen VIEW    calls ui_open_view over MCP
//	uipoint ID TIP calls ui_point over MCP (the tip is the rest of the line)
//	uipointlater ID TIP waits 6 seconds, then calls ui_point (time to open a dialog first)
//	scanproject P  calls scan_project over MCP on the folder P
//	plan           sends a plan
//	permission     asks to run a command, and reports the answer
//	mcpperm        asks to use a mead tool, and reports the answer
//	fs             asks to read a file, and reports the answer
//	terminal       asks to run a command, and reports the answer
//	slow           waits for a cancel, then ends the turn as cancelled
//	stubborn       ignores cancel for ever
//	fail           answers the prompt with an error
//	crash          exits
//	child          starts a sleeping child and writes its pid to $FAKEAGENT_PIDFILE
//
// With FAKEAGENT_MCP set it answers "initialize" like an MCP server (a date
// as the protocol version), to test that mead can tell it from an ACP agent.
// With FAKEAGENT_ENV set to NAME it logs the value of that variable, and with
// FAKEAGENT_PWD it logs HOME.
//
// It writes what it was asked to $FAKEAGENT_LOG, one line each, if that is set.
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

type msg struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   json.RawMessage `json:"error,omitempty"`
}

var (
	out     = bufio.NewWriter(os.Stdout)
	outMu   sync.Mutex
	nextID  = 100
	waiters = map[string]chan msg{}
	wmu     sync.Mutex
	cancel  = make(chan struct{}, 1)
	mcpSrv  struct {
		Command string   `json:"command"`
		Args    []string `json:"args"`
	}
	session = "sess-1"
)

func logLine(s string) {
	if p := os.Getenv("FAKEAGENT_LOG"); p != "" {
		f, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err == nil {
			fmt.Fprintln(f, s)
			f.Close()
		}
	}
}

func send(m msg) {
	m.JSONRPC = "2.0"
	b, _ := json.Marshal(m)
	outMu.Lock()
	defer outMu.Unlock()
	out.Write(b)
	out.WriteByte('\n')
	out.Flush()
}

func notify(method string, params any) {
	b, _ := json.Marshal(params)
	send(msg{Method: method, Params: b})
}

func update(u map[string]any) {
	notify("session/update", map[string]any{"sessionId": session, "update": u})
}

func text(s string) {
	update(map[string]any{"sessionUpdate": "agent_message_chunk", "content": map[string]string{"type": "text", "text": s}})
}

// ask sends a request to mead and waits for its answer.
func ask(method string, params any) msg {
	wmu.Lock()
	nextID++
	id := fmt.Sprint(nextID)
	ch := make(chan msg, 1)
	waiters[id] = ch
	wmu.Unlock()
	b, _ := json.Marshal(params)
	send(msg{ID: json.RawMessage(id), Method: method, Params: b})
	return <-ch
}

func main() {
	logLine("started " + strings.Join(os.Args[1:], " "))
	if n := os.Getenv("FAKEAGENT_ENV"); n != "" {
		logLine("env " + n + "=" + os.Getenv(n))
	}
	logLine("home " + os.Getenv("HOME"))
	logLine("path " + os.Getenv("PATH"))
	r := bufio.NewReaderSize(os.Stdin, 1<<16)
	for {
		line, err := r.ReadBytes('\n')
		if len(line) > 0 {
			var m msg
			if json.Unmarshal(line, &m) == nil {
				handle(m)
			}
		}
		if err != nil {
			return
		}
	}
}

func handle(m msg) {
	hasID := len(m.ID) > 0
	switch {
	case m.Method == "" && hasID:
		wmu.Lock()
		ch := waiters[string(m.ID)]
		wmu.Unlock()
		if ch != nil {
			ch <- m
		}
	case m.Method == "initialize":
		logLine("initialize " + string(m.Params))
		if os.Getenv("FAKEAGENT_MCP") != "" {
			reply(m, map[string]any{"protocolVersion": "2024-11-05", "serverInfo": map[string]string{"name": "mcp"}})
			return
		}
		if d := os.Getenv("FAKEAGENT_INIT_DELAY"); d != "" {
			if dur, err := time.ParseDuration(d); err == nil {
				time.Sleep(dur)
			}
		}
		reply(m, map[string]any{
			"protocolVersion":   1,
			"agentCapabilities": map[string]any{"promptCapabilities": map[string]bool{}},
			"agentInfo":         map[string]string{"name": "fakeagent", "title": "Fake Agent", "version": "0"},
			"authMethods":       []any{},
		})
	case m.Method == "session/new":
		logLine("session/new " + string(m.Params))
		var p struct {
			MCP []struct {
				Command string   `json:"command"`
				Args    []string `json:"args"`
			} `json:"mcpServers"`
		}
		json.Unmarshal(m.Params, &p)
		if os.Getenv("FAKEAGENT_AUTH") != "" {
			send(msg{ID: m.ID, Error: json.RawMessage(`{"code":-32000,"message":"auth_required"}`)})
			return
		}
		if len(p.MCP) > 0 {
			mcpSrv.Command, mcpSrv.Args = p.MCP[0].Command, p.MCP[0].Args
		}
		reply(m, map[string]string{"sessionId": session})
	case m.Method == "session/cancel":
		logLine("session/cancel")
		select {
		case cancel <- struct{}{}:
		default:
		}
	case m.Method == "session/prompt":
		go prompt(m)
	case hasID:
		send(msg{ID: m.ID, Error: json.RawMessage(`{"code":-32601,"message":"method not found"}`)})
	}
}

func reply(m msg, result any) {
	b, _ := json.Marshal(result)
	send(msg{ID: m.ID, Result: b})
}

func end(m msg, reason string) { reply(m, map[string]string{"stopReason": reason}) }

func prompt(m msg) {
	var p struct {
		Prompt []struct {
			Text string `json:"text"`
		} `json:"prompt"`
	}
	json.Unmarshal(m.Params, &p)
	in := ""
	if len(p.Prompt) > 0 {
		in = p.Prompt[0].Text
	}
	if strings.Contains(in, "You are the assistant inside mead") {
		logLine("preamble")
	}
	if i := strings.Index(in, "<screen>\n"); i >= 0 {
		if j := strings.Index(in, "\n</screen>"); j > i {
			logLine("screen " + strings.ReplaceAll(in[i+len("<screen>\n"):j], "\n", " | "))
		}
	}
	if i := strings.LastIndex(in, "The user says:\n"); i >= 0 {
		in = in[i+len("The user says:\n"):]
	}
	logLine("prompt " + in)
	word, arg, _ := strings.Cut(strings.TrimSpace(in), " ")
	switch word {
	case "hello":
		text("Hello ")
		text("from the fake agent.")
		end(m, "end_turn")
	case "long":
		n, _ := strconv.Atoi(arg)
		for i := 0; i < n; i++ {
			text("tok ")
		}
		end(m, "end_turn")
	case "search", "install":
		tool(m, word, arg)
	case "uimap":
		toolWith(m, "ui_map", arg, map[string]any{"query": arg})
	case "uiopen":
		toolWith(m, "ui_open_view", arg, map[string]any{"view": arg})
	case "uipoint":
		id, tip, _ := strings.Cut(arg, " ")
		toolWith(m, "ui_point", id, map[string]any{"id": id, "tip": tip})
	case "uipointlater":
		id, tip, _ := strings.Cut(arg, " ")
		time.Sleep(6 * time.Second)
		toolWith(m, "ui_point", id, map[string]any{"id": id, "tip": tip})
	case "scanproject":
		toolWith(m, "scan_project", arg, map[string]any{"path": arg})
	case "plan":
		update(map[string]any{"sessionUpdate": "plan", "entries": []map[string]string{
			{"content": "Look it up", "priority": "high", "status": "completed"},
			{"content": "Suggest it", "priority": "medium", "status": "in_progress"},
		}})
		end(m, "end_turn")
	case "permission", "mcpperm":
		title, kind := "Run rm -rf /", "execute"
		if word == "mcpperm" {
			title, kind = "mcp__mead__search", "other"
		}
		r := ask("session/request_permission", map[string]any{
			"sessionId": session,
			"toolCall":  map[string]any{"toolCallId": "p1", "title": title, "kind": kind},
			"options": []map[string]string{
				{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
				{"optionId": "always", "name": "Always", "kind": "allow_always"},
				{"optionId": "no", "name": "Reject", "kind": "reject_once"},
			},
		})
		text("permission answer: " + string(r.Result))
		end(m, "end_turn")
	case "fs", "terminal":
		method, params := "fs/read_text_file", map[string]any{"sessionId": session, "path": "/etc/hosts"}
		if word == "terminal" {
			method, params = "terminal/create", map[string]any{"sessionId": session, "command": "ls", "args": []string{"-la"}}
		}
		r := ask(method, params)
		text(word + " answer: " + string(r.Error) + string(r.Result))
		end(m, "end_turn")
	case "slow":
		text("working")
		select {
		case <-cancel:
			end(m, "cancelled")
		case <-time.After(30 * time.Second):
			end(m, "end_turn")
		}
	case "stubborn":
		time.Sleep(time.Hour)
	case "fail":
		send(msg{ID: m.ID, Error: json.RawMessage(`{"code":-32603,"message":"the model is down"}`)})
	case "crash":
		fmt.Fprintln(os.Stderr, "fakeagent: crashing on purpose")
		os.Exit(3)
	case "child":
		c := exec.Command("sleep", "300")
		c.Start()
		os.WriteFile(os.Getenv("FAKEAGENT_PIDFILE"), []byte(fmt.Sprint(c.Process.Pid)), 0o600)
		text("child started")
		end(m, "end_turn")
	default:
		text("I don't know " + word)
		end(m, "end_turn")
	}
}

// tool calls one of mead's tools over MCP, as an agent would, and reports it.
func tool(m msg, name, pkg string) {
	args := map[string]any{"query": pkg}
	if name == "install" {
		args = map[string]any{"name": pkg}
	}
	toolWith(m, name, pkg, args)
}

// toolWith calls one of mead's tools with the given arguments and reports
// what came back.
func toolWith(m msg, name, pkg string, args map[string]any) {
	update(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t1", "title": name + " " + pkg, "kind": "other", "status": "pending"})
	update(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "in_progress"})
	res, isErr, err := callMCP(name, args)
	status := "completed"
	if err != nil || isErr {
		status = "failed"
	}
	update(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": status})
	if err != nil {
		text("mcp error: " + err.Error())
	} else {
		text("mcp result: " + res)
	}
	end(m, "end_turn")
}

// callMCP starts the MCP server from session/new, as an agent does, and calls
// one tool on it. MCP over stdio is one JSON message a line.
func callMCP(tool string, args map[string]any) (string, bool, error) {
	if mcpSrv.Command == "" {
		return "", false, fmt.Errorf("no MCP server was offered")
	}
	cmd := exec.Command(mcpSrv.Command, mcpSrv.Args...)
	cmd.Stderr = os.Stderr
	in, _ := cmd.StdinPipe()
	outp, _ := cmd.StdoutPipe()
	if err := cmd.Start(); err != nil {
		return "", false, err
	}
	defer func() { in.Close(); cmd.Process.Kill(); cmd.Wait() }()
	rd := bufio.NewReaderSize(outp, 1<<20)
	write := func(v any) {
		b, _ := json.Marshal(v)
		in.Write(append(b, '\n'))
	}
	read := func(id int) (map[string]any, error) {
		for {
			line, err := rd.ReadBytes('\n')
			if err != nil {
				return nil, err
			}
			var r map[string]any
			if json.Unmarshal(bytes.TrimSpace(line), &r) != nil {
				continue
			}
			if v, ok := r["id"].(float64); ok && int(v) == id {
				return r, nil
			}
		}
	}
	write(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": map[string]any{
		"protocolVersion": "2025-06-18", "capabilities": map[string]any{}, "clientInfo": map[string]string{"name": "fakeagent", "version": "0"}}})
	if _, err := read(1); err != nil {
		return "", false, err
	}
	write(map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"})
	write(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": tool, "arguments": args}})
	r, err := read(2)
	if err != nil {
		return "", false, err
	}
	if e, ok := r["error"].(map[string]any); ok {
		return "", false, fmt.Errorf("%v", e["message"])
	}
	result, _ := r["result"].(map[string]any)
	var sb strings.Builder
	if content, ok := result["content"].([]any); ok {
		for _, c := range content {
			if cm, ok := c.(map[string]any); ok {
				sb.WriteString(fmt.Sprint(cm["text"]))
			}
		}
	}
	isErr, _ := result["isError"].(bool)
	return sb.String(), isErr, nil
}
