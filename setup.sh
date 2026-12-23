#!/usr/bin/env bash
# 安装依赖并构建。可以重复运行；不会动 data/ 里的数据。
set -euo pipefail
cd "$(dirname "$0")"
need() { command -v "$1" >/dev/null || { echo "缺少 $1。$2" >&2; exit 1; }; }
need cargo "请先安装 Rust：https://rustup.rs"
need node "请先安装 Node.js 18 以上版本，它只用来安装依赖。"
need npm "它通常随 Node.js 一起安装。"
need ffmpeg "Ubuntu/Debian：sudo apt install ffmpeg"
need ffprobe "它随 ffmpeg 一起安装"
command -v fc-list >/dev/null && [ -z "$(fc-list :lang=zh)" ] && echo "提醒：系统里没有中文字体，烧录的中文字幕会变成方块。可安装 fonts-noto-cjk。" >&2
echo "1/3 安装 IV Studio 引擎依赖"
# npm 会按当前 Node 的版本跳过不匹配的组件，所以先取引擎指定的 Node 22，再用它来装
want=$(node -p "require('./engine/package-lock.json').packages['node_modules/node'].version")
boot=$PWD/engine/.node
[ "$("$boot/node_modules/node/bin/node" -v 2>/dev/null)" = "v$want" ] || npm install --prefix "$boot" --no-save --no-audit --no-fund "node@$want"
(cd engine && PATH="$boot/node_modules/node/bin:$PATH" npm ci --no-audit --no-fund)
echo "2/3 构建 IV Studio 引擎"
(cd engine && node_modules/node/bin/node build.mjs)
echo "3/3 构建 Rust 服务"
cargo build --release --locked
echo "完成。运行 ./start.sh 启动。"
