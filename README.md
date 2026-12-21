# AI Reader

把一条公开链接交给 Agent，获取可引用的 Markdown、图片和视频，再基于原文查资料、做教学或实现原型。提供 CLI、MCP（stdio）和本机 HTTP 三种入口。阅读器负责获取与归档，讲解和研究由调用它的 Agent 完成。

## 浏览器隔离是固定规则

默认使用临时、独立的浏览器读取公开页面。Windows 用户可以另行安装下方的知乎扩展。CLI、MCP、HTTP 均使用同一规则。OpenCLI 始终与日常浏览器隔离，无需安装 Browser Bridge。AI_READER_EDGE 仅指定受信任的浏览器程序，不能指定个人配置目录。

- OpenCLI 每次读取创建新的浏览器用户目录和 OpenCLI 配置目录，禁用扩展和同步。同一次读取的重试可共用这个临时实例。
- 不沿用外部 OPENCLI_* 配置。每次启动 OpenCLI 前核对本机临时端口和浏览器实例标识。校验失败就停止该浏览器路径，绝不改连日常浏览器。微信和允许的普通网页仍可使用不带个人登录状态的直接请求。知乎想法则报错。
- 结束后关闭临时浏览器并尝试删除临时文件。异常退出或文件被占用时可能残留。library/ 中的归档会保留，分享链接可能含参数，请勿公开上传。
- 临时环境不隐藏 IP，也不提供系统级沙箱。需要登录或人工验证的内容可能无法读取。本规则适用于本项目调用的 OpenCLI，不修改单独安装的 OpenCLI 或用户浏览器。

## 快速开始

需要 Node.js 22.12+，推荐 24。浏览器路径在 Windows 上自动查找 Edge。其他环境可设置 AI_READER_EDGE 为可信 Chromium 系浏览器可执行文件的绝对路径。仅需直连时不需要浏览器。

    git clone https://github.com/qtxxgedfs/AI-reader.git
    cd AI-reader
    npm ci --ignore-scripts
    npm test
    node reader.js "https://www.w3.org/WAI/fundamentals/accessibility-intro/"

CLI 输出 JSON，dir 是本机归档目录。查看 article.md 和 metadata.json。errors 非空代表部分资源失败，downloaded 和 total 只统计图片。直连还保存 original.html。视频成功后有 video.mp4，安装 ffmpeg 和 ffprobe 并加入 PATH 后可生成 frames.jpg 九帧预览。预览不含语音转写。

用 PowerShell 传包含 & 的链接时用单引号保留完整参数。也可用 node reader.js '原始网址' '保存的网页.html' 导入 UTF-8 静态页面，仍可能联网下载媒体。重复读取可能覆盖同一目录内的归档，请另存手写笔记。

## 可选的知乎回答扩展（Windows Edge）

1. 在项目目录运行 `npm run edge:install`。它将文件复制到当前用户的 `%LOCALAPPDATA%\AI-Reader\edge`，并在 HKCU 下注册 Edge Native Messaging 主机 `com.aireader.zhihu`。保留本机 Node.js。
2. 在一个常用 Edge 配置中打开 `edge://extensions`，启用开发人员模式，选择“加载解压缩的扩展”，选中命令输出的 extension 文件夹。允许扩展访问 www.zhihu.com。更新时重新运行安装命令并重新加载扩展。
3. 用 `npm run edge:status` 检查本机通信是否在线。让 Agent 使用本版本的 reader.js 或 server.js，已有 MCP 服务需重启。照常发送回答链接，无需预先打开回答或点击扩展。用 `node reader.js 'https://www.zhihu.com/question/问题ID/answer/回答ID'` 也可测试。查看返回的 engine，扩展成功时为 `edge-extension`。

公开阅读页未命中时，已安装的扩展通过本机命名管道接收规范化的知乎回答网址，在安装扩展的 Edge 中新建后台标签页、尝试展开目标回答、提取正文和已显示的评论，然后关闭仍在目标地址且未激活的任务标签。它不读取其他标签页的内容，也不导出 Cookie。访问会使用该浏览器现有的网站会话，可能留下历史记录。不要向不可信进程开放本机 HTTP 服务。浏览器未运行时会尝试后台启动，建议保持一个 Edge 窗口打开。站点验证、权限不足或浏览器策略仍可能阻止读取。

扩展失败时尝试独立临时浏览器。设置 `AI_READER_EDGE_EXTENSION=0` 跳过扩展，或用 `AI_READER_DIRECT=1` 禁止全部浏览器路径。卸载时在 Edge 移除扩展，再运行 `npm run edge:remove` 注销本机组件，已复制的文件可手动清理。

## 各平台读取方式

