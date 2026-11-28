"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceId } from "@multica/core/hooks";
import { useWorkspacePaths } from "@multica/core/paths";
import {
  workflowGraphOptions,
  type WorkflowGraphDetail,
  type WorkflowGraphEdge,
  type WorkflowGraphNode,
} from "@multica/core/workflows/graphs";
import { cn } from "@multica/ui/lib/utils";

const NODE_W = 240;
const NODE_H = 92;
const COL_W = 320;
const ROW_GAP = 46;
const TOP = 88;
const LEFT = 36;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Column {
  id: string;
  name: string;
  nodes: WorkflowGraphNode[];
  band: Box;
}

function layout(graph: WorkflowGraphDetail) {
  const stages = [...graph.stages].sort((a, b) => a.position - b.position);
  const columns: Column[] = stages.map((s) => ({ id: s.id, name: s.name, nodes: [], band: { x: 0, y: 0, w: 0, h: 0 } }));
  const ungrouped: Column = { id: "__none__", name: "未分组", nodes: [], band: { x: 0, y: 0, w: 0, h: 0 } };

  for (const node of graph.nodes) {
    const column = columns.find((c) => c.id === node.stage_id) ?? ungrouped;
    column.nodes.push(node);
  }
  if (ungrouped.nodes.length > 0) columns.push(ungrouped);
  columns.forEach((c) => c.nodes.sort((a, b) => a.y - b.y || a.key.localeCompare(b.key)));

  const pos = new Map<string, Box>();
  let maxBottom = 0;
  columns.forEach((column, ci) => {
    const x = LEFT + ci * COL_W;
    column.nodes.forEach((node, ni) => {
      const box = { x: x + 24, y: TOP + ni * (NODE_H + ROW_GAP), w: NODE_W, h: NODE_H };
      pos.set(node.key, box);
      maxBottom = Math.max(maxBottom, box.y + box.h);
    });
    const height = Math.max(180, (column.nodes.length > 0 ? maxBottom - 24 : 180) + 24);
    column.band = { x, y: 24, w: NODE_W + 48, h: height };
  });

  const width = LEFT * 2 + Math.max(1, columns.length) * COL_W;
  const height = Math.max(maxBottom + 80, 260);
  return { columns, pos, width, height };
}

