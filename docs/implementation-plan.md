# DoubleCheck v0.3 项目模式

## 边界

左侧只读 AI 交付物，右侧只读可信原件。两栏都能选区、批注、查看对侧证据和反向定位。没有内置模型、账号、云服务、数据库、文档编辑、OCR 或公式计算。单文件 Markdown CLI 复用同一阅读器和标注协议，只提供指定文件的单栏快照与进程内批注。

```text
宿主原生文件工具 → 工作区文件 ← Go os.Root → 本机 Svelte 阅读器
Agent → inspect_evidence / resolve_evidence → 工作区任务目录（账本、标注草稿、问题清单）
Agent ⇄ open_workspace / read_annotations / write_annotations ⇄ .dcheck ⇄ 人工标注
```

Go 绑定 127.0.0.1，同一进程内各工作区共用监听端口，独立持有 `os.Root`、随机路径和浏览器首次打开状态，校验 Host 与写请求 Origin。五个 MCP 工具按调用中的 `workspace` 绝对路径选择目录；省略时要求 MCP 进程工作目录已有 `.dcheck`，不跟随上一次调用。`-root DIR` 保留固定目录限制，`-project` 仍需 `-root`。浏览器只按登记指纹取文件；工作区外的原件经用户确认上传，内容相同优先复用，同名异内容拒绝覆盖。文件选择器跳过隐藏目录和 `node_modules`。单文件限 128 MiB，Office 声明解压体积限 256 MiB，项目 JSON 限 32 MiB。

## 持久化与协作

- `open_workspace` 按阅读器的格式过滤规则递归返回完整相对路径列表、工作区绝对路径、修订号、URL 和本次是否初始化。子目录内的 `.dcheck` 作为项目线索，未经打开不代表已校验。仅提示，不自动切换。重新调用会刷新列表；不要求旧客户端先调用它。
- 动态模式首次显式指定已有目录时，缺少 `.dcheck` 就按正常写锁协议创建修订号 1 的空项目；已有项目只读校验，不重置损坏的文件。固定模式继续从内存修订号 0 开始，首次提交才落盘。
- `.dcheck` 保存 `schemaVersion`、`revision`、`documents` 与 `annotations`。位置引用记相对路径、角色、SHA-256 和格式锚点；不保存文件副本。批注及选中引文为本地明文。文件路径是别名，按指纹和角色投影标注。读取已有项目不会修改项目；人工保存时，若登记路径已消失，才把本次提交核验过的同角色、同格式、同指纹路径写回文档和历史引用两端。保留仍在的副本路径。旧内容被替换或删除后保留历史，不自动迁移；恢复相同字节时可重新定位。
- 所有提交先独占 `.dcheck.lock`（Unix flock / Windows LockFileEx），再重读项目、核对基础修订号、校验作者和整批操作，最后同步临时文件并同目录改名。锁只在提交期间持有；进程退出由系统释放。不得删除或替换锁文件。原件编辑器、手改 JSON、非本地同步盘不受锁协议保护。
- 浏览器轮询项目修订号及文件元数据提示，冲突保留草稿；人工和 AI 标注分开写入。MCP 不接受指定作者的写入，不代写交付物。协议见 [Skill](../skills/doublecheck/SKILL.md)。
- `write_annotations` 既可内联提交，也可传工作区相对路径 `batch_file`，JSON 文件仅含 `annotations`、`delete`，修订号仍取自调用。两种方式共用同一套校验、锁和事务，HTTP 不接受文件提交。

## 证据定位器

- `inspect_evidence` 提供 Markdown 标题、正文分段预览或精确搜索，PDF 按物理页导航。`resolve_evidence` 在 `.dc/tmp/<任务>/` 中读事实账本，按文件、页分组核对两端，按原顺序将完整配对和问题分别写入新的子目录。定位不提交、不改变已有项目修订号。格式和处理步骤见[账本指南](../skills/doublecheck/references/evidence.md)。
- `internal/evidence/` 离线运行，不依赖 Node、浏览器或本机 PDF 命令。Goldmark 和 Word 正文 XML 构造检索文本，复杂格式可能与阅读器不同。唯一文本只保存引文；指定 `context` 时附带有原文校验的 UTF-16 区间。PDF 依据文字层、字形位置、裁切框和旋转生成待核候选，不能确定位置时不输出矩形。扫描页不做 OCR。调用者确认后的区域和单元格锚点必须绑定原件指纹。

## 阅读和定位

`web/Project.svelte` 管理双栏、草稿和项目刷新；`web/project/Viewer.svelte` 负责生命周期及统一的 `paint`、`jump`、可选 `zoom` 和 `find`。各格式位于 `web/renderers/`。

- Markdown / DOCX：markdown-it 和 docx-preview 生成安全正文，文字锚点为唯一精确引文或 UTF-16 区间，CSS Highlights 不改变 DOM。以内容复核为目标，不加载外链、Word 嵌入对象、文档字体和复杂版式。
- PDF：PDF.js Viewer，每栏独立 Worker。划词转页内归一化矩形，扫描件用区域。禁用脚本、表单和可执行链接。
- 图片：Annotorious 框选、Panzoom 平移缩放，按整图比例保存。
- XLSX：SheetJS CE 读取已保存的值，AG Grid Community 虚拟滚动。多表按原始行列定位。支持单格、反向拖选、边缘自动滚动及 Shift 扩展。不复刻 Excel 样式、合并单元格外观、图表或计算引擎。

## 安装与隐私

MCP 与 [doublecheck Skill](../skills/doublecheck/SKILL.md) 同版交付。`-skill` 输出入口 Markdown；`-skill-zip` 输出含 `references/first-use.md` 和 `references/evidence.md` 的完整 `doublecheck-skill.zip`。构建保留该 ZIP 及可安装目录 `skills/doublecheck/`。自动检查比对内嵌内容、Skill 版本和 MCP 版本，并通过真实 stdio 服务验证 Skill 中的发布示例。面向 Agent 的平台选择、校验、MCP 配置和故障排查见 [Agent 快速安装](agent-setup.md)。本地存储、访问边界、宿主数据流和清理方式见 [隐私与数据边界](privacy.md)。

## 验收

`npm run check` 包含单元、组件、DOM、进程与协议集成测试。`pairing_test.go` 用独立的最小协议输入覆盖 6×6 文件角色、引用和原件字节，不能代替实际视觉验收。实机还需检查两栏同时打开同一格式、缩放滚动、跨页/跨表回跳、文件换版提示和并发冲突草稿；发布前单独按[真人 E2E](e2e.md)核验。交叉编译不等于在目标系统上运行。
