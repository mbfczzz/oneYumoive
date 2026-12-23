#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[ -x target/release/yiyuchengying ] || { echo "还没有构建，请先运行 ./setup.sh" >&2; exit 1; }
exec target/release/yiyuchengying
