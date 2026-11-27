package daemon

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
)

const leaderContextStart = "<!-- session-wall-leader:v1\n"
const leaderContextEnd = "\n-->\n\n"

func codexVisibleUserText(text string) string {
	if !strings.HasPrefix(text, leaderContextStart) {
		return text
	}
	end := strings.Index(text, leaderContextEnd)
	if end < 0 || end > 32*1024 {
		return text
	}
	var context struct {
		Kind    string `json:"kind"`
		Version int    `json:"version"`
		Leader  string `json:"leader_id"`
	}
	if json.Unmarshal([]byte(text[len(leaderContextStart):end]), &context) != nil || context.Kind != "session-wall-leader" || context.Version != 1 || !codexThreadIDPattern.MatchString(context.Leader) {
		return text
	}
	return text[end+len(leaderContextEnd):]
}

func codexMessageLengthOK(message string) bool {
	return len(message) <= 48*1024 && len(codexVisibleUserText(message)) <= codexMessageTextMax
}

type CodexDelegationEvent struct {
	ID          string `json:"id"`
	Source      string `json:"source_thread_id"`
	Target      string `json:"target_thread_id"`
	Kind        string `json:"kind"`
	Status      string `json:"status"`
	CreatedAtMS int64  `json:"created_at_ms"`
}

func unwrapCodexResult(value any) any {
	for depth := 0; depth < 8; depth++ {
		if text, ok := value.(string); ok {
			var next any
			if json.Unmarshal([]byte(text), &next) != nil {
				return value
			}
			value = next
			continue
		}
		object, ok := value.(map[string]any)
		if !ok {
			return value
		}
		if object["isError"] == true {
			return object
		}
		content, ok := object["content"].([]any)
		if !ok {
			return value
		}
		var next any
		for _, part := range content {
			if p, ok := part.(map[string]any); ok {
				if text, ok := p["text"].(string); ok && json.Unmarshal([]byte(text), &next) == nil {
					break
				}
			}
		}
		if next == nil {
			return value
		}
		value = next
	}
	return value
}

func codexEventTargets(value any) []string {
	seen := map[string]bool{}
	var walk func(any)
	walk = func(value any) {
		switch v := value.(type) {
		case map[string]any:
			for key, item := range v {
				if key == "threadId" || key == "thread_id" {
					if id, ok := item.(string); ok && codexThreadIDPattern.MatchString(id) {
						seen[id] = true
					}
				}
				if key == "thread" {
					if thread, ok := item.(map[string]any); ok {
						if id, ok := thread["id"].(string); ok && codexThreadIDPattern.MatchString(id) {
							seen[id] = true
						}
					}
				}
				walk(item)
			}
		case []any:
			for _, item := range v {
				walk(item)
			}
		}
	}
	walk(value)
	ids := []string{}
	for id := range seen {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return ids
}

func codexDelegationEvents(source, id string, at int64, raw json.RawMessage) []CodexDelegationEvent {
	var item struct {
		Tool      string `json:"tool"`
		Status    string `json:"status"`
		Arguments any    `json:"arguments"`
		Result    any    `json:"result"`
	}
	if json.Unmarshal(raw, &item) != nil {
		return nil
	}
	kind := ""
	switch {
	case strings.HasSuffix(item.Tool, "send_message_to_thread"):
		kind = "dispatch"
	case strings.HasSuffix(item.Tool, "create_thread"):
		kind = "create"
	case strings.HasSuffix(item.Tool, "wait_threads"), strings.HasSuffix(item.Tool, "read_thread"):
		kind = "reply"
	default:
		return nil
	}
	result := unwrapCodexResult(item.Result)
	status := item.Status
	if object, ok := result.(map[string]any); ok && object["isError"] == true {
		status = "failed"
	}
	var targets []string
	if kind == "create" {
		targets = codexEventTargets(result)
	} else {
		targets = codexEventTargets(unwrapCodexResult(item.Arguments))
		if len(targets) == 0 {
			targets = codexEventTargets(result)
		}
	}
	if len(targets) == 0 {
		if kind != "create" {
			return nil
		}
		targets = []string{""}
		if status == "completed" {
			status = "pending"
		}
	}
	events := []CodexDelegationEvent{}
	for _, target := range targets {
		if target != source {
			events = append(events, CodexDelegationEvent{ID: id + ":" + target, Source: source, Target: target, Kind: kind, Status: status, CreatedAtMS: at})
		}
	}
	return events
}

func readCodexDelegationEvents(ctx context.Context, home, id string) ([]CodexDelegationEvent, error) {
	query := `SELECT item_id,created_at_ms,item_json FROM thread_items WHERE thread_id=` + sqliteStringLiteral(id) + ` AND item_type='mcpToolCall' ORDER BY rollout_ordinal DESC LIMIT 60;`
	output, err := exec.CommandContext(ctx, "sqlite3", "-readonly", "-json", filepath.Join(home, "thread_history_1.sqlite"), query).Output()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(string(output)) == "" {
		return []CodexDelegationEvent{}, nil
	}
	var rows []struct {
		ID   string `json:"item_id"`
		At   int64  `json:"created_at_ms"`
		JSON string `json:"item_json"`
	}
	if err := json.Unmarshal(output, &rows); err != nil {
		return nil, err
	}
	events := []CodexDelegationEvent{}
	for _, row := range rows {
		events = append(events, codexDelegationEvents(id, row.ID, row.At, json.RawMessage(row.JSON))...)
	}
	return events, nil
}

func NewCodexDelegationEventsHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if !localCatalogOrigin(origin) {
			http.Error(w, "origin not allowed", http.StatusForbidden)
			return
		}
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		id := r.URL.Query().Get("thread_id")
		if !codexThreadIDPattern.MatchString(id) {
			http.Error(w, "invalid thread id", http.StatusBadRequest)
			return
		}
		events, err := readCodexDelegationEvents(r.Context(), defaultCodexHome(), id)
		if err != nil {
			http.Error(w, fmt.Sprint(err), http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string]any{"events": events})
	})
}
