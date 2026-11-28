#!/bin/bash
# 拉取上游 multica-ai/multica 并合并到本地定制分支，然后重建镜像
# 用法: bash sync-upstream.sh [--no-build]
set -euo pipefail
cd "$(dirname "$0")"

COMPOSE="docker compose -f docker-compose.selfhost.yml -f docker-compose.selfhost.build.yml"

echo "==> 拉取上游（经 ghfast.top 代理）"
git fetch upstream --tags --prune

echo "==> 上游新增的提交:"
git log --oneline HEAD..upstream/main | head -20 || true
COUNT=$(git rev-list --count HEAD..upstream/main || echo 0)
if [ "$COUNT" = "0" ]; then
  echo "已是最新，无需合并。"
  exit 0
fi

echo "==> 合并 upstream/main（冲突参考 PATCHES.md）"
if ! git merge --no-edit upstream/main; then
  echo ""
  echo "合并冲突，需手动解决："
  echo "  冲突高发: Dockerfile, Dockerfile.web, .npmrc, apps/web/app/layout.tsx,"
  echo "            packages/views/workflows/workflow-editor-page.tsx"
  echo "解决后执行: git add -A && git commit && bash sync-upstream.sh --no-build && bash sync-upstream.sh"
  exit 1
fi

if [ "${1:-}" = "--no-build" ]; then
  echo "合并完成（跳过构建）。"
  exit 0
fi

echo "==> 重建镜像"
$COMPOSE build backend frontend
echo "==> 重启服务"
$COMPOSE up -d
echo "==> 完成。状态："
$COMPOSE ps