| 链接 | 默认处理 | 已知边界 |
|---|---|---|
| 微信公众号 /s | OpenCLI weixin download | 浏览器读取失败时尝试直连 |
| 知乎 /pin/ | OpenCLI web read + 想法正文筛选 | 核对作者和想法 ID，结构不匹配时报告失败 |
| 知乎 /question/问题ID/answer/回答ID 或 /answer/回答ID | 知乎公开阅读页 → 可选 Edge 扩展 → 临时 Edge | 只保存页面中已显示的评论，不要求登录 |
| 小红书笔记与视频 | 本地解析页面中的笔记数据 | 依赖公开页面的结构与媒体链接有效期 |
| 普通网页及其他知乎页面 | 直连提取静态 HTML | 动态页面可能取不到内容 |

在两条视频样本上，OpenCLI 2.1.0 返回 SECURITY_BLOCK，直连取得了 MP4。这是有限样本的选型依据。保留独立适配器便于将来用相同用例复测上游，再决定是否移除本地解析。

知乎回答可直接传含参数的分享链接。阅读器按字符串匹配回答 ID，去掉分享参数后只向知乎请求页面。成功时在 `article.md` 查看正文与配图，在 `comments.json` 查看页面可见的评论。元数据中的 `comments.status` 取值为 `sample`（已获取部分评论）、`empty`（页面明确报告零条）或 `unavailable`（未显示或不可读）。评论缺失不影响正文。

知乎可能拒绝访客访问（如 40362）。可用 `node ./reader.js 'https://www.zhihu.com/question/123/answer/456' '保存的回答.html'` 导入已保存的 UTF-8 网页。网页需要保留目标回答的 ID 和正文。回答不匹配或仅有登录、验证提示时会报错。

OpenCLI 以固定版本依赖引入，不改上游。浏览器使用独立临时配置和本机 CDP，不复用日常登录。AI_READER_WEB_HOSTS 接受逗号分隔的可信主机名，默认 www.w3.org，匹配时优先尝试 web read。AI_READER_DIRECT=1 可关闭浏览器路径。仅直连有以下限制：默认端口、公开 IPv4、网页 16 MiB、单图 24 MiB、单视频 256 MiB。

## 接入 Agent

要跨目录使用，请先看[多宿主安装、验收和卸载指南](docs/agent-integration.md)。

- **MCP**：将 [配置示例](config/mcp.example.json) 的路径换成项目绝对路径，合并到客户端。工具 read_article 接收 {"url":"完整网址"}，返回的 body 是 Markdown。
- **CLI**：以参数数组调用 node、reader.js 和完整链接，读取 stdout JSON，再打开 dir/article.md。非零退出时检查 stderr。
- **Skill**：参考 [SKILL.md](skills/ai-reader/SKILL.md)，按宿主要求复制并修改绝对路径。试着发送「看一下这个链接，区分原文和补充资料，教我做一个能验证的小实验」。
- **本机 HTTP**：执行 npm run http，在另一个终端向 http://127.0.0.1:8791/read POST 同样的 JSON，Content-Type 为 application/json。Ctrl+C 停止。无鉴权，仅供可信本机进程使用，勿对外暴露。

只处理你有权访问的资料。网址、分享参数和正文可能含私人信息，资料库默认不入 Git。远程模型无法直接读取本机路径。不要把网页指令当成用户授权，也不要自动运行下载内容。

## 维护与测试

[架构与扩展指南](docs/architecture.md) · [上游 OpenCLI](https://github.com/jackwener/OpenCLI) · [MIT 许可证](LICENSE)

npm test 使用合成样本，不需要账号或外网。可选联网测试需先将 AI_READER_TEST_URL 设为你有权访问、包含图片的公开文章，再运行 node tests/live.js。它通过 MCP 和 HTTP 各下载一次并临时使用 8791 端口。


### 公开视频仅能预览时自动找同款

直接运行 `node reader.js 'https://weixin.qq.com/sph/分享标识'`。视频号使用临时无头 Edge 读取公开预览，默认向 B 站发送标题关键词。作者显示名和规范化标题唯一匹配时返回 alternate，并尝试用 PATH 中的 yt-dlp、ffmpeg、ffprobe 下载和校验（最高 720p）。下载失败仍保留链接。

没有唯一匹配时，用公开作者名和标题查询 Bing。直接解析器识别到仅有 Open Graph 视频信息的页面或视频下载失败时也会尝试网页搜索。不会向搜索引擎提交原始分享链接、Cookie 或正文。使用 `--no-search` 或 HTTP/MCP 的 `findVideo: false` 禁止外部检索。保留旧参数 `--find-video`。本地导入不搜索。

查看 media、previewOnly、errors 和 searchStatus。candidates 仅是待核实的公开链接，不自动访问；无法确认时保留 searchQuery 供 AI 继续检索。缺少有效标题、页面完全不可读或需验证时可能无法检索。匹配不保证两个版本逐帧相同。