function edgePath(a: Box, b: Box, kind: string): string {
  if (b.x > a.x) {
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const dx = Math.max(48, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }
  // Back / same-column edge: bow under the graph so it never overlaps a node.
  const x1 = a.x + a.w / 2;
  const y1 = a.y + a.h;
  const x2 = b.x + b.w / 2;
  const y2 = b.y + b.h;
  const bow = Math.min(180, Math.abs(y1 - y2) / 2 + 70);
  return `M ${x1} ${y1} C ${x1} ${y1 + bow}, ${x2} ${y2 + bow}, ${x2} ${y2}`;
}

const KIND_LABEL: Record<string, string> = {
  agent: "agent",
  wait: "等待",
  action: "动作",
  terminal: "终止",
};

const HANDLER_LABEL: Record<string, string> = {
  none: "无交接",
  agent: "Agent",
  squad: "Squad",
  member: "成员",
  project_lead: "项目负责人",
  creator: "创建者",
};

export function WorkflowGraphCanvasPage() {
  const params = useParams<Record<string, string | string[]>>();
  const graphId = typeof params?.id === "string" ? params.id : "";
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const { data: graph, isLoading, error } = useQuery(workflowGraphOptions(wsId, graphId));

  const view = useMemo(() => (graph ? layout(graph) : null), [graph]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-surface-border px-6 py-3">
        <a href={`${p.workflows()}?tab=manage`} className="text-caption text-muted-foreground hover:text-foreground">
          ← 工作流管理
        </a>
        <h1 className="truncate text-title-lg font-semibold">{graph?.name ?? "节点工作流"}</h1>
        {graph && (
          <span className="rounded-full border border-surface-border px-2 py-0.5 text-caption text-muted-foreground">
            {graph.status} · v{graph.version}
          </span>
        )}
        {graph && (
          <span className="ml-auto text-caption text-muted-foreground">
            {graph.nodes.length} 节点 · {graph.edges.length} 边 · {graph.stages.length} 阶段
          </span>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-surface-sunken/30 p-4">
        {isLoading && <p className="text-caption text-muted-foreground">加载中…</p>}
        {error && <p className="text-caption text-destructive">加载失败：{String((error as Error).message)}</p>}
        {graph && view && graph.nodes.length === 0 && (
          <p className="text-caption text-muted-foreground">这张图还没有节点。</p>
        )}
        {graph && view && graph.nodes.length > 0 && (
          <div className="relative mx-auto" style={{ width: view.width, height: view.height }}>
            {view.columns.map((column) => (
              <div
                key={column.id}
                className="absolute rounded-2xl border border-dashed border-surface-border bg-card/40"
                style={{ left: column.band.x, top: column.band.y, width: column.band.w, height: column.band.h }}
              >
                <div className="flex items-center gap-2 px-3 pt-2 text-caption text-muted-foreground">
                  <span className="font-medium">{column.name}</span>
                  <span>{column.nodes.length} 步</span>
                </div>
              </div>
            ))}

            <svg aria-hidden width={view.width} height={view.height} className="absolute inset-0">
              <defs>
                <marker id="wf-next" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="#94a3b8" />
                </marker>
                <marker id="wf-back" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="#f59e0b" />
                </marker>
                <marker id="wf-exc" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="#ef4444" />
                </marker>
              </defs>
              {graph.edges.map((edge) => {
                const a = view.pos.get(edge.from);
                const b = view.pos.get(edge.to);
                if (!a || !b) return null;
                const stroke = edge.kind === "exception" ? "#ef4444" : edge.kind === "back" ? "#f59e0b" : "#94a3b8";
                const marker = edge.kind === "exception" ? "wf-exc" : edge.kind === "back" ? "wf-back" : "wf-next";
                return (
                  <path
                    key={edge.id}
                    d={edgePath(a, b, edge.kind)}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={1.6}
                    strokeDasharray={edge.kind === "next" ? undefined : "6 5"}
                    markerEnd={`url(#${marker})`}
                  />
                );
              })}
            </svg>

            {graph.nodes.map((node) => {
              const box = view.pos.get(node.key);
              if (!box) return null;
              return (
                <div
                  key={node.id}
                  className={cn(
                    "absolute flex flex-col justify-center gap-1 rounded-xl border border-surface-border bg-card px-3 py-2 shadow-sm",
                    node.kind === "terminal" && "border-foreground/30",
                  )}
                  style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        node.kind === "agent" && "bg-violet-500",
                        node.kind === "wait" && "bg-sky-500",
                        node.kind === "action" && "bg-emerald-500",
                        node.kind === "terminal" && "bg-foreground/60",
                      )}
                    />
                    <span className="truncate text-body font-medium">{node.title}</span>
                  </span>
                  <span className="truncate text-caption text-muted-foreground">
                    {KIND_LABEL[node.kind] ?? node.kind} · {HANDLER_LABEL[node.handler_type] ?? node.handler_type}
                  </span>
                  {node.instructions && (
                    <span className="line-clamp-2 text-caption leading-4 text-muted-foreground/80">
                      {node.instructions}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <footer className="flex items-center gap-4 border-t border-surface-border px-6 py-2 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-px w-6 bg-[#94a3b8]" /> next
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-px w-6 border-t border-dashed border-amber-500" /> 回边
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-px w-6 border-t border-dashed border-red-500" /> 异常
        </span>
        <span className="ml-auto">只读视图（P1）· 编辑与运行动画在后续阶段</span>
      </footer>
    </div>
  );
}
