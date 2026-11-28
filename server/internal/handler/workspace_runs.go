package handler

import (
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// WorkspaceRunResponse is one row of the workspace-wide run list.
type WorkspaceRunResponse struct {
	ID              string     `json:"id"`
	AutopilotID     string     `json:"autopilot_id"`
	AutopilotTitle  string     `json:"autopilot_title"`
	Source          string     `json:"source"`
	Status          string     `json:"status"`
	IssueID         *string    `json:"issue_id"`
	IssueIdentifier *string    `json:"issue_identifier"`
	IssueTitle      *string    `json:"issue_title"`
	IssueStatus     *string    `json:"issue_status"`
	TaskID          *string    `json:"task_id"`
	TriggeredAt     time.Time  `json:"triggered_at"`
	CompletedAt     *time.Time `json:"completed_at"`
	FailureReason   *string    `json:"failure_reason"`
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	v := t.String
	return &v
}

// ListWorkspaceRuns returns autopilot runs across the whole workspace, newest
// first, optionally filtered by status. Read-only view used by the workflow
// runs page.
func (h *Handler) ListWorkspaceRuns(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)

	limit := 40
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 {
		limit = v
	}
	if limit > 100 {
		limit = 100
	}
	offset := 0
	if v, err := strconv.Atoi(r.URL.Query().Get("offset")); err == nil && v >= 0 {
		offset = v
	}
	status := r.URL.Query().Get("status")

	var wsUUID pgtype.UUID
	_ = wsUUID.Scan(workspaceID)
	prefix := h.getIssuePrefix(r.Context(), wsUUID)

	rows, err := h.DB.Query(r.Context(), `
		SELECT run.id::text, run.autopilot_id::text, ap.title, run.source, run.status,
		       run.issue_id::text, i.number, i.title, i.status, run.task_id::text,
		       run.triggered_at, run.completed_at, run.failure_reason
		FROM autopilot_run run
		JOIN autopilot ap ON ap.id = run.autopilot_id
		LEFT JOIN issue i ON i.id = run.issue_id
		WHERE ap.workspace_id = $1::uuid
		  AND ($2 = '' OR run.status = $2)
		ORDER BY run.triggered_at DESC
		LIMIT $3 OFFSET $4`, workspaceID, status, limit, offset)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list runs")
		return
	}
	defer rows.Close()

	out := make([]WorkspaceRunResponse, 0, limit)
	for rows.Next() {
		var item WorkspaceRunResponse
		var issueID, issueTitle, issueStatus, taskID, failure pgtype.Text
		var issueNumber pgtype.Int4
		var completedAt pgtype.Timestamptz
		if err := rows.Scan(
			&item.ID, &item.AutopilotID, &item.AutopilotTitle, &item.Source, &item.Status,
			&issueID, &issueNumber, &issueTitle, &issueStatus, &taskID,
			&item.TriggeredAt, &completedAt, &failure,
		); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to read runs")
			return
		}
		item.IssueID = textPtr(issueID)
		if issueNumber.Valid {
			identifier := prefix + "-" + strconv.Itoa(int(issueNumber.Int32))
			item.IssueIdentifier = &identifier
		}
		item.IssueTitle = textPtr(issueTitle)
		item.IssueStatus = textPtr(issueStatus)
		item.TaskID = textPtr(taskID)
		item.FailureReason = textPtr(failure)
		if completedAt.Valid {
			t := completedAt.Time
			item.CompletedAt = &t
		}
		out = append(out, item)
	}

	if err := rows.Err(); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to read runs")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"runs": out, "limit": limit, "offset": offset})
}
