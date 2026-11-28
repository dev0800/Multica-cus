"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceId } from "@multica/core/hooks";
import { useWorkspacePaths } from "@multica/core/paths";
import { api } from "@multica/core/api";
import {
  workflowGraphOptions,
  type WorkflowGraphDetail,
} from "@multica/core/workflows/graphs";
import { cn } from "@multica/ui/lib/utils";

const NODE_W = 240;
const NODE_H = 92;
const COL_W = 320;
const ROW_GAP = 46;
const TOP = 96;
const LEFT = 36;

interface DStage {
  name: string;
}

interface DNode {
  key: string;
  title: string;
  kind: string;
  handler_type: string;
  handler_id: string | null;
  instructions: string;
  stage: number | null;
  x: number;
  y: number;
}

interface DEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
  condition: string;
  label: string;
}

interface Draft {
  name: string;
  description: string;
  stages: DStage[];
  nodes: DNode[];
  edges: DEdge[];
}

const KINDS = [
  { value: "agent", label: "agent（交接给 agent/成员）" },
  { value: "wait", label: "wait（等待人工确认）" },
  { value: "action", label: "action（系统动作）" },
  { value: "terminal", label: "terminal（流程结束）" },
];

const HANDLERS = [
  { value: "none", label: "无交接" },
  { value: "agent", label: "Agent" },
  { value: "squad", label: "Squad" },
  { value: "member", label: "成员" },
  { value: "project_lead", label: "项目负责人" },
  { value: "creator", label: "创建者" },
];

const EDGE_KINDS = [
  { value: "next", label: "next（正常流）" },
  { value: "back", label: "back（退回）" },
  { value: "exception", label: "exception（异常）" },
];

const KIND_DOT: Record<string, string> = {
  agent: "bg-violet-500",
  wait: "bg-sky-500",
  action: "bg-emerald-500",
  terminal: "bg-foreground/60",
};

function newKey(): string {
  return `node_${Math.random().toString(36).slice(2, 8)}`;
}

function draftFrom(graph: WorkflowGraphDetail): Draft {
  const stageIndex = new Map(graph.stages.map((s, i) => [s.id, i]));
  const needsLayout = graph.nodes.every((n) => n.x === 0 && n.y === 0);
  const draft: Draft = {
    name: graph.name,
    description: graph.description,
    stages: graph.stages.map((s) => ({ name: s.name })),
    nodes: graph.nodes.map((n) => ({
      key: n.key,
      title: n.title,
      kind: n.kind,
      handler_type: n.handler_type,
      handler_id: n.handler_id,
      instructions: n.instructions,
      stage: n.stage_id ? (stageIndex.get(n.stage_id) ?? null) : null,
      x: n.x,
      y: n.y,
    })),
    edges: graph.edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind,
      condition: e.condition,
      label: e.label,
    })),
  };
  if (needsLayout) autoLayout(draft);
  return draft;
}

/** Column layout: one column per stage, nodes stacked in their column. */
function autoLayout(draft: Draft) {
  const byStage = new Map<number, DNode[]>();
  const ungrouped: DNode[] = [];
  for (const node of draft.nodes) {
    if (node.stage === null || node.stage < 0 || node.stage >= draft.stages.length) {
      ungrouped.push(node);
      continue;
    }
    const list = byStage.get(node.stage) ?? [];
    list.push(node);
    byStage.set(node.stage, list);
  }
  byStage.forEach((nodes, stage) => {
    nodes.forEach((node, i) => {
      node.x = LEFT + stage * COL_W + 24;
      node.y = TOP + i * (NODE_H + ROW_GAP);
    });
  });
  ungrouped.forEach((node, i) => {
    node.x = LEFT + draft.stages.length * COL_W + 24;
    node.y = TOP + i * (NODE_H + ROW_GAP);
  });
}

function edgePath(a: DNode, b: DNode, kind: string): string {
  const ax = a.x + NODE_W;
  const ay = a.y + NODE_H / 2;
  const bx = b.x;
  const by = b.y + NODE_H / 2;
  if (bx > ax) {
    const dx = Math.max(48, (bx - ax) / 2);
    return `M ${ax} ${ay} C ${ax + dx} ${ay}, ${bx - dx} ${by}, ${bx} ${by}`;
  }
  const sx = a.x + NODE_W / 2;
  const sy = a.y + NODE_H;
  const tx = b.x + NODE_W / 2;
  const ty = b.y + NODE_H;
  const bow = Math.min(180, Math.abs(sy - ty) / 2 + 70);
  return `M ${sx} ${sy} C ${sx} ${sy + bow}, ${tx} ${ty + bow}, ${tx} ${ty}`;
}

