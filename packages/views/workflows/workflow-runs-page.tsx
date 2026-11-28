"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceId } from "@multica/core/hooks";
import { issueRouteRef, useWorkspacePaths } from "@multica/core/paths";
import { useIssueWorkflows } from "@multica/core/issue-workflows";
import {
  workspaceRunsOptions,
  type WorkspaceRun,
} from "@multica/core/autopilots/workspace-runs";
import { workflowGraphsOptions } from "@multica/core/workflows/graphs";
import { cn } from "@multica/ui/lib/utils";

const RUN_STATUS: Record<string, { label: string; tone: string; dot: string }> = {
  pending: { label: "排队中", tone: "text-muted-foreground", dot: "bg-muted-foreground" },
  issue_created: { label: "已建工单", tone: "text-sky-600", dot: "bg-sky-500" },
  running: { label: "运行中", tone: "text-amber-600", dot: "bg-amber-500" },
  completed: { label: "已完成", tone: "text-emerald-600", dot: "bg-emerald-500" },
  failed: { label: "失败", tone: "text-destructive", dot: "bg-destructive" },
  skipped: { label: "已跳过", tone: "text-muted-foreground", dot: "bg-muted-foreground" },
};

const SOURCE_LABEL: Record<string, string> = {
  manual: "手动触发",
  schedule: "定时",
  webhook: "Webhook",
  api: "API",
};

const FILTERS = [
  { key: "", label: "全部" },
  { key: "running", label: "进行中" },
  { key: "completed", label: "已完成" },
  { key: "failed", label: "失败" },
  { key: "skipped", label: "已跳过" },
];

function fmt(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("zh-CN", { hour12: false });
}

function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
  return `${Math.round(s / 86400)} 天前`;
}

export function WorkflowsPage() {
  const [tab, setTab] = useState<"runs" | "manage">("runs");

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted === "manage" || wanted === "runs") setTab(wanted);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-4 border-b border-surface-border px-6 py-3">
        <h1 className="text-title-lg font-semibold">工作流</h1>
        <nav className="flex items-center gap-1 rounded-lg border border-surface-border p-0.5">
          {(["runs", "manage"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "rounded-md px-3 py-1 text-caption transition-colors",
                tab === key ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {key === "runs" ? "运行" : "管理"}
            </button>
          ))}
        </nav>
      </header>
      {tab === "runs" ? <RunsTab /> : <ManageTab />}
    </div>
  );
}

