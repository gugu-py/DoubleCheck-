# 对拍 DoubleCheck

在本机浏览器对照 AI 交付物与可信原件。左侧自动打开已标注的交付物，右侧可导入原件。两栏文件只读，均可标注和相互引用。支持 Markdown、普通和扫描 PDF、图片、Word `.docx`、Excel `.xlsx`。

[实现与边界](docs/implementation-plan.md) · [Agent 全平台安装](docs/agent-setup.md) · [隐私与数据边界](docs/privacy.md) · [Agent Skill](.agents/skills/doublecheck/SKILL.md) · [真人 E2E](docs/e2e.md) · [历史决策](docs/decisions.md)

## 打开项目

已有二进制时无需安装 Node 或 Go。用对应平台的可执行文件替换命令中的 `doublecheck`。指定专用工作区，避免授权整个主目录：

```sh
doublecheck -root /path/to/workspace -project
```

`-project` 不连接 Agent；默认自动打开浏览器，`-no-open` 仅输出地址。新项目左侧为空，等待 Agent 标注交付物。顶部「导入原件」可直接选工作区文件；也可把文件直接拖入窗口，确认后复制到工作区。支持一次选择或拖入多个文件，内容相同则复用，不覆盖同名文件。

- **阅读布局**：拖动中间分隔线调整两栏宽度，双击恢复默认。顶部日月按钮切换浅色与深色，图片和 PDF 保留原色。
- **搜索原件**：顶部「搜索原件」按钮或 `Ctrl/⌘ K` 搜文件、引用、批注及可提取的正文，候选项实时高亮匹配文字，方向键选中、回车跳转。图片和扫描页不做 OCR。
- **文字**：在 Markdown、Word 或普通 PDF 中划选。**图片和扫描 PDF**：切到框选后拖出矩形。
- **Excel**：双击单格，按住鼠标拖选连续区域，或单击起点后按 Shift 点击终点。拖到边缘自动滚动。
- 选好后可直接保存，也可添加批注或在另一栏再选一处建立引用。悬停时两栏联动高亮，点击标注回跳，目录仅通过「标注」按钮主动打开。蓝色为 AI，黄色为人工，绿色为当前聚焦。
- 在同一工作区重新启动即可恢复。`.dcheck` 是带版本号的 JSON，含明文批注及选中文字，不复制原件。路径改变后按 SHA-256 找回，内容改变保留旧标注、不自动迁移。`.dcheck.lock` 是跨进程写锁文件，空文件留在磁盘属正常，勿手动删除。只在提交期间独占，陈旧修订会被拒绝。

## 连接 Agent

无位置参数、不加 `-project` 时是 MCP stdio 服务。例如：

```json
{"mcpServers":{"doublecheck":{"command":"/absolute/path/to/bin/v0.2.4/doublecheck-linux-amd64","args":["-root","/absolute/path/to/workspace"]}}}
```

**v0.2 只有两个 MCP 工具。** 文件发现、解析、生成和修改由宿主原生工具完成。没有旧版工具别名、会话目录参数或自动存档迁移。更新配置后重启客户端，旧版存档不被改写。

1. `read_annotations({})` 读取当前修订号、标注和本机 URL。可单独或同时按 `author`（`human` / `ai`）和 `file` 过滤，例如 `{"author":"human","file":"报告.md"}`。文件匹配引用两端，历史标注请核对 `hash`。
2. `write_annotations` 原子增改删 **AI** 标注。假设工作区已有 `报告.md`，包含唯一短语「应付金额」，且当前修订为 0：

```json
{"revision":0,"annotations":[{"file":"报告.md","role":"deliverable","anchor":{"kind":"text","quote":"应付金额"},"comment":"请核实是否含税。"}]}
```

首次成功写入默认打开项目页。工具返回新修订号、标注 ID 和 URL。浏览器人工批注保存后，Agent 须主动读回，不会被自动唤醒。冲突时重读并核对，不强制覆盖。更多格式和引用示例见 [Skill](.agents/skills/doublecheck/SKILL.md)。

服务仅绑定 `127.0.0.1`。随机链接只在进程存活时有效，持有者可访问该工作区阅读器，请勿转发。本地锁不阻止外部程序直接修改文件。

## 单文件预览与构建

- `doublecheck report.md` 使用同一阅读器的单栏布局，仅加载指定文件的快照。批注在进程退出时清除，不启用目录访问、导入、MCP 或 `.dcheck`。
- 源码需要 Node 22.13+、Go 1.26.12+。执行 `npm ci`，再运行 `npm run check`（前端单测、构建、Go vet/test、组件及真实 stdio 集成测试）或 `npm run build`（检查后构建六个平台）。`npm run build:web` 只生成 `dist/` 中的正式阅读器与许可清单，干净仓库需在 `go test` 前执行。编辑 `web/`，不要手改生成的 HTML。
- 发布目录 `bin/v<版本号>/` 含 Windows、macOS、Linux 的 amd64 / arm64 程序、`SHA256SUMS`、README、`docs/` 和 Agent Skill。版本取自 `package.json`；同版本成功构建会替换该版本。用 `-version` 查看程序版本，`-licenses` 查看前端依赖许可。
