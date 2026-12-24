# 一语成影 · 网页版

一句话写成剧本、分镜和提示词，确认报价后生成影片，再剪辑、配音、导出。

- **业务与服务端**：Rust（axum + SQLite），见 `server/`
- **网页**：`web/`，中文，电脑和手机都能用，编译时打进程序里
- **IV Studio 工作室**：`engine/`，基于原项目 v1.3.1 改写，生成全部走中转站，页面已和主站合并成一套导航（首页、项目、镜头、剪辑、角色、声音、工具、素材库），影片和工作室项目在同一个列表，粗剪能送进剪辑台，角色库两边共用，中文界面，外观与主站一致，仅管理员可用。它仍是原来的 JavaScript，运行在自带的 Node 22 里，由 Rust 程序启动、看护和鉴权

## 能做什么

**影片**：从一句话或整段原文（剧本、长提示词）开始。先听懂人物、地点、时间和要求，再写故事、分场和分镜；短剧、带货、口播、动作短片、纪录片等各走自己的步骤。人物和场景定稿后，可以先拿一镜试拍、批量画分镜图、批量配音，看过总价再整片生成，最后剪辑、配乐、加字幕、导出和分享。

**工作室**：单个镜头、连续镜头、关键帧、改视频、放大、图片、角色、音色、歌曲、音效、动画、卡点短片等工具，另外还有：

- **网站宣传片**：填一个网址，自动截图、读文案、写分镜，做好素材后按音乐节拍剪成片子。页面上没有依据的说法会标出来
- **助手**：直接说要做什么。要花点或删除东西的，先出卡片说明价格和内容，点了允许才做
- **批量和日报**：让助手一次排最多 12 个镜头、每个几条，关掉网页也会继续做；做完在对话里给出报告、合集视频和说明
- **语音输入和朗读**：用浏览器自带的识别和朗读，不经过中转站。Chrome、Edge、Safari 可以用听写，部分浏览器会把声音发给它的厂商处理

## 安装与启动

需要 Linux、Rust、Node.js 18+（含 npm）、ffmpeg；要烧录中文字幕还需要中文字体（如 `fonts-noto-cjk`）；网站宣传片和读取产品网页需要 Chrome 或 Chromium。Docker 镜像里都带好了。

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

用到的接口：`GET /v1/models`、`POST /openapi/v1/generations`（视频）、`POST /v1/images/generations` 和 `/v1/images/edits`、`POST /v1/video/upscale`（放大）、`POST /v1/audio/speech` 和 `/v1/audio/generations`（配音、音乐、音效、翻译配音、人声分离）、`POST /v1/chat/completions`、`GET /v1/tasks/{id}`。

不接中转站也能用剧本、分镜、提示词、版本、分镜预演、录音、剪辑和导出。「分镜预演」是在服务器上用图片拼成的动态样片，不是 AI 生成的影片。

- 每次视频和生图提交前都要确认。站内点数只管成员用量；封装层公布了价格表，提交前就能看到这一单扣多少积分
- 提交途中断网或重启时，结果不明的任务不会自动重发，避免重复扣费
- 中转站没有取消接口，已经交出去的任务会做完并照常扣费

工作室也全部走中转站，用到的模型和对应关系列在「设置」里。要用齐全部功能，请在中转站上架：

| 功能 | 中转站里需要 |
| --- | --- |
| 拍镜头、动画、连续镜头、关键帧、音乐视频 | Seedance 2.5、HappyWan、Kling 4.5 任一 |
| 改视频（换人、换场景、去掉东西、换风格等） | HappyWan 或 Seedance 2.5，并勾上“支持视频编辑” |
| 放大视频 | `rh-upscale` |
| 图片、分镜草图、修帧 | 任一支持改图的图片模型 |
| 配音、音乐、音效、翻译配音、人声分离 | Seed Audio 1.5 |
| 写剧本和提示词、助手、审看 | 一个能看图、支持工具调用的文本模型 |

Seed Audio 1.5 在中转站里默认下架，要先在中转站后台启用，再回到「设置」点「保存并刷新模型」。

### 活的画面

站里当装饰用的图（首页的画面墙、挑类型和画风的卡片、这几步铺满整屏的背景）可以各配一段几秒的短片，配好以后这些地方就是会动的画面。短片不随程序附带，由管理员在「设置 → 活的画面」里点一下才开始做：

- 用勾选的视频模型里第一个能“照着一张图生成”的，照着原图做一段最短时长（不短于 5 秒）的视频。每张图有一句专门写的动作和运镜要求（写在 `server/src/live.rs` 的 `MOVES` 里），要的是一个动作明显的镜头，不是会动的照片。清晰度默认 720p，可以改
- 开始前会显示每段和总共的价格，确认后才交给中转站；不点就什么都不做，也不花钱。可以“先做一张看看”，也可以在“逐张查看”里把不满意的单独重做
- 需要先填好「本站公网地址」，中转站才取得到原图
- 做好的短片裁成 16:10、首尾接成循环，存在 `data/live/`（每张图一份大的、一份 640 宽的小样），所有访客都能看到；「全部撤掉」会删掉它们，画面变回静态图

自己的片子不用另做：首页的项目卡片会放这部片子最近做好的一段。工作室「工具」页的海报放的是原项目自带的示例视频。

画面看得见就自己播放，不用把鼠标移上去；同屏最多六段（手机两段），多出来的轮着放。系统开了“减少动态”或浏览器开了省流量时保持静态图。

原版靠显卡的功能，中转站能做的都改成了走中转站；中转站没有对应能力的（LoRA 训练、自动听写视频字幕、深度图等）已去掉。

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

`web/img/hd/` 里的大图由 `web/img/` 的同名图用 Real-ESRGAN（BSD-3-Clause，realesr-general-x4v3）放大得到，首页三维画面用的 `web/img/wall/` 再由它裁成 768×480；换图时三处都要放。

首页标题字体 `web/font/title.woff2` 取自 Noto Sans CJK（SIL OFL 1.1），只含标题用到的字；改标题文案要重新截取。

照片里找人脸用 [rustface](https://github.com/atomashpolskiy/rustface) 和 SeetaFace 的模型 `server/data/face.bin`（BSD-2-Clause，见 `server/data/face-LICENSE.txt`），只在本机运行。

`engine/iv-studio/` 来自 [hollisorg/iv-studio](https://github.com/hollisorg/iv-studio)，MIT 许可，版权归 Infinite Variance，原文件保留在 `LICENSE`、`TERMS.md` 和 `THIRD_PARTY_NOTICES.md`。源码已按中转站和本站界面改写，删掉了显卡、ComfyUI 和云端训练部分；运行适配在 `engine/shim/`，样式和中文在 `engine/embed/`。
