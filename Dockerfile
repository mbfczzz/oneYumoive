# CI 用 Docker Hub；别的环境拉不动时可换镜像源，例如 --build-arg BASE_IMAGE_REGISTRY=public.ecr.aws/docker/library
ARG BASE_IMAGE_REGISTRY=docker.io/library

# 1. IV Studio 工作室
FROM ${BASE_IMAGE_REGISTRY}/node:22-trixie-slim AS engine
WORKDIR /app/engine
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY engine/package.json engine/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY engine ./
# 工作室页面里的配图用主站的
COPY web/img /app/web/img
RUN node build.mjs && npm prune --omit=dev --no-audit --no-fund && node_modules/node/bin/node --version

# 2. Rust 服务。先只编译依赖，平时改代码不用重来
FROM ${BASE_IMAGE_REGISTRY}/rust:1.100-slim-trixie AS server
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock ./
COPY server/Cargo.toml server/
RUN mkdir -p server/src web && echo 'fn main() {}' > server/src/main.rs && cargo build --release --locked && rm -rf server/src target/release/yiyuchengying target/release/deps/yiyuchengying-*
COPY server server
COPY web web
RUN touch server/src/main.rs && cargo build --release --locked

# 3. 运行环境：ffmpeg 合成视频，Noto CJK 用来烧录中文字幕；chromium 给智能剪辑渲染画面、读取产品网页，curl、git、procps 给工作室用
FROM ${BASE_IMAGE_REGISTRY}/debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates chromium curl ffmpeg fontconfig fonts-noto-cjk git procps tini && rm -rf /var/lib/apt/lists/* \
    # 容器里没有 chromium 自带沙箱需要的权限，由容器本身隔离
    && echo 'export CHROMIUM_FLAGS="$CHROMIUM_FLAGS --no-sandbox --disable-dev-shm-usage"' > /etc/chromium.d/container \
    && useradd --uid 10001 --create-home --home-dir /home/yiyu --shell /usr/sbin/nologin yiyu && install -d -o yiyu -g yiyu -m 700 /data
COPY --from=engine /app/engine /app/engine
COPY --from=server /app/target/release/yiyuchengying /usr/local/bin/yiyuchengying
# 家目录放在数据卷里，升级镜像后设置还在
ENV HOME=/data/home YIYU_ADDR=0.0.0.0:8090 YIYU_DATA=/data YIYU_ENGINE=/app/engine
USER yiyu
WORKDIR /app
VOLUME /data
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["/app/engine/node_modules/node/bin/node", "-e", "fetch('http://127.0.0.1:8090/api/me').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["tini", "--", "yiyuchengying"]
