import { queryOptions } from "@tanstack/react-query";
import { api } from "../api";

/** One row of GET /api/runs — an autopilot run seen from the workspace. */
export interface WorkspaceRun {
  id: string;
  autopilot_id: string;
  autopilot_title: string;
  source: string;
  status: string;
  issue_id: string | null;
  issue_identifier: string | null;
  issue_title: string | null;
  issue_status: string | null;
  task_id: string | null;
  triggered_at: string;
  completed_at: string | null;
  failure_reason: string | null;
}

export interface WorkspaceRunsResponse {
  runs: WorkspaceRun[];
}

export function workspaceRunsOptions(wsId: string, status?: string) {
  return queryOptions({
    queryKey: ["workspace-runs", wsId, status ?? "all"] as const,
    queryFn: async () =>
      (await api.listWorkspaceRuns({ status })) as unknown as WorkspaceRunsResponse,
    staleTime: 10_000,
  });
}
