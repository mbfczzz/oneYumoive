# 一语成影 · 网页版

一句话写成剧本、分镜和提示词，确认报价后生成影片，再剪辑、配音、导出。

- **业务与服务端**：Rust（axum + SQLite），见 `server/`
- **网页**：`web/`，中文，电脑和手机都能用，编译时打进程序里
- **IV Studio 工作室**：`engine/`，原项目 v1.3.1 的完整界面，管理员在 `/studio/` 打开。它仍是原来的 JavaScript，运行在自带的 Node 22 里，由 Rust 程序启动、看护和鉴权；界面是英文

## 安装与启动

需要 Linux、Rust、Node.js 18+（含 npm）、ffmpeg；要烧录中文字幕还需要中文字体（如 `fonts-noto-cjk`）。

```bash
./setup.sh    # 装依赖并构建，可重复运行
./start.sh    # 打开 http://127.0.0.1:8090
```

第一次打开时会要初始化码，它在 `data/setup-code.txt` 里，用来创建管理员。其他成员由管理员在「成员」里添加。

成员可以在「设置」里改密码，管理员可以在「成员」里替别人重设。忘了管理员密码时，先停掉程序，在服务器上运行：

```bash
target/release/yiyuchengying reset-password 用户名
```

## 用 Docker 部署

每次推到 `main`，GitHub Actions 会先跑测试，再构建镜像、把容器真的跑一遍，都通过后发布到 `ghcr.io/mbfczzz/oneyumoive`（标签 `latest` 和提交号，amd64）。服务器上只需要 `docker-compose.yml` 这一个文件：

```bash
docker compose up -d                                  # 打开 http://127.0.0.1:8095
docker compose exec yiyu cat /data/setup-code.txt     # 初始化码
docker compose pull && docker compose up -d           # 升级，数据保留
```

- 端口用 `YIYU_PORT` 改，只听本机，外网访问照下文交给 Nginx
- 回到某个旧版本：`YIYU_IMAGE=ghcr.io/mbfczzz/oneyumoive:提交号 docker compose up -d`
- 作品、账号和密钥都在 `yiyu-data` 卷里。改成挂载宿主机目录时，要先 `chown 10001:10001` 那个目录
- 重设密码：`docker compose stop`，再 `docker compose run --rm yiyu reset-password 用户名`
- 自己构建：`docker build -t yiyu .`，然后 `YIYU_IMAGE=yiyu docker compose up -d`

## 接入中转站

视频、生图、配音和文本都走你自己的中转站，服务器不需要显卡。管理员在「设置」里填三项：

| 项 | 说明 |
| --- | --- |
| 中转站地址 | 已预填 `https://managed.tcmzhan.com/managed`。只填域名也行，会自动找到 `/managed` |
| 密钥 | 管理工作区里创建的 `managed_…` Key。加密保存在 `data/` 里，页面不会再显示 |
| 本站公网地址 | 中转站要从这里下载参考图。不填时只能用文字生成 |

保存后会读取中转站的 `/v1/models`，时长、清晰度、画幅和参考图上限都以它为准，不用手工配置。再勾选要给大家用的模型即可。

用到的接口：`GET /v1/models`、`POST /openapi/v1/generations`（视频）、`POST /v1/images/generations` 和 `/v1/images/edits`、`POST /v1/audio/speech`、`POST /v1/chat/completions`、`GET /v1/tasks/{id}`。

不接中转站也能用剧本、分镜、提示词、版本、分镜预演、录音、剪辑和导出。「分镜预演」是在服务器上用图片拼成的动态样片，不是 AI 生成的影片。

- 每次视频和生图提交前都要确认。站内点数只管成员用量；封装层公布了价格表，提交前就能看到这一单扣多少积分
- 提交途中断网或重启时，结果不明的任务不会自动重发，避免重复扣费
- 中转站没有取消接口，已经交出去的任务会做完并照常扣费

IV Studio 工作室的云端生成也会转到中转站，只用同型号的模型，对应关系列在「设置」里。它的本地模型、LoRA 训练、本地配音和语音转写需要显卡或本地引擎，不经过中转站。

## 设置项（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `YIYU_ADDR` | `127.0.0.1:8090` | 监听地址 |
| `YIYU_DATA` | `./data` | 数据目录 |
| `YIYU_ENGINE` | `./engine` | IV Studio 引擎目录 |
| `YIYU_ENGINE_OFF` | 空 | 设为 `1` 时不启动工作室，其他功能不受影响 |

## 放到公网

中转站要能打开 `https://你的域名/ref/…` 才能取到参考图，反向代理不要拦这个路径。

程序本身只提供 HTTP。请放在带 HTTPS 的反向代理后面，并传 `X-Forwarded-Proto: https`（登录 Cookie 据此加上 Secure）。Nginx 示例：

```nginx
location / {
    proxy_pass http://127.0.0.1:8090;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 1h;
    client_max_body_size 2g;
}
```

工作室能读写服务器上的文件、使用已保存的密钥，所以只对管理员开放。管理员账号只给信任的人。

## 备份

停掉程序后复制整个 `data/`。其中 `secret.key` 用来解开已保存的密钥，丢了就要重新填写密钥。

## 开发

```bash
cargo test
cargo run     # 调试版直接读取 web/ 里的文件，改完刷新即可
```

## 许可

`web/img/hd/` 里的大图由 `web/img/` 的同名图用 Real-ESRGAN（BSD-3-Clause，realesr-general-x4v3）放大得到；换图时两处都要放。

首页标题字体 `web/font/title.woff2` 取自 Noto Sans CJK（SIL OFL 1.1），只含标题用到的字；改标题文案要重新截取。

`engine/iv-studio/` 来自 [hollisorg/iv-studio](https://github.com/hollisorg/iv-studio)，MIT 许可，版权归 Infinite Variance，原文件保留在 `LICENSE`、`TERMS.md` 和 `THIRD_PARTY_NOTICES.md`。源码没有修改，网页适配都在 `engine/shim/` 和 `engine/build.mjs`。
