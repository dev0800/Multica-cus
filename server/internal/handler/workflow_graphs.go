package handler

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Workflow graph engine — phase 1 (read + create). Nodes and edges are stored
// by key inside the graph so a client can round-trip a canvas without knowing
// row ids.

type graphStageResponse struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Position int    `json:"position"`
}

type graphNodeResponse struct {
	ID           string  `json:"id"`
	Key          string  `json:"key"`
	Title        string  `json:"title"`
	Kind         string  `json:"kind"`
	HandlerType  string  `json:"handler_type"`
	HandlerID    *string `json:"handler_id"`
	Instructions string  `json:"instructions"`
	StageID      *string `json:"stage_id"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
}

type graphEdgeResponse struct {
	ID        string `json:"id"`
	From      string `json:"from"` // node key
	To        string `json:"to"`   // node key
	Kind      string `json:"kind"`
	Condition string `json:"condition"`
	Label     string `json:"label"`
}

type graphSummaryResponse struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Status      string    `json:"status"`
	Version     int       `json:"version"`
	NodeCount   int       `json:"node_count"`
	RunCount    int       `json:"run_count"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type graphDetailResponse struct {
	ID          string               `json:"id"`
	Name        string               `json:"name"`
	Description string               `json:"description"`
	Status      string               `json:"status"`
	Version     int                  `json:"version"`
	Stages      []graphStageResponse `json:"stages"`
	Nodes       []graphNodeResponse  `json:"nodes"`
	Edges       []graphEdgeResponse  `json:"edges"`
}

func textOrNil(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	v := t.String
	return &v
}

// ListWorkflowGraphs returns the workspace's node-graph workflows.
func (h *Handler) ListWorkflowGraphs(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)

	rows, err := h.DB.Query(r.Context(), `
		SELECT g.id::text, g.name, g.description, g.status, g.version, g.updated_at,
		       (SELECT count(*) FROM workflow_node n WHERE n.graph_id = g.id),
		       (SELECT count(*) FROM workflow_graph_run run WHERE run.graph_id = g.id)
		FROM workflow_graph g
		WHERE g.workspace_id = $1::uuid
		ORDER BY g.updated_at DESC`, workspaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list workflow graphs")
		return
	}
	defer rows.Close()

	out := make([]graphSummaryResponse, 0)
	for rows.Next() {
		var item graphSummaryResponse
		if err := rows.Scan(&item.ID, &item.Name, &item.Description, &item.Status, &item.Version,
			&item.UpdatedAt, &item.NodeCount, &item.RunCount); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to read workflow graphs")
			return
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to read workflow graphs")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"graphs": out})
}

// GetWorkflowGraph returns one graph with its stages, nodes and edges.
func (h *Handler) GetWorkflowGraph(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)
	graphID := chi.URLParam(r, "id")

	var detail graphDetailResponse
	err := h.DB.QueryRow(r.Context(), `
		SELECT id::text, name, description, status, version
		FROM workflow_graph
		WHERE id = $1::uuid AND workspace_id = $2::uuid`, graphID, workspaceID,
	).Scan(&detail.ID, &detail.Name, &detail.Description, &detail.Status, &detail.Version)
	if err != nil {
		writeError(w, http.StatusNotFound, "workflow graph not found")
		return
	}

	detail.Stages = []graphStageResponse{}
	stageRows, err := h.DB.Query(r.Context(), `
		SELECT id::text, name, position FROM workflow_stage
		WHERE graph_id = $1::uuid ORDER BY position, name`, graphID)
	if err == nil {
		defer stageRows.Close()
		for stageRows.Next() {
			var s graphStageResponse
			if err := stageRows.Scan(&s.ID, &s.Name, &s.Position); err == nil {
				detail.Stages = append(detail.Stages, s)
			}
		}
	}

	detail.Nodes = []graphNodeResponse{}
	nodeRows, err := h.DB.Query(r.Context(), `
		SELECT id::text, key, title, kind, handler_type, handler_id::text, instructions,
		       stage_id::text, position_x, position_y
		FROM workflow_node WHERE graph_id = $1::uuid ORDER BY position_y, key`, graphID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to read workflow nodes")
		return
	}
	defer nodeRows.Close()
	nodeKey := map[string]string{}
	for nodeRows.Next() {
		var n graphNodeResponse
		var handlerID, stageID pgtype.Text
		if err := nodeRows.Scan(&n.ID, &n.Key, &n.Title, &n.Kind, &n.HandlerType,
			&handlerID, &n.Instructions, &stageID, &n.X, &n.Y); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to read workflow nodes")
			return
		}
		n.HandlerID = textOrNil(handlerID)
		n.StageID = textOrNil(stageID)
		nodeKey[n.ID] = n.Key
		detail.Nodes = append(detail.Nodes, n)
	}

	detail.Edges = []graphEdgeResponse{}
	edgeRows, err := h.DB.Query(r.Context(), `
		SELECT id::text, from_node::text, to_node::text, kind, condition, label
		FROM workflow_edge WHERE graph_id = $1::uuid ORDER BY id`, graphID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to read workflow edges")
		return
	}
	defer edgeRows.Close()
	for edgeRows.Next() {
		var e graphEdgeResponse
		var fromID, toID string
		if err := edgeRows.Scan(&e.ID, &fromID, &toID, &e.Kind, &e.Condition, &e.Label); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to read workflow edges")
			return
		}
		e.From = nodeKey[fromID]
		e.To = nodeKey[toID]
		detail.Edges = append(detail.Edges, e)
	}

	writeJSON(w, http.StatusOK, detail)
}

type graphCreateRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Stages      []struct {
		Name string `json:"name"`
	} `json:"stages"`
	Nodes []struct {
		Key          string  `json:"key"`
		Title        string  `json:"title"`
		Kind         string  `json:"kind"`
		HandlerType  string  `json:"handler_type"`
		HandlerID    *string `json:"handler_id"`
		Instructions string  `json:"instructions"`
		StageIndex   *int    `json:"stage_index"`
		X            float64 `json:"x"`
		Y            float64 `json:"y"`
	} `json:"nodes"`
	Edges []struct {
		From      string `json:"from"`
		To        string `json:"to"`
		Kind      string `json:"kind"`
		Condition string `json:"condition"`
		Label     string `json:"label"`
	} `json:"edges"`
}

// CreateWorkflowGraph creates a graph together with its stages, nodes and edges.
func (h *Handler) CreateWorkflowGraph(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}

	var req graphCreateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}

	var graphID string
	err := h.DB.QueryRow(r.Context(), `
		INSERT INTO workflow_graph (workspace_id, name, description, created_by_type, created_by_id)
		VALUES ($1::uuid, $2, $3, 'member', $4::uuid)
		RETURNING id::text`, workspaceID, req.Name, req.Description, userID).Scan(&graphID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create workflow graph")
		return
	}

	fail := func(msg string) {
		_, _ = h.DB.Exec(r.Context(), `DELETE FROM workflow_graph WHERE id = $1::uuid`, graphID)
		writeError(w, http.StatusInternalServerError, msg)
	}

	stageIDs := make([]string, len(req.Stages))
	for i, stage := range req.Stages {
		if err := h.DB.QueryRow(r.Context(), `
			INSERT INTO workflow_stage (graph_id, name, position)
			VALUES ($1::uuid, $2, $3) RETURNING id::text`, graphID, stage.Name, i,
		).Scan(&stageIDs[i]); err != nil {
			fail("failed to create workflow stage")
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
			fail("failed to create workflow node")
			return
		}
		nodeIDs[node.Key] = nodeID
	}

	for _, edge := range req.Edges {
		from, okFrom := nodeIDs[edge.From]
		to, okTo := nodeIDs[edge.To]
		if !okFrom || !okTo {
			fail("edge references an unknown node")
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
			fail("failed to create workflow edge")
			return
		}
	}

	writeJSON(w, http.StatusCreated, map[string]string{"id": graphID})
}
