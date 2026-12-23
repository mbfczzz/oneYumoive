#!/usr/bin/env bash
# 验收一个刚启动的空实例：建管理员 → 示例片 → 分镜预演 → 粗剪 → 带中文字幕导出 → 工作室可用
# 用法：scripts/smoke.sh http://127.0.0.1:8090 初始化码
set -euo pipefail
base=$1 code=$2 jar=$(mktemp) out=$(mktemp); trap 'rm -f "$jar" "$out"' EXIT
api() { curl -fsS -b "$jar" -c "$jar" -H 'x-yy: 1' -H 'content-type: application/json' -X "$1" "$base/api$2" ${3:+--data "$3"}; }
until_ok() { local n=$1; shift; for ((i = 0; i < n; i++)); do "$@" && return 0; sleep 1; done; echo "超时：$*" >&2; return 1; }
api POST /setup "$(jq -n --arg c "$code" '{code:$c,name:"ci",password:"ci-password-1"}')" >/dev/null
p=$(api POST /projects '{"sample":"lastboat"}' | jq -r .id)
q=$(api POST /quotes "{\"project_id\":\"$p\",\"model\":\"preview\",\"tier\":\"480p\"}" | jq -r .id)
j=$(api POST /jobs "{\"quote_id\":\"$q\",\"request_id\":\"smoke-000001\",\"confirmed\":true}" | jq -r .id)
job_ended() { [ "$(api GET "/jobs/$j" | jq -r .status)" != running ]; }
until_ok 120 job_ended
[ "$(api GET "/jobs/$j" | jq -r .status)" = done ] || { api GET "/jobs/$j" | jq '.segments[].error' >&2; exit 1; }
echo "分镜预演 通过"
api POST "/projects/$p/cut" "{\"job_id\":\"$j\"}" >/dev/null
e=$(api POST /exports "{\"project_id\":\"$p\",\"video\":true,\"srt\":true,\"burn\":true,\"res\":\"480p\"}" | jq -r .id)
export_ended() { api GET "/projects/$p/exports" | jq -e '.[0].status|IN("done","failed")' >/dev/null; }
until_ok 180 export_ended
api GET "/projects/$p/exports" | jq -e '.[0].status=="done"' >/dev/null || { api GET "/projects/$p/exports" | jq '.[0].error' >&2; exit 1; }
curl -fsS -b "$jar" "$base/api/exports/$e/files/0" -o "$out"; [ "$(stat -c %s "$out")" -gt 100000 ]
echo "带字幕导出 通过"
engine_up() { api GET /engine | jq -e .up >/dev/null; }
until_ok 60 engine_up
curl -fsS -b "$jar" "$base/studio/" | grep -q boot.js
echo "IV Studio 工作室 通过"
