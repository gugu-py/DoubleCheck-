# DoubleCheck v0.2 项目模式

## 边界

左侧只读 AI 交付物，右侧只读可信原件。两栏都能选区、批注、查看对侧证据和反向定位。没有内置模型、账号、云服务、数据库、文档编辑、OCR 或公式计算。单文件 Markdown CLI 复用同一阅读器和标注协议，只提供指定文件的单栏快照与进程内批注。

```text
宿主原生文件工具 → 工作区文件 ← Go os.Root → 本机 Svelte 阅读器
Agent ⇄ MCP read_annotations / write_annotations ⇄ .dcheck ⇄ 人工标注
```

Go 绑定 127.0.0.1，以随机路径隔离进程，校验 Host 与写请求 Origin。`-root` 是授权边界，请指定专用目录。浏览器只按登记指纹取文件；工作区外的原件经用户确认上传，内容相同优先复用，同名异内容拒绝覆盖。文件选择器跳过隐藏目录和 `node_modules`。单文件限 128 MiB，Office 声明解压体积限 256 MiB，项目 JSON 限 32 MiB。

## 持久化与协作

- `.dcheck` 保存 `schemaVersion`、`revision`、`documents` 与 `annotations`。位置引用记相对路径、角色、SHA-256 和格式锚点；不保存文件副本。批注及选中引文为本地明文。文件路径是别名，按指纹和角色投影标注。只读解析不会修改项目；人工保存时，若登记路径已消失，才把本次提交核验过的同角色、同格式、同指纹路径写回文档和历史引用两端。保留仍在的副本路径。旧内容被替换或删除后保留历史，不自动迁移；恢复相同字节时可重新定位。
- 所有提交先独占 `.dcheck.lock`（Unix flock / Windows LockFileEx），再重读项目、核对基础修订号、校验作者和整批操作，最后同步临时文件并同目录改名。锁只在提交期间持有；进程退出由系统释放。不得删除或替换锁文件。原件编辑器、手改 JSON、非本地同步盘不受锁协议保护。
- 浏览器轮询项目修订号及文件元数据提示，冲突保留草稿；人工和 AI 标注分开写入。MCP 不接受指定作者的写入，不提供文件列表、文档发布、会话恢复等工具。协议见 [Skill](../skills/doublecheck/SKILL.md)。

## 阅读和定位

`web/Project.svelte` 管理双栏、草稿和项目刷新；`web/project/Viewer.svelte` 负责生命周期及统一的 `paint`、`jump`、可选 `zoom` 和 `find`。各格式位于 `web/renderers/`。

- Markdown / DOCX：markdown-it 和 docx-preview 生成安全正文，文字锚点为唯一精确引文或 UTF-16 区间，CSS Highlights 不改变 DOM。以内容复核为目标，不加载外链、Word 嵌入对象、文档字体和复杂版式。
- PDF：PDF.js Viewer，每栏独立 Worker。划词转页内归一化矩形，扫描件用区域。禁用脚本、表单和可执行链接。
- 图片：Annotorious 框选、Panzoom 平移缩放，按整图比例保存。
- XLSX：SheetJS CE 读取已保存的值，AG Grid Community 虚拟滚动。多表按原始行列定位。支持单格、反向拖选、边缘自动滚动及 Shift 扩展。不复刻 Excel 样式、合并单元格外观、图表或计算引擎。

## 安装与隐私

MCP 与 [doublecheck Skill](../skills/doublecheck/SKILL.md) 同版交付。`-skill` 输出内嵌的同一份源文件；构建同时生成独立下载文件 `SKILL.md` 和可安装目录 `skills/doublecheck/`。自动检查比对内嵌内容、Skill 版本和 MCP 版本，并通过真实 stdio 服务验证 Skill 中的发布示例。面向 Agent 的平台选择、校验、MCP 配置和故障排查见 [Agent 快速安装](agent-setup.md)。本地存储、访问边界、宿主数据流和清理方式见 [隐私与数据边界](privacy.md)。

## 验收

`npm run check` 包含单元、组件、DOM、进程与协议集成测试。`pairing_test.go` 用独立的最小协议输入覆盖 6×6 文件角色、引用和原件字节，不能代替实际视觉验收。实机还需检查两栏同时打开同一格式、缩放滚动、跨页/跨表回跳、文件换版提示和并发冲突草稿；发布前单独按[真人 E2E](e2e.md)核验。交叉编译不等于在目标系统上运行。
