# 对拍 DoubleCheck

![对拍 DoubleCheck 界面：左侧为 AI 交付物及高亮标注，右侧为原始材料与图像框选](docs/cover.png)

## 把 AI 写的交付物和它依据的原始材料放在一起核对，高亮精确到句。

左侧是只读的 AI 交付物，右侧是只读的原件；看到需要核实的地方，直接划选文字、框出页面或图片、拖选 Excel 单元格，就能留下批注和引用证据。支持 Markdown、PDF（含扫描件）、图片、Word 和 Excel，原件不会被修改。


日常使用都在支持 MCP 的 Agent 里完成：把材料交给 Agent，让它分析、生成交付物，再用 DoubleCheck 打开或标注即可。不需要自己打开终端或输入命令。

**DoubleCheck 包含两个配套交付物。** 本机 MCP 程序提供阅读器、标注存储和读写工具；[doublecheck Skill](skills/doublecheck/SKILL.md) 指导 Agent 核对事实、定位证据和处理人工反馈。安装和升级时请同时更新两者，使用同一发布版本。

[安装与升级](docs/agent-setup.md) · [隐私与数据边界](docs/privacy.md)

## 复制这一句给 Agent，自动安装

把下面这句话复制给 WorkBuddy、豆包工作或其他支持 MCP 的 Agent：

> 请打开 https://github.com/gugu-py/DoubleCheck-/blob/main/docs/agent-setup.md ，按里面的步骤自动为我安装并配置 DoubleCheck，安装完成后告诉我怎样把材料交给你。

Agent 会自己识别 Windows、macOS 或 Linux 和 CPU 架构，下载对应程序、校验 SHA-256、配置 MCP 与 Agent Skill，并确认工具可用。安装时不用指定项目文件夹。首次使用时，Agent 选择你要核对的目录，DoubleCheck 自动创建或读取其中的 `.dcheck`。切换项目无需重启或修改配置。完整步骤只写在 [Agent README](docs/agent-setup.md) 里，供 Agent 阅读执行。

## 平常怎么用

1. 把合同、发票、Excel、扫描件等材料交给 Agent。
2. 让 Agent 分析并生成交付物，或说“用 DoubleCheck 打开这个项目 / 把这些证据标出来”。
3. 浏览器会打开双栏页面。左边看 AI 交付物，右边看原件；悬停标注会在另一栏临时预览对应位置，点击跳到最终位置。顶部「搜索原件」或 `Ctrl/⌘ K` 可按文件名、原文和批注查找。
4. 在页面里直接划选文字、框选页面或图片、拖选 Excel 单元格并写批注；也可以把文件拖入窗口导入，确认后复制到工作区，内容相同会复用，不覆盖同名文件。
5. 下次让 Agent 继续使用同一个项目文件夹即可恢复标注。蓝色是 AI 标注，黄色是人工标注，绿色表示当前聚焦。`.dcheck` 是项目内的明文标注文件，不含原件副本。

## 隐私

所有内容都在本机处理：程序只监听 `127.0.0.1`，不上传文件，没有账号、遥测或内置模型。工作区和 `.dcheck` 是本地明文，宿主 Agent 是否记录或向模型发送内容取决于你选择的宿主。详见 [隐私与数据边界](docs/privacy.md)。

## 维护与开发

源码构建运行 `npm ci`、`npm run build`。版本取自 `package.json`，产物位于 `bin/v<版本>/`。发布时将六个平台的程序、含首次使用指南的 `doublecheck-skill.zip` 和 `SHA256SUMS` 一起上传至同一 [GitHub Release](https://github.com/gugu-py/DoubleCheck-/releases/latest)。`doublecheck -skill-zip` 可离线导出同版完整安装包，`-skill` 只输出入口 `SKILL.md`。

[实现与边界](docs/implementation-plan.md) · [测试与真人验收](docs/e2e.md)