function RunsTab() {
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, isLoading } = useQuery(workspaceRunsOptions(wsId, status || undefined));
  const runs = data?.runs ?? [];
  const selected = runs.find((r) => r.id === selectedId) ?? runs[0] ?? null;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[22rem_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-surface-border">
        <div className="flex flex-wrap gap-1.5 border-b border-surface-border px-3 py-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatus(f.key)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-caption transition-colors",
                status === f.key
                  ? "border-foreground/25 bg-accent text-foreground"
                  : "border-surface-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading && <p className="p-4 text-caption text-muted-foreground">加载中…</p>}
          {!isLoading && runs.length === 0 && (
            <p className="p-4 text-caption leading-5 text-muted-foreground">
              还没有运行记录。在 Autopilot 页面手动触发一次，或从工单进工作流状态触发。
            </p>
          )}
          <ul>
            {runs.map((run) => {
              const meta = RUN_STATUS[run.status] ?? RUN_STATUS.pending!;
              return (
                <li key={run.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(run.id)}
                    className={cn(
                      "w-full border-b border-surface-border px-3 py-2.5 text-left transition-colors hover:bg-accent/50",
                      selected?.id === run.id && "bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-body font-medium">
                      <span className={cn("size-1.5 shrink-0 rounded-full", meta.dot)} />
                      <span className="truncate">{run.autopilot_title}</span>
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-caption text-muted-foreground">
                      <span className={meta.tone}>{meta.label}</span>
                      <span>· {SOURCE_LABEL[run.source] ?? run.source}</span>
                      <span>· {timeAgo(run.triggered_at)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>
      <section className="min-h-0 overflow-y-auto px-6 py-5">
        {selected ? (
          <RunDetail
            run={selected}
            issueHref={
              selected.issue_id
                ? p.issueDetail(
                    issueRouteRef({ id: selected.issue_id, identifier: selected.issue_identifier }),
                  )
                : null
            }
          />
        ) : (
          <p className="text-caption text-muted-foreground">选择左侧的一条运行查看详情</p>
        )}
      </section>
    </div>
  );
}

function RunDetail({ run, issueHref }: { run: WorkspaceRun; issueHref: string | null }) {
  const meta = RUN_STATUS[run.status] ?? RUN_STATUS.pending!;
  const started = new Date(run.triggered_at).getTime();
  const ended = run.completed_at ? new Date(run.completed_at).getTime() : null;
  const seconds = ended && !Number.isNaN(started) ? Math.max(0, Math.round((ended - started) / 1000)) : null;

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-title-md font-semibold">{run.autopilot_title}</h2>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {SOURCE_LABEL[run.source] ?? run.source} · 运行 {run.id.slice(0, 8)}
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full border border-surface-border px-2.5 py-1 text-caption", meta.tone)}>
          {meta.label}
        </span>
      </div>

      <div className="rounded-xl border border-surface-border bg-card p-4">
        <p className="mb-3 text-caption font-medium text-muted-foreground">运行进度</p>
        <div className="flex items-center gap-2 text-caption">
          <Stage label="触发" time={fmt(run.triggered_at)} done />
          <span className="text-muted-foreground/50">→</span>
          <Stage
            label={run.issue_id ? "已建工单" : "执行"}
            done={Boolean(run.issue_id) || ["running", "completed", "failed"].includes(run.status)}
          />
          <span className="text-muted-foreground/50">→</span>
          <Stage
            label={run.status === "failed" ? "失败" : run.status === "skipped" ? "跳过" : "结束"}
            time={run.completed_at ? fmt(run.completed_at) : undefined}
            done={Boolean(run.completed_at)}
            tone={meta.tone}
          />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-body">
        <Field label="触发时间" value={fmt(run.triggered_at)} />
        <Field label="结束时间" value={run.completed_at ? fmt(run.completed_at) : "—"} />
        <Field label="耗时" value={seconds != null ? `${seconds} 秒` : "—"} />
        <Field label="触发来源" value={SOURCE_LABEL[run.source] ?? run.source} />
      </dl>

      {run.issue_id && (
        <div className="rounded-xl border border-surface-border bg-card p-4">
          <p className="mb-1 text-caption font-medium text-muted-foreground">关联工单</p>
          <div className="flex items-center gap-2">
            <span className="text-body font-medium">
              {run.issue_identifier ?? run.issue_id.slice(0, 8)}
            </span>
            <span className="min-w-0 truncate text-body text-muted-foreground">{run.issue_title}</span>
            {run.issue_status && (
              <span className="shrink-0 rounded-md border border-surface-border px-1.5 py-0.5 text-caption text-muted-foreground">
                {run.issue_status}
              </span>
            )}
            {issueHref && (
              <a href={issueHref} className="ml-auto shrink-0 text-caption text-primary hover:underline">
                打开
              </a>
            )}
          </div>
        </div>
      )}

      {run.failure_reason && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4">
          <p className="mb-1 text-caption font-medium text-destructive">失败原因</p>
          <p className="whitespace-pre-wrap text-body">{run.failure_reason}</p>
        </div>
      )}

      <p className="text-caption text-muted-foreground">
        提示：阶段级的耗时与重试记录暂未接入（MVP 只读视图）。完整阶段卡片需要后端把运行步骤落表。
      </p>
    </div>
  );
}

function ManageTab() {
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const { workflows, isLoaded } = useIssueWorkflows(wsId);
  const { data: graphData } = useQuery(workflowGraphsOptions(wsId));
  const graphs = graphData?.graphs ?? [];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-3">
        <p className="text-caption leading-5 text-muted-foreground">
          节点工作流（图引擎）。点「打开」查看节点与连线。
        </p>
        {graphs.length === 0 && (
          <p className="text-caption text-muted-foreground">还没有节点工作流。</p>
        )}
        {graphs.map((graph) => (
          <div
            key={graph.id}
            className="flex items-center gap-4 rounded-xl border border-surface-border bg-card px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-body font-medium">
                <span className="truncate">{graph.name}</span>
                <span className="shrink-0 rounded-full border border-surface-border px-1.5 py-0.5 text-caption text-muted-foreground">
                  {graph.status} · v{graph.version}
                </span>
              </p>
              <p className="mt-0.5 truncate text-caption text-muted-foreground">
                {graph.node_count} 节点 · {graph.run_count} 次运行
                {graph.description ? ` · ${graph.description}` : ""}
              </p>
            </div>
            <a
              href={`${p.workflows()}/graphs/${graph.id}`}
              className="shrink-0 text-caption text-primary hover:underline"
            >
              打开
            </a>
          </div>
        ))}

        <p className="pt-2 text-caption leading-5 text-muted-foreground">
          状态链工作流（现有模型）。编辑入口在设置页。
        </p>
        {!isLoaded && <p className="text-caption text-muted-foreground">加载中…</p>}
        {isLoaded && workflows.length === 0 && (
          <p className="text-caption text-muted-foreground">还没有自定义工作流。</p>
        )}
        {workflows.map((wf) => (
          <div
            key={wf.id}
            className="flex items-center gap-4 rounded-xl border border-surface-border bg-card px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-body font-medium">
                <span className="truncate">{wf.name}</span>
                {wf.is_default && (
                  <span className="shrink-0 rounded-full border border-surface-border px-1.5 py-0.5 text-caption text-muted-foreground">
                    默认
                  </span>
                )}
              </p>
              <p className="mt-0.5 truncate text-caption text-muted-foreground">
                {wf.description || `${wf.steps.length} 个状态`} · {wf.project_ids.length} 个项目在用
              </p>
            </div>
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              {wf.steps.slice(0, 6).map((step) => (
                <span
                  key={step.status_key}
                  className="rounded-md border border-surface-border px-1.5 py-0.5 text-caption text-muted-foreground"
                >
                  {step.status_key}
                </span>
              ))}
              {wf.steps.length > 6 && (
                <span className="text-caption text-muted-foreground">+{wf.steps.length - 6}</span>
              )}
            </div>
            <a href={p.settings()} className="shrink-0 text-caption text-primary hover:underline">
              编辑
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stage({ label, time, done, tone }: { label: string; time?: string; done?: boolean; tone?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className={cn("flex items-center gap-1.5", done ? "text-foreground" : "text-muted-foreground", tone)}>
        <span className={cn("size-1.5 rounded-full", done ? "bg-foreground/60" : "bg-muted-foreground/30")} />
        {label}
      </span>
      {time && <span className="mt-0.5 pl-3 text-caption text-muted-foreground">{time}</span>}
    </span>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-body">{value}</dd>
    </div>
  );
}
