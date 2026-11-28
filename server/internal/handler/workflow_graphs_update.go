package handler

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
)

// UpdateWorkflowGraph replaces a graph's stages, nodes and edges in one write.
// Graphs that already have runs are rejected: node rows are referenced by run
// history, so a replace would destroy it. Duplicating the graph is the
// supported way to keep editing after the first run.
func (h *Handler) UpdateWorkflowGraph(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)
	graphID := chi.URLParam(r, "id")

	var exists bool
	if err := h.DB.QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM workflow_graph WHERE id = $1::uuid AND workspace_id = $2::uuid)`,
		graphID, workspaceID).Scan(&exists); err != nil || !exists {
		writeError(w, http.StatusNotFound, "workflow graph not found")
		return
	}

	var runs int
	if err := h.DB.QueryRow(r.Context(), `
		SELECT count(*) FROM workflow_graph_run WHERE graph_id = $1::uuid`, graphID).Scan(&runs); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to inspect workflow graph")
		return
	}
	if runs > 0 {
		writeError(w, http.StatusConflict, "graph already has runs; duplicate it to edit")
		return
	}

	var req graphCreateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}

	if _, err := h.DB.Exec(r.Context(), `
		UPDATE workflow_graph SET name = $2, description = $3, updated_at = now()
		WHERE id = $1::uuid`, graphID, req.Name, req.Description); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update workflow graph")
		return
	}

	// Edges go first: they reference nodes with ON DELETE CASCADE, but being
	// explicit keeps the intent obvious and works if the cascade changes.
	if _, err := h.DB.Exec(r.Context(), `DELETE FROM workflow_edge WHERE graph_id = $1::uuid`, graphID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to clear workflow edges")
		return
	}
	if _, err := h.DB.Exec(r.Context(), `DELETE FROM workflow_node WHERE graph_id = $1::uuid`, graphID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to clear workflow nodes")
		return
	}
	if _, err := h.DB.Exec(r.Context(), `DELETE FROM workflow_stage WHERE graph_id = $1::uuid`, graphID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to clear workflow stages")
		return
	}

	stageIDs := make([]string, len(req.Stages))
	for i, stage := range req.Stages {
		if err := h.DB.QueryRow(r.Context(), `
			INSERT INTO workflow_stage (graph_id, name, position)
			VALUES ($1::uuid, $2, $3) RETURNING id::text`, graphID, stage.Name, i,
		).Scan(&stageIDs[i]); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create workflow stage")
			return
		}
	}

	nodeIDs := map[string]string{}
	for _, node := range req.Nodes {
		kind := node.Kind
		if kind == "" {
			kind = "agent"
		}
		handlerType := node.HandlerType
		if handlerType == "" {
			handlerType = "none"
		}
		var stageID any
		if node.StageIndex != nil && *node.StageIndex >= 0 && *node.StageIndex < len(stageIDs) {
			stageID = stageIDs[*node.StageIndex]
		}
		var nodeID string
		if err := h.DB.QueryRow(r.Context(), `
			INSERT INTO workflow_node
			  (graph_id, stage_id, key, title, kind, handler_type, handler_id, instructions, position_x, position_y)
			VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, $8, $9, $10)
			RETURNING id::text`,
			graphID, stageID, node.Key, node.Title, kind, handlerType, node.HandlerID, node.Instructions, node.X, node.Y,
		).Scan(&nodeID); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create workflow node")
			return
		}
		nodeIDs[node.Key] = nodeID
	}

	for _, edge := range req.Edges {
		from, okFrom := nodeIDs[edge.From]
		to, okTo := nodeIDs[edge.To]
		if !okFrom || !okTo {
			writeError(w, http.StatusBadRequest, "edge references an unknown node")
			return
		}
		kind := edge.Kind
		if kind == "" {
			kind = "next"
		}
		if _, err := h.DB.Exec(r.Context(), `
			INSERT INTO workflow_edge (graph_id, from_node, to_node, kind, condition, label)
			VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)`,
			graphID, from, to, kind, edge.Condition, edge.Label); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create workflow edge")
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]string{"id": graphID})
}
