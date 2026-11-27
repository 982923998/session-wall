package daemon

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestLeaderContextDoesNotChangeVisibleUserMessage(t *testing.T) {
	text := "精确的用户输入\n第二行"
	message := leaderContextStart + `{"kind":"session-wall-leader","version":1,"leader_id":"01a08089-fb23-7d42-bfe5-89a968d8a56a"}` + leaderContextEnd + text
	if codexVisibleUserText(message) != text || !codexMessageLengthOK(message) {
		t.Fatal("valid leader envelope rejected")
	}
	if codexVisibleUserText("plain text") != "plain text" {
		t.Fatal("employee text changed")
	}
	if codexMessageLengthOK(strings.Repeat("x", codexMessageTextMax+1)) {
		t.Fatal("plain text limit changed")
	}
	data, _ := json.Marshal(map[string]any{"type": "userMessage", "id": "user", "content": []map[string]string{{"type": "text", "text": message}}})
	item, ok := normalizeCodexTranscriptItem(data)
	if !ok || item.Text != text {
		t.Fatalf("%+v", item)
	}
}

func TestDelegationEventsUseRealToolArgumentsAndResults(t *testing.T) {
	const source = "01a08089-fb23-7d42-bfe5-89a968d8a56a"
	const target = "01a08089-fb23-7d42-bfe5-89a968d8a56b"
	for _, tc := range []struct {
		tool                 string
		args, result         any
		kind, target, status string
	}{
		{"mcp__codex_app__send_message_to_thread", `{"threadId":"` + target + `"}`, nil, "dispatch", target, "completed"},
		{"create_thread", map[string]any{}, `{"content":[{"type":"text","text":"{\"threadId\":\"` + target + `\"}"}]}`, "create", target, "completed"},
		{"create_thread", map[string]any{}, map[string]any{"clientThreadId": "pending-client"}, "create", "", "pending"},
		{"read_thread", map[string]any{"threadId": target}, map[string]any{"thread": map[string]any{"id": target}}, "reply", target, "completed"},
		{"send_message_to_thread", map[string]any{"threadId": target}, `{"isError":true}`, "dispatch", target, "failed"},
	} {
		raw, _ := json.Marshal(map[string]any{"tool": tc.tool, "arguments": tc.args, "result": tc.result, "status": "completed"})
		events := codexDelegationEvents(source, "call", 123, raw)
		if len(events) != 1 || events[0].Kind != tc.kind || events[0].Target != tc.target || events[0].Status != tc.status || events[0].Source != source {
			t.Fatalf("%s: %+v", tc.tool, events)
		}
	}
	if events := codexDelegationEvents(source, "text", 123, json.RawMessage(`{"type":"agentMessage","text":"已派发"}`)); len(events) != 0 {
		t.Fatal("free text must not invent a dispatch")
	}
}

func TestDelegationInputIsVisibleWithoutExposingOtherFunctionOutputs(t *testing.T) {
	message := "<codex_delegation>\n<source_thread_id>leader</source_thread_id>\n<input>只回复回执</input>\n</codex_delegation>"
	raw, _ := json.Marshal(map[string]any{"type": "functionCallOutput", "id": "input", "output": message})
	item, ok := normalizeCodexTranscriptItem(raw)
	if !ok || item.Kind != "user" || item.Text != message || codexTurnOriginFromUserItem(raw) != "delegated" {
		t.Fatalf("native delegation not recognized: %+v", item)
	}
	for _, output := range []any{"ordinary function output", map[string]any{"private": "data"}, "<codex_delegation>missing source</codex_delegation>"} {
		raw, _ = json.Marshal(map[string]any{"type": "functionCallOutput", "output": output})
		if _, ok := normalizeCodexTranscriptItem(raw); ok {
			t.Fatal("unrelated function output exposed")
		}
	}
}
