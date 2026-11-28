"use client";

/**
 * Read-only graph view of a workflow's steps.
 *
 * Multica's workflow model is a single ordered chain with optional back edges,
 * so the graph is drawn as a vertical spine: every step's declared next status
 * is a solid arrow, every back status a dashed one. Clicking a node selects it
 * in the editor beside/below the canvas, where the handoff is edited.
 */
import { cn } from "@multica/ui/lib/utils";

export interface WorkflowGraphNode {
  id: string;
  label: string;
  /** Status color used for the node's accent bar. */
  color: string;
  /** Who the step hands off to, already localized. */
  handler?: string | null;
  /** Status label the handler is told to move to next. */
  nextLabel?: string | null;
  start?: boolean;
  off?: boolean;
  selected?: boolean;
}

export interface WorkflowGraphEdge {
  from: string;
  to: string;
  kind: "next" | "back";
}

const NODE_W = 224;
const NODE_H = 82;
const GAP_Y = 52;
const PAD = 26;
const LANE = 46;

export function WorkflowGraph({
  nodes,
  edges,
  onSelect,
  legend,
}: {
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
  onSelect: (id: string) => void;
  legend: { next: string; back: string };
}) {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const width = NODE_W + PAD * 2 + LANE * 2;
  const height = PAD * 2 + nodes.length * NODE_H + Math.max(0, nodes.length - 1) * GAP_Y;

  const pos = (id: string) => {
    const i = index.get(id) ?? 0;
    return { x: PAD + LANE, y: PAD + i * (NODE_H + GAP_Y) };
  };

  const edgePath = (e: WorkflowGraphEdge) => {
    const a = pos(e.from);
    const b = pos(e.to);
    if (e.kind === "next") {
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x + NODE_W;
      const y2 = b.y + NODE_H / 2;
      const bow = LANE + Math.min(90, Math.abs(y2 - y1) / 3);
      return `M ${x1} ${y1} C ${x1 + bow} ${y1}, ${x2 + bow} ${y2}, ${x2} ${y2}`;
    }
    const x1 = a.x;
    const y1 = a.y + NODE_H / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_H / 2;
    const bow = LANE + Math.min(90, Math.abs(y2 - y1) / 3);
    return `M ${x1} ${y1} C ${x1 - bow} ${y1}, ${x2 - bow} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div className="space-y-2">
      <div className="overflow-auto rounded-xl border border-surface-border bg-surface-sunken/40 p-2">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg
            aria-hidden
            width={width}
            height={height}
            className="absolute inset-0 text-muted-foreground/45"
          >
            <defs>
              <marker id="wf-graph-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
            </defs>
            {edges.map((e) => (
              <path
                key={`${e.kind}-${e.from}-${e.to}`}
                d={edgePath(e)}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeDasharray={e.kind === "back" ? "5 5" : undefined}
                markerEnd="url(#wf-graph-arrow)"
              />
            ))}
          </svg>
          {nodes.map((n) => {
            const p = pos(n.id);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelect(n.id)}
                aria-pressed={n.selected}
                className={cn(
                  "absolute flex overflow-hidden rounded-lg border bg-card text-left transition-colors",
                  n.selected ? "border-foreground/30 ring-2 ring-foreground/15" : "border-surface-border hover:bg-accent/50",
                  n.off && "opacity-50",
                )}
                style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
              >
                <span className="w-1 shrink-0" style={{ background: n.color }} />
                <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-3 py-2">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-body font-medium">{n.label}</span>
                    {n.start && (
                      <span className="shrink-0 rounded-xs bg-accent px-1 py-0.5 text-caption text-muted-foreground">
                        start
                      </span>
                    )}
                  </span>
                  <span className="truncate text-caption text-muted-foreground">
                    {n.handler ?? ""}
                  </span>
                  {n.nextLabel && (
                    <span className="truncate text-caption text-muted-foreground/80">→ {n.nextLabel}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center gap-4 px-1 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <svg width="24" height="8" aria-hidden>
            <path d="M0,4 L22,4" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          {legend.next}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="24" height="8" aria-hidden>
            <path d="M0,4 L22,4" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
          </svg>
          {legend.back}
        </span>
      </div>
    </div>
  );
}
