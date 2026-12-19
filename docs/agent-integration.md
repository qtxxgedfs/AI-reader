# 让不同 Agent 使用同一个 AI Reader

只需选一种可用的调用方式。不要在宿主和下属 Agent 重复注册同名工具。安装在实际运行 Agent 的主机上，远程主机、容器和 WSL 需要各自能访问运行时、项目和资料库。

## 给安装助手的任务

请先检查本机有哪些 Agent、它们支持的工具协议和已存在的同名配置。优先选宿主级 MCP，其次是用户级 MCP 或 CLI。只合并必要的条目，保留其他服务器，修改前备份配置。不要写入个人登录凭据、放宽系统脚本执行策略或连接个人浏览器。报告配置位置、作用域、验收证据和卸载方法。若无法授权，请明确报告，不能把注册成功等同于阅读成功。

## 安装与调用

1. 在希望长期保留的仓库目录运行 npm ci --ignore-scripts，然后 npm test。确认 node reader.js --help 正常。
2. **支持 MCP stdio**：按 [配置模板](../config/mcp.example.json) 合并配置。command 推荐 node 的绝对路径，args 传 server.js 的绝对路径。也可传 reader.js 的绝对路径及第二个参数 --mcp。工作目录不必是仓库。工具名 read_article，必填参数 url。不要把普通 HTTP /read 当作 MCP 地址。
3. **只支持执行命令**：在仓库内运行 npm install -g --ignore-scripts . 并确认 npm 全局命令目录在 PATH。换个目录运行 ai-reader --version 和 ai-reader --help。在受限 PowerShell 中使用 npm.cmd 和 ai-reader.cmd。若无全局安装权限，直接用 node 加 reader.js 的绝对路径。宿主用参数数组传递 URL，避免拼接 shell 文本。stdout 为 JSON，查看 dir 下的 article.md，检查 errors。
4. **自建工具调用框架**：声明 read_article(url)，由宿主验证用户授权后调用上面的命令或 README 中的本地 HTTP 服务，再把 Markdown 返回给模型。确认模型可以收到正文，远程模型不能直接读取本机文件。只在可信本机使用该 HTTP 服务。
5. **可选 Skill**：将 [SKILL.md](../skills/ai-reader/SKILL.md) 放到宿主支持的用户技能目录，如 ~/.agents/skills/ai-reader/SKILL.md。其他宿主可以转写为用户规则。它说明何时阅读和如何教学，不提供可执行工具。

## 宿主选择

- [Orca](https://orca.dev/docs/agents/mcp-servers)：Settings → MCP servers → Custom server，选择当前主机、所需助手及未来工作区。若 From plugins 已有 ai-reader，勿重复添加。
- [Cursor](https://cursor.com/guides/coding-agent-mcp) 与 [Antigravity](https://antigravity.google/docs/mcp/)：优先使用各自用户级 MCP 设置。配置键和加载方式以所用版本为准。
- [DeepSeek API](https://api-docs.deepseek.com/guides/tool_calls/)：模型给出调用参数，由所在 harness 提供执行能力。先查该 harness 是否已有 MCP 客户端。
- 上述是接入建议，不能代替每个宿主的真实测试。

## 验收与卸载

在没有项目规则的空目录启动新会话，发一条公开文章链接并要求讲解，不提示工具名。核实工具调用记录、归档时间、正文关键词和下载结果。需要时由本人批准调用。只列出工具名不算完成。

先移除宿主注册项，再移除自己安装的 Skill。npm 全局安装可用 npm uninstall -g ai-reader。确认无其他用户后再移动仓库，library 内资料请另行备份。升级时重新安装锁定依赖、运行测试、重启相关宿主会话。
