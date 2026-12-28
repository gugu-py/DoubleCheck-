# 对拍 DoubleCheck

默认双栏：左侧阅读 Agent 的 Markdown，右侧对照原件。没有外部来源时右栏显示 Markdown 原稿，可用右上角按钮收起。选中文字后才出现引用操作。

[产品决策与需求摘录](docs/decisions.md) · [实现边界](docs/implementation-plan.md) · [真人 E2E 验收](docs/e2e.md)

## 先试界面

直接打开 [index.html](index.html)，不用安装依赖。右上角切换「纯 Markdown」「对话引用」「图文年报」。点「编辑」可粘贴内容或打开本地 `.md`，也可以在「对话来源」填写原始提问。

- 对话样例故意保留 **20 人 / 30 人** 的冲突。点击摘要中的数字，对照用户原话。
- 年报样例有图片和扫描页。点击页码定位，右侧框选图标可以标记任意区域。年报里的 19.56% 和原文 15.96% 不一致。
- 右侧放大镜或 `Ctrl/⌘ K` 搜文件、字段、原文与 PDF 文本层，方向键选中后回车跳转。扫描件和图片可搜文件名、已引用字段，不做 OCR。
- PDF / 图片点「标注」拖框，文字直接划选，再选「仅标记」或「标记并引用」。悬停或点击页顶标记图标，可从标记或反馈引用跳回原处。演示里的反馈仅保存在浏览器。不要把 `index.html` 单独移走，年报预览用到了 `demo/` 图片。

## 本机运行

已有二进制时无需 Node 或 Go。用对应平台的可执行文件替代以下命令中的 `doublecheck`。直接阅读一个文件：

```sh
doublecheck report.md
```

启动后自动打开系统默认浏览器，进程运行时页面有效。MCP 页面顶部显示当前会话 ID 前 8 位，不展示访问令牌。`-no-open` 只输出地址，不拉起浏览器。文件模式不连接 Agent。

## 从源码构建

需要 Node 22.13+、Go 1.26.12+。在仓库根目录执行：

```sh
npm ci
npm run build
```

`npm run build` 先执行 `npm run check`，任一检查失败就停止，不替换 `bin/` 中的程序。检查顺序：Markdown 和搜索单元测试 → 编译 Svelte 及准备 PDF.js 资源 → `go vet` 与 Go 测试 → [DOM 冒烟](tests/reader.test.js)和[真实 stdio 进程集成测试](tests/mcp.test.js)。测试用虚构资料与临时会话目录，不访问真实案卷，也不算真人 E2E。

- `npm test` 或 `npm run check`：只执行上述检查。集成测试会临时构建本机程序，退出时清理。
- `npm run build:web`：仅刷新根目录 `index.html` 和 `dist/`。`main.go` 嵌入 `dist/`，因此干净仓库不能先跑 `go test`。改界面请编辑 `web/`，不要编辑生成的 HTML。
- `npm run build`：检查通过后生成 `bin/v<版本号>/`，包含 Windows、macOS、Linux 的 amd64 / arm64 六个程序及 `SHA256SUMS`。版本取自 `package.json`，同时写入 `-version` 和 MCP 初始化响应。相同版本重新构建会替换该版本的构建产物，保留其他版本。新候选请先用 `npm version patch --no-git-tag-version` 或显式指定新版本。

例如验证 `0.1.0` 的 Linux 构建：

```sh
cd bin/v0.1.0
./doublecheck-linux-amd64 -version
sha256sum -c SHA256SUMS
```

切换版本后要更新 MCP 配置中的绝对路径并重启客户端。图标来自 Lucide，PDF 阅读使用 PDF.js。

## 连接 Agent

无位置参数时运行 MCP stdio。示例配置（换成可执行文件的绝对路径）：

```json
{"mcpServers":{"doublecheck":{"command":"/absolute/path/to/bin/v0.1.0/doublecheck-linux-amd64"}}}
```

调用 `show_markdown` 只需要一个字段：

```json
{"markdown":"# 旅行计划\n\n周六上午出发。"}
```

工具启动本地浏览器并返回 `{id,url}`。Agent 也可把 URL 给用户。**不需要 Skill、特殊标签、API Key 或额外模型。** `prompt`、`sources` 都是可选项：

```json
{
  "markdown":"活动限 30 人。[核对要求](#prompt) · [公告](#notice)",
  "prompt":"活动限 20 人。",
  "sources":[{"id":"notice","title":"公告","text":"场地最多容纳 20 人。"}]
}
```

用户发送反馈后，让同一会话中的 Agent 调用 `read_feedback`，参数为 `{"id":"上次返回的 id"}`。这是主动读取，不会自动唤醒 Agent。返回最近 100 条消息及引用，不清空记录。

附件默认关闭。显式添加 `"args":["-root","/path/to/allowed-folder"]` 后可用 `{"id":"annual.pdf","path":"annual.pdf"}` 引用该目录内的 PDF 或图片。只授权专用目录。精确定位优先用包裹标签，如 `<dc ref="prompt#text@0,4">活动限额</dc>`，直接高亮正文中的短语。补充出处用 inline，如 `<!--dc:annual.pdf#2@65,340,935,391-->`。坐标和示例见 [Skill](.agents/skills/doublecheck/SKILL.md)。

## MCP 会话存档

每个 MCP 进程绑定一个会话目录。ID 优先级：`-session <ID>` → `DOUBLECHECK_SESSION_ID` → 子进程实际收到的 `PI_SESSION_ID` → 每次启动随机生成。可用字母、数字、下划线和连字符，最多 100 字符。宿主若复用同一进程服务多个聊天，应为每个独立会话启动单独进程并传不同 ID，不能仅靠页面自动识别聊天。不要在全局配置里写死共享 ID。

默认目录为系统用户配置目录下的 `doublecheck/sessions/`，可用 `-sessions-dir DIR` 指定父目录。结构如下：

```text
<完整会话 ID>/
  index/<文档 ID>.json           # 标题和时间，按文档独立提交
  documents/<文档 ID>/
    body.md                     # 原始 Markdown
    sources.json                # 提问、原文文本与附件信息
    file-*                      # 附件快照
    feedback/*.json             # 已发送的消息及坐标
```

`list_documents({})` 返回完整会话 ID 和本会话的文档列表。重启后用同一 ID 和存档根目录恢复，再调用该工具获取新链接。最近 8 份只是内存缓存；`read_feedback` 返回最近 100 条，历史仍保存在磁盘。本地 CLI 文件模式及静态演示不建 MCP 存档。

服务只绑定 `127.0.0.1`，链接包含随机凭据，不要转发。存档是本机明文，不自动过期。草稿和未发送标记保存在浏览器。敏感材料使用后关闭服务，清理对应会话目录和浏览器数据。详见 [实现与边界](docs/implementation-plan.md)。
