-- Workflow graph engine — phase 1: data model only.
-- Existing issue-workflow (status chain) stays untouched; this is an additive
-- node-graph model driven by workflow_graph / workflow_node / workflow_edge.

CREATE TABLE IF NOT EXISTS workflow_graph (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    project_id UUID REFERENCES project(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'disabled')),
    version INT NOT NULL DEFAULT 1,
    created_by_type TEXT NOT NULL CHECK (created_by_type IN ('member', 'agent')),
    created_by_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workflow_graph_workspace ON workflow_graph(workspace_id, created_at DESC);

-- Visual grouping band on the canvas ("阶段" in the reference UI).
CREATE TABLE IF NOT EXISTS workflow_stage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    graph_id UUID NOT NULL REFERENCES workflow_graph(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workflow_stage_graph ON workflow_stage(graph_id, position);

CREATE TABLE IF NOT EXISTS workflow_node (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    graph_id UUID NOT NULL REFERENCES workflow_graph(id) ON DELETE CASCADE,
    stage_id UUID REFERENCES workflow_stage(id) ON DELETE SET NULL,
    -- Stable identifier inside the graph, referenced by edges and run history.
    key TEXT NOT NULL,
    title TEXT NOT NULL,
    -- agent: hands off to an actor; wait: blocks for a human; action: system
    -- step; terminal: end of the graph.
    kind TEXT NOT NULL DEFAULT 'agent' CHECK (kind IN ('agent', 'wait', 'action', 'terminal')),
    handler_type TEXT NOT NULL DEFAULT 'none'
        CHECK (handler_type IN ('none', 'agent', 'squad', 'member', 'project_lead', 'creator')),
    handler_id UUID,
    instructions TEXT NOT NULL DEFAULT '',
    position_x DOUBLE PRECISION NOT NULL DEFAULT 0,
    position_y DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (graph_id, key)
);

CREATE INDEX IF NOT EXISTS idx_workflow_node_graph ON workflow_node(graph_id);

CREATE TABLE IF NOT EXISTS workflow_edge (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    graph_id UUID NOT NULL REFERENCES workflow_graph(id) ON DELETE CASCADE,
    from_node UUID NOT NULL REFERENCES workflow_node(id) ON DELETE CASCADE,
    to_node UUID NOT NULL REFERENCES workflow_node(id) ON DELETE CASCADE,
    -- next: the happy path; back: return edge (dashed in the UI); exception:
    -- error path taken when the source node fails.
    kind TEXT NOT NULL DEFAULT 'next' CHECK (kind IN ('next', 'back', 'exception')),
    -- Machine condition evaluated by the executor; empty means always.
    condition TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL DEFAULT '',
    UNIQUE (graph_id, from_node, to_node, kind)
);

CREATE INDEX IF NOT EXISTS idx_workflow_edge_graph ON workflow_edge(graph_id);
CREATE INDEX IF NOT EXISTS idx_workflow_edge_from ON workflow_edge(from_node);

CREATE TABLE IF NOT EXISTS workflow_graph_run (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    graph_id UUID NOT NULL REFERENCES workflow_graph(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    issue_id UUID REFERENCES issue(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
    current_node UUID REFERENCES workflow_node(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    failure_reason TEXT,
    triggered_by_type TEXT NOT NULL DEFAULT 'member',
    triggered_by_id UUID
);

CREATE INDEX IF NOT EXISTS idx_workflow_graph_run_graph
    ON workflow_graph_run(graph_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_graph_run_workspace
    ON workflow_graph_run(workspace_id, started_at DESC);

-- One row per node attempt; retries add rows with a higher attempt number.
CREATE TABLE IF NOT EXISTS workflow_node_run (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES workflow_graph_run(id) ON DELETE CASCADE,
    node_id UUID NOT NULL REFERENCES workflow_node(id) ON DELETE CASCADE,
    attempt INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'completed', 'failed', 'skipped')),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    output TEXT,
    error TEXT,
    task_id UUID,
    UNIQUE (run_id, node_id, attempt)
);

CREATE INDEX IF NOT EXISTS idx_workflow_node_run_run ON workflow_node_run(run_id, started_at);