export function WorkflowGraphCanvasPage() {
  const params = useParams<Record<string, string | string[]>>();
  const graphId = typeof params?.id === "string" ? params.id : "";
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const queryClient = useQueryClient();

  const { data: graph, isLoading, error } = useQuery(workflowGraphOptions(wsId, graphId));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [mode, setMode] = useState<"select" | "connect">("select");
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ key: string; offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    if (graph) {
      setDraft(draftFrom(graph));
      setDirty(false);
      setSavedAt(null);
    }
  }, [graph]);

  const mutateDraft = useCallback((fn: (d: Draft) => void) => {
    setDraft((current) => {
      if (!current) return current;
      const next: Draft = {
        ...current,
        stages: current.stages.map((s) => ({ ...s })),
        nodes: current.nodes.map((n) => ({ ...n })),
        edges: current.edges.map((e) => ({ ...e })),
      };
      fn(next);
      return next;
    });
    setDirty(true);
  }, []);

  const save = useMutation({
    mutationFn: async (d: Draft) =>
      api.updateWorkflowGraph(graphId, {
        name: d.name,
        description: d.description,
        stages: d.stages.map((s) => ({ name: s.name })),
        nodes: d.nodes.map((n) => ({
          key: n.key,
          title: n.title,
          kind: n.kind,
          handler_type: n.handler_type,
          handler_id: n.handler_id,
          instructions: n.instructions,
          stage_index: n.stage,
          x: Math.round(n.x),
          y: Math.round(n.y),
        })),
        edges: d.edges.map((e) => ({
          from: e.from,
          to: e.to,
          kind: e.kind,
          condition: e.condition,
          label: e.label,
        })),
      }),
    onSuccess: async () => {
      setDirty(false);
      setSavedAt(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
      await queryClient.invalidateQueries({ queryKey: ["workflow-graph", wsId, graphId] });
    },
  });

  const selectedNode = draft?.nodes.find((n) => n.key === selected) ?? null;

  const updateNode = (patch: Partial<DNode>) =>
    mutateDraft((d) => {
      const node = d.nodes.find((n) => n.key === selected);
      if (node) Object.assign(node, patch);
    });

  const addNode = () =>
    mutateDraft((d) => {
      const stage = d.stages.length > 0 ? 0 : null;
      const count = d.nodes.filter((n) => n.stage === stage).length;
      d.nodes.push({
        key: newKey(),
        title: "新节点",
        kind: "agent",
        handler_type: "none",
        handler_id: null,
        instructions: "",
        stage,
        x: LEFT + (stage ?? 0) * COL_W + 24,
        y: TOP + count * (NODE_H + ROW_GAP),
      });
    });

  const removeNode = (key: string) =>
    mutateDraft((d) => {
      d.nodes = d.nodes.filter((n) => n.key !== key);
      d.edges = d.edges.filter((e) => e.from !== key && e.to !== key);
    });

  const addStage = () =>
    mutateDraft((d) => {
      d.stages.push({ name: `阶段 ${d.stages.length + 1}` });
    });

  const addEdge = (from: string, to: string) =>
    mutateDraft((d) => {
      if (from === to) return;
      if (d.edges.some((e) => e.from === from && e.to === to && e.kind === "next")) return;
      d.edges.push({
        id: `edge_${Math.random().toString(36).slice(2, 8)}`,
        from,
        to,
        kind: "next",
        condition: "task_complete",
        label: "",
      });
    });

  const onNodeClick = (key: string) => {
    if (mode === "connect") {
      if (!connectFrom) {
        setConnectFrom(key);
      } else if (connectFrom !== key) {
        addEdge(connectFrom, key);
        setConnectFrom(null);
      }
      return;
    }
    setSelected(key);
  };

  const onNodePointerDown = (event: ReactPointerEvent, node: DNode) => {
    if (mode !== "select") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    dragRef.current = {
      key: node.key,
      offsetX: event.clientX - rect.left - node.x,
      offsetY: event.clientY - rect.top - node.y,
    };
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const onCanvasPointerMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, event.clientX - rect.left - drag.offsetX);
    const y = Math.max(0, event.clientY - rect.top - drag.offsetY);
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        nodes: current.nodes.map((n) => (n.key === drag.key ? { ...n, x, y } : n)),
      };
    });
    setDirty(true);
  };

  const onCanvasPointerUp = () => {
    dragRef.current = null;
  };

  const bounds = useMemo(() => {
    if (!draft) return { width: 900, height: 420 };
    let maxX = 900;
    let maxY = 420;
    for (const node of draft.nodes) {
      maxX = Math.max(maxX, node.x + NODE_W + 60);
      maxY = Math.max(maxY, node.y + NODE_H + 80);
    }
    return { width: maxX, height: maxY };
  }, [draft]);

  const nodeByKey = useMemo(
    () => new Map((draft?.nodes ?? []).map((n) => [n.key, n])),
    [draft],
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-surface-border px-6 py-3">
        <a
          href={`${p.workflows()}?tab=manage`}
          className="text-caption text-muted-foreground hover:text-foreground"
        >
          ← 工作流管理
        </a>
        <input
          value={draft?.name ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            mutateDraft((d) => {
              d.name = value;
            });
          }}
          className="min-w-0 flex-1 bg-transparent text-title-lg font-semibold outline-none"
        />
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMode("select");
              setConnectFrom(null);
            }}
            className={cn(
              "rounded-md border px-2.5 py-1 text-caption",
              mode === "select" ? "border-foreground/25 bg-accent" : "border-surface-border text-muted-foreground",
            )}
          >
            选择/拖拽
          </button>
          <button
            type="button"
            onClick={() => setMode("connect")}
            className={cn(
              "rounded-md border px-2.5 py-1 text-caption",
              mode === "connect" ? "border-foreground/25 bg-accent" : "border-surface-border text-muted-foreground",
            )}
          >
            连线
          </button>
          <button
            type="button"
            onClick={addNode}
            className="rounded-md border border-surface-border px-2.5 py-1 text-caption text-muted-foreground hover:text-foreground"
          >
            + 节点
          </button>
          <button
            type="button"
            onClick={addStage}
            className="rounded-md border border-surface-border px-2.5 py-1 text-caption text-muted-foreground hover:text-foreground"
          >
            + 阶段
          </button>
          <button
            type="button"
            onClick={() => mutateDraft((d) => autoLayout(d))}
            className="rounded-md border border-surface-border px-2.5 py-1 text-caption text-muted-foreground hover:text-foreground"
          >
            自动布局
          </button>
          <button
            type="button"
            disabled={!draft || !dirty || save.isPending}
            onClick={() => draft && save.mutate(draft)}
            className={cn(
              "rounded-md px-3 py-1 text-caption",
              draft && dirty
                ? "bg-foreground text-background"
                : "border border-surface-border text-muted-foreground",
            )}
          >
            {save.isPending ? "保存中…" : "保存"}
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_20rem]">
        <div
          ref={canvasRef}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerLeave={onCanvasPointerUp}
          className={cn(
            "relative min-h-0 overflow-auto bg-surface-sunken/30 p-4",
            mode === "connect" && "cursor-crosshair",
          )}
        >
          {isLoading && <p className="text-caption text-muted-foreground">加载中…</p>}
          {error && <p className="text-caption text-destructive">加载失败：{String((error as Error).message)}</p>}
          {save.isError && (
            <p className="text-caption text-destructive">保存失败：{String((save.error as Error).message)}</p>
          )}
          {savedAt && !dirty && (
            <p className="text-caption text-muted-foreground">已保存 {savedAt}</p>
          )}
          {draft && (
            <div className="relative" style={{ width: bounds.width, height: bounds.height }}>
              {draft.stages.map((stage, index) => {
                const members = draft.nodes.filter((n) => n.stage === index);
                const minX = Math.min(...members.map((n) => n.x), LEFT + index * COL_W) - 24;
                const minY = Math.min(...members.map((n) => n.y), TOP) - 56;
                const maxX = Math.max(...members.map((n) => n.x + NODE_W), LEFT + index * COL_W + NODE_W) + 32;
                const maxY = Math.max(...members.map((n) => n.y + NODE_H), TOP + 80) + 24;
                return (
                  <div
                    key={`${stage.name}-${index}`}
                    className="absolute rounded-2xl border border-dashed border-surface-border bg-card/40"
                    style={{ left: minX, top: minY, width: maxX - minX, height: maxY - minY }}
                  >
                    <input
                      value={stage.name}
                      onChange={(event) => {
                        const value = event.target.value;
                        mutateDraft((d) => {
                          d.stages[index]!.name = value;
                        });
                      }}
                      onClick={(event) => event.stopPropagation()}
                      className="absolute left-3 top-2 w-40 bg-transparent text-caption text-muted-foreground outline-none"
                    />
                  </div>
                );
              })}

              <svg aria-hidden width={bounds.width} height={bounds.height} className="absolute inset-0">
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
                {draft.edges.map((edge) => {
                  const a = nodeByKey.get(edge.from);
                  const b = nodeByKey.get(edge.to);
                  if (!a || !b) return null;
                  const stroke =
                    edge.kind === "exception" ? "#ef4444" : edge.kind === "back" ? "#f59e0b" : "#94a3b8";
                  const marker =
                    edge.kind === "exception" ? "wf-exc" : edge.kind === "back" ? "wf-back" : "wf-next";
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

              {draft.nodes.map((node) => (
                <div
                  key={node.key}
                  onPointerDown={(event) => onNodePointerDown(event, node)}
                  onClick={() => onNodeClick(node.key)}
                  className={cn(
                    "absolute flex cursor-grab flex-col justify-center gap-1 rounded-xl border bg-card px-3 py-2 shadow-sm",
                    node.key === selected ? "border-foreground/40 ring-2 ring-foreground/10" : "border-surface-border",
                    node.key === connectFrom && "border-dashed border-amber-500",
                  )}
                  style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H, touchAction: "none" }}
                >
                  <span className="flex items-center gap-1.5">
                    <span className={cn("size-2 shrink-0 rounded-full", KIND_DOT[node.kind] ?? "bg-muted")} />
                    <span className="truncate text-body font-medium">{node.title}</span>
                  </span>
                  <span className="truncate text-caption text-muted-foreground">
                    {node.kind} · {node.handler_type}
                  </span>
                  {node.instructions && (
                    <span className="line-clamp-2 text-caption leading-4 text-muted-foreground/80">
                      {node.instructions}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="min-h-0 overflow-y-auto border-l border-surface-border px-4 py-4">
          {selectedNode ? (
            <div className="space-y-3">
              <p className="text-caption font-medium text-muted-foreground">节点属性</p>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">标题</span>
                <input
                  value={selectedNode.title}
                  onChange={(event) => updateNode({ title: event.target.value })}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-body outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">类型</span>
                <select
                  value={selectedNode.kind}
                  onChange={(event) => updateNode({ kind: event.target.value })}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-body outline-none"
                >
                  {KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">交接</span>
                <select
                  value={selectedNode.handler_type}
                  onChange={(event) => updateNode({ handler_type: event.target.value })}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-body outline-none"
                >
                  {HANDLERS.map((h) => (
                    <option key={h.value} value={h.value}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">所属阶段</span>
                <select
                  value={selectedNode.stage ?? -1}
                  onChange={(event) => updateNode({ stage: Number(event.target.value) })}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-body outline-none"
                >
                  <option value={-1}>未分组</option>
                  {draft?.stages.map((stage, index) => (
                    <option key={`${stage.name}-${index}`} value={index}>
                      {stage.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">指令</span>
                <textarea
                  value={selectedNode.instructions}
                  onChange={(event) => updateNode({ instructions: event.target.value })}
                  rows={4}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-caption outline-none"
                />
              </label>
              <div className="space-y-1">
                <p className="text-caption text-muted-foreground">出边</p>
                {draft?.edges
                  .filter((e) => e.from === selectedNode.key)
                  .map((edge) => (
                    <div key={edge.id} className="flex items-center gap-1">
                      <span className="min-w-0 flex-1 truncate text-caption">{edge.to}</span>
                      <select
                        value={edge.kind}
                        onChange={(event) => {
                          const value = event.target.value;
                          mutateDraft((d) => {
                            const target = d.edges.find((e) => e.id === edge.id);
                            if (target) target.kind = value;
                          });
                        }}
                        className="rounded border border-surface-border bg-transparent text-caption outline-none"
                      >
                        {EDGE_KINDS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {k.value}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          mutateDraft((d) => {
                            d.edges = d.edges.filter((e) => e.id !== edge.id);
                          })
                        }
                        className="text-caption text-destructive"
                      >
                        删除
                      </button>
                    </div>
                  ))}
                {draft?.edges.filter((e) => e.from === selectedNode.key).length === 0 && (
                  <p className="text-caption text-muted-foreground">还没有出边，切到「连线」点它和目标节点。</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  removeNode(selectedNode.key);
                  setSelected(null);
                }}
                className="w-full rounded-md border border-destructive/40 px-2 py-1 text-caption text-destructive"
              >
                删除节点
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-caption font-medium text-muted-foreground">工作流</p>
              <label className="block space-y-1">
                <span className="text-caption text-muted-foreground">描述</span>
                <textarea
                  value={draft?.description ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    mutateDraft((d) => {
                      d.description = value;
                    });
                  }}
                  rows={3}
                  className="w-full rounded-md border border-surface-border bg-transparent px-2 py-1 text-caption outline-none"
                />
              </label>
              <p className="text-caption leading-5 text-muted-foreground">
                选中节点编辑属性；「连线」模式下先点起点再点终点；拖节点可直接排版。
              </p>
              {mode === "connect" && (
                <p className="text-caption text-amber-600">
                  {connectFrom ? `已选起点：${connectFrom}，点目标节点` : "点一个节点作为起点"}
                </p>
              )}
            </div>
          )}
        </aside>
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
        <span className="ml-auto">{dirty ? "有未保存修改" : "已同步"}</span>
      </footer>
    </div>
  );
}
