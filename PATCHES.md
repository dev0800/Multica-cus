# 本地改动清单（相对上游 multica-ai/multica）

本仓库是 [multica-ai/multica](https://github.com/multica-ai/multica) 的私人自托管版本，
在上游 `main` 之上有下面几处改动。**升级上游时按此清单核对冲突。**

上游基线：`105434734 feat(agents): let agent owners restrict who sees tool details in run logs (MUL-10284) (#11727)`

## 1. 国内网络适配（构建必需）

| 文件 | 改动 | 原因 |
|---|---|---|
| `Dockerfile` | `ENV GOPROXY=https://goproxy.cn,direct GOSUMDB=off`；Alpine 源换 `mirrors.aliyun.com` | `proxy.golang.org` 不通 |
| `Dockerfile.web` | `ENV npm_config_registry` / `COREPACK_NPM_REGISTRY=https://registry.npmmirror.com`；Alpine 源换阿里 | npmjs 只有 ~150KB/s |
| `.npmrc` | 追加 `registry=https://registry.npmmirror.com` | 同上 |

## 2. 字体本地化（构建必需）

| 文件 | 改动 | 原因 |
|---|---|---|
| `apps/web/app/layout.tsx` | `next/font/google` → `next/font/local` | 构建期访问 fonts.googleapis.com 完全不通 |
| `apps/web/app/fonts/*.woff2` | 新增 6 个字体文件（Inter / Geist Mono / JetBrains Mono / Source Serif 4） | 来自 `@fontsource-variable/*`，与桌面端同源 |

映射：Inter(opsz) → `--font-inter`；Geist Mono(wght) → `--font-geist-mono`；
JetBrains Mono(wght) → `--font-jetbrains-mono`；Source Serif 4(opsz) → `--font-source-serif`。

## 3. 工作流图形视图（功能扩展）

| 文件 | 改动 |
|---|---|
| `packages/views/workflows/workflow-graph.tsx` | 新增：SVG 节点画布，实线=next，虚线=back |
| `packages/views/workflows/workflow-editor-page.tsx` | 编辑器顶部「列表 / 图形」切换；图形模式点节点选中并编辑交接 |
| `packages/views/locales/*/issues.json` | 新增 3 个 key：`workflows.editor.view_list` / `view_graph` / `graph_hint`（8 种语言） |

## 4. 工作流「运行 / 管理」页面（功能扩展）

| 文件 | 改动 |
|---|---|
| `server/internal/handler/workspace_runs.go` | 新增：`GET /api/runs` 工作区级运行列表（autopilot_run ⋈ autopilot ⋈ issue，支持 status/limit/offset） |
| `server/cmd/server/router.go` | 注册 `/api/runs` |
| `packages/core/autopilots/workspace-runs.ts` | 新增：运行列表 query options 与类型 |
| `packages/core/api/client.ts` | 新增 `listWorkspaceRuns()` |
| `packages/views/workflows/workflow-runs-page.tsx` | 新增：工作流页（运行 / 管理 两个标签） |
| `packages/views/layout/panels/workflows-panel.tsx` | 新增：侧边栏工作流面板（运行 / 管理入口） |
| `apps/web/app/[workspaceSlug]/(dashboard)/workflows/page.tsx` | 新增路由 `/…/workflows` |
| `packages/core/paths/{spaces,paths,reserved-slugs,route-icons}.ts` | 新增 `workflows` 空间/路径/图标 |
| `packages/views/layout/{app-rail,space-panel,route-icon-components}.tsx` | 侧边栏与图标注册 |
| `packages/views/search/use-root-model.ts` | 命令面板关键词 |
| `packages/{views,core}/package.json` | 新模块的 exports 登记 |
| `packages/views/locales/*/layout.json` | `nav.workflows` / `rail.workflows`（8 种语言） |

**已知边界（MVP 只读）**：运行页展示触发时间、状态、来源、耗时、关联工单、失败原因；
阶段级耗时/重试/子任务尚未落表，需要后端把运行步骤持久化后再做。

## 5. 节点工作流引擎（P0 + P1）

| 文件 | 改动 |
|---|---|
| `server/migrations/758_workflow_graph.{up,down}.sql` | 6 张表：graph / stage / node / edge / graph_run / node_run |
| `server/internal/handler/workflow_graphs.go` | `GET/POST /api/workflow-graphs`、`GET /api/workflow-graphs/{id}` |
| `server/cmd/server/router.go` | 注册上述路由 |
| `packages/core/workflows/graphs.ts` | 类型 + query options |
| `packages/core/api/client.ts` | `listWorkflowGraphs` / `getWorkflowGraph` |
| `packages/views/workflows/workflow-graph-canvas-page.tsx` | 只读节点画布（阶段分组、节点卡片、next/back/exception 边） |
| `packages/views/workflows/workflow-runs-page.tsx` | 管理标签页增加「节点工作流」列表与「打开」 |
| `apps/web/app/[workspaceSlug]/(dashboard)/workflows/graphs/[id]/page.tsx` | 画布路由 |
| `WORKFLOW-ENGINE.md` | 执行语义、API/UI 草案、P0–P5 里程碑 |

P2（已完成）：
| 文件 | 改动 |
|---|---|
| `server/internal/handler/workflow_graphs_update.go` | `PUT /api/workflow-graphs/{id}` 整体替换；已有运行历史时拒绝 |
| `server/cmd/server/router.go` | 注册 PUT |
| `packages/core/api/client.ts` | `updateWorkflowGraph()` |
| `packages/views/workflows/workflow-graph-canvas-page.tsx` | 可编辑画布：拖拽节点、连线模式、属性面板、出边管理、增删节点/阶段、自动布局、保存 |

P2 边界：执行器与运行态叠加在 P3/P4。

## 升级流程

```bash
cd /root/multica            # WSL 内
git fetch upstream --tags   # upstream 走 ghfast.top 代理
git log --oneline HEAD..upstream/main | head -20
git merge upstream/main     # 或 git rebase upstream/main
# 冲突高发文件：Dockerfile、Dockerfile.web、.npmrc、apps/web/app/layout.tsx、workflow-editor-page.tsx
docker compose -f docker-compose.selfhost.yml -f docker-compose.selfhost.build.yml build
docker compose -f docker-compose.selfhost.yml -f docker-compose.selfhost.build.yml up -d
```

## 不要提交的东西

- `.env`（已在 `.gitignore`，含 JWT_SECRET / 数据库密码）
- `node_modules`、`.next`、构建产物
