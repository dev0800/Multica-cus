# Workflow Graph Engine（节点执行引擎）设计

目标：把 Multica 现在的「线性状态链 + 交接」升级为参考网易内部版的**节点图工作流**——
画布上摆节点、连边、分阶段，运行时按节点调度 agent，支持条件边、回边、异常、重试、试运行、发布版本。

> 现状：上游只有 `issue_workflow`（状态链，每个状态一个 next/back）。本设计是**新增模型**，
> 不改动现有工作流，二者可并存（图工作流用于需要分支/异常/阶段的项目）。

## 1. 数据模型（migration 758，已落地）

| 表 | 作用 |
|---|---|
| `workflow_graph` | 一张工作流图：名称、描述、状态（draft/published/disabled）、版本 |
| `workflow_stage` | 画布上的阶段分组条（虚框） |
| `workflow_node` | 节点：key、标题、类型（agent/wait/action/terminal）、handler、指令、坐标、所属阶段 |
| `workflow_edge` | 边：from/to、类型（next/back/exception）、条件（如 `task_complete`）、标签 |
| `workflow_graph_run` | 一次运行：图、工单、状态、当前节点、起止时间、失败原因 |
| `workflow_node_run` | 节点级执行记录：run、node、attempt、状态、耗时、输出、错误、task_id |

索引已覆盖：按 workspace 列图、按 graph 列节点/边、按 run 列节点执行、按 workspace 列运行。

## 2. 执行语义

- **调度**：从 `terminal` 之外的一个起始节点开始，节点完成（agent run 结束 / 人工确认）后，
  按出边取下一个节点。多条 `next` 边按 `condition` 求值，未命中的跳过。
- **条件**：`task_complete`（默认，节点正常完成）、`task_failed`（异常边）、自定义表达式留待后续。
- **回边**（`back`）：不参与主流程调度，只在人工/HITL 判定「需返工」时触发，UI 画虚线。
- **重试**：`workflow_node_run.attempt` 递增；超过策略上限 -> 走 exception 边或整体失败。
- **异常**：节点失败时优先走 `exception` 出边；没有则整个 run 失败。
- **人工节点**（`wait`）：到达后挂起，等待成员在 issue 里确认，再沿出边继续。
- **试运行**：`draft` 图允许试运行，不写 issue，只留 run 记录。
- **版本**：发布时 `version+1`，运行绑定当时的节点/边快照（后续可加 snapshot JSON）。

## 3. API 草案

```
GET    /api/workflow-graphs                      列表（管理页）
POST   /api/workflow-graphs                      新建
GET    /api/workflow-graphs/{id}                 图 + 阶段 + 节点 + 边
PUT    /api/workflow-graphs/{id}                 保存（整体替换 nodes/edges/stages）
POST   /api/workflow-graphs/{id}/publish         发布（version+1）
POST   /api/workflow-graphs/{id}/disable         停用
POST   /api/workflow-graphs/{id}/runs            试运行/正式运行
GET    /api/workflow-graphs/{id}/runs            运行列表
GET    /api/workflow-runs/{runId}                运行详情（含 node runs）
POST   /api/workflow-runs/{runId}/nodes/{nodeId}/confirm   人工确认
POST   /api/workflow-runs/{runId}/nodes/{nodeId}/retry     重试
```

## 4. UI 草案

- **管理页**：图列表（名称/状态/版本/运行数/所有者），点「打开」进画布。
- **画布**：SVG/HTML 混合，节点可拖拽、拖线连边、框选、阶段分组、适配全图、滚轮缩放、缩略图。
- **运行态叠加**：选中一次运行，节点按状态着色（已完成绿 / 当前黄 / 失败红），边上标注耗时。
- **顶栏**：停用、触发器配置、版本历史、试运行、保存修订、发布。

## 5. 里程碑（以周计）

| 阶段 | 内容 | 状态 |
|---|---|---|
| **P0 数据地基** | migration 758（6 张表 + 索引） | ✅ 本次完成 |
| **P1 图 CRUD + 只读画布** | API 读写整图；管理页「打开」进画布；只读渲染节点/边/阶段 | 待做（约 2–3 天） |
| **P2 画布编辑** | 拖拽、连线、阶段分组、适配全图、缩放、缩略图、保存/发布 | 待做（约 3–5 天） |
| **P3 执行器** | 节点调度、condition 求值、wait 节点、重试、exception 边、node_run 上报 | 待做（约 5–7 天） |
| **P4 运行可视化** | 运行态叠加、节点耗时、日志、人工确认/重试按钮 | 待做（约 2–3 天） |
| **P5 触发器/版本** | 定时/Webhook 触发图；版本快照与回滚 | 待做（约 3–4 天） |

每完成一个阶段都可独立上线，不影响现有功能。

## 6. 风险

- 执行器与现有 daemon/agent task 的分发模型要打通（节点=一次 agent run）。
- 并发/幂等：同一 issue 同一图只允许一个活跃 run。
- 权限：图的可编辑范围要跟项目可见性一致。
- 迁移只新增表，回滚用 `758_workflow_graph.down.sql`。
