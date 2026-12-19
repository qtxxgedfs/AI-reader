# 架构决策：一个应用，独立适配器，共用归档

    CLI / MCP / HTTP
            ↓
      reader.js  read()
            ↓
       src/router.js
         ↙       ↘
    OpenCLI      direct → xiaohongshu.parseNote
         ↘       ↙
       src/archive.js

路由返回 OpenCLI 的站点名，未匹配时走 direct。reader.js 负责引擎选择、失败回退与兼容入口。OpenCLI 适配器管理临时浏览器、调用上游命令、处理其输出。直接读取适配器管理网络请求、通用 HTML 解析和媒体下载。小红书仅把页面状态转换为正文节点、元数据及媒体地址，不启动浏览器、不写磁盘。两条路径共用目录创建与 Markdown、JSON 写入，媒体分别由上游下载或直连下载。

## 取舍

维护上游分叉会增加升级合并成本。独立发布插件又需要额外的安装、版本兼容与发布流程。目前只有一个应用消费小红书解析器，模块边界已经足够。以后若其他 OpenCLI 用户也需要这个能力，可以基于合成样本向上游提交独立改进。

## 如何增加适配器

1. 先用少量有权读取的样本测试上游命令，核对正文、作者与实际媒体。
2. 如果上游结果可靠，在路由里加精确域名和路径条件。对于特殊结构，优先新增只做解析的模块，避免在 CLI、MCP、HTTP 三处各写一份逻辑。
3. 在 tests/core.js 添加合成页面和失败用例。不要提交真实分享令牌、浏览器配置或下载文件。
4. 运行 npm test 和可选联网测试。升级 OpenCLI 时检查命令行参数、包入口、输出布局及知乎边界匹配。

调用者使用 engine、platform、dir、body、errors 和 media 判断结果，CLI 省略 body。媒体失败时须检查 errors。OpenCLI 导出与直连归档的内容结构和时间显示可能有差异。

## 浏览器会话边界

src/browser-session.js 负责创建每次读取独有的目录、生成启动参数及校验 DevToolsActivePort 与本机浏览器身份。新增 OpenCLI 命令必须复用 src/adapters/opencli.js 的临时会话生命周期，禁止继承个人配置或在失败时使用默认 Browser Bridge。升级上游时重新测试失败路径及目录清理。
