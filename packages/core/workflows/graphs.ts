import { queryOptions } from "@tanstack/react-query";
import { api } from "../api";

export interface WorkflowGraphSummary {
  id: string;
  name: string;
  description: string;
  status: "draft" | "published" | "disabled" | string;
  version: number;
  node_count: number;
  run_count: number;
  updated_at: string;
}

export interface WorkflowGraphStage {
  id: string;
  name: string;
  position: number;
}

export interface WorkflowGraphNode {
  id: string;
  key: string;
  title: string;
  kind: "agent" | "wait" | "action" | "terminal" | string;
  handler_type: string;
  handler_id: string | null;
  instructions: string;
  stage_id: string | null;
  x: number;
  y: number;
}

export interface WorkflowGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "next" | "back" | "exception" | string;
  condition: string;
  label: string;
}

export interface WorkflowGraphDetail {
  id: string;
  name: string;
  description: string;
  status: string;
  version: number;
  stages: WorkflowGraphStage[];
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
}

export function workflowGraphsOptions(wsId: string) {
  return queryOptions({
    queryKey: ["workflow-graphs", wsId] as const,
    queryFn: async () =>
      (await api.listWorkflowGraphs()) as unknown as { graphs: WorkflowGraphSummary[] },
    staleTime: 10_000,
  });
}

export function workflowGraphOptions(wsId: string, graphId: string) {
  return queryOptions({
    queryKey: ["workflow-graph", wsId, graphId] as const,
    queryFn: async () =>
      (await api.getWorkflowGraph(graphId)) as unknown as WorkflowGraphDetail,
    enabled: Boolean(graphId),
    staleTime: 10_000,
  });
}
