# 交接

- UTC：2026-12-28T08:36:30Z
- 会话：`01a2bbc3-3394-73da-92ec-e39f14f4dcf6`
- 资料：[运行与 MCP](../README.md) · [Agent 全平台安装](../docs/agent-setup.md) · [隐私与数据边界](../docs/privacy.md) · [实现与边界](../docs/implementation-plan.md) · [Skill](../skills/doublecheck/SKILL.md) · [真人验收门槛](../docs/e2e.md)
- 现状：`feature/project-annotations` 已推送公开仓库 `https://github.com/gugu-py/DoubleCheck-`（GitHub 将中文名规范化为 `DoubleCheck-`，默认分支为当前分支）。根 README 以非技术用户和 Agent 对话为主，顶部含界面封面图 `docs/cover.png`，提供复制一句话给 WorkBuddy/豆包工作自动安装；详细下载、校验、MCP 与 Agent Skill 安装及验证放在 Agent README。Skill 已独立到顶层 `skills/doublecheck/SKILL.md`（不在 `.agents` 内），内部文档链接为公开仓库绝对链接，便于装入宿主 skills 目录；不支持 Skill 的宿主保存文件并在指令文件中引用其绝对路径。README 只保留隐私与 Agent 安装两个链接。`.gitignore` 覆盖 `experiment/`、`e2e/`、`e2e-testing/`，远端重克隆确认跟踪树和全历史均无这些路径。
- 发布：GitHub Release `v0.2.4` 已更新，含六平台程序、`SHA256SUMS` 与 `SKILL.md`（`/releases/latest/download/<文件名>` 可用，已核对）。本地 `bin/v0.2.4/` 同步包含更新后的 README、docs、Skill 与校验和。完整检查通过：8 项 web 单测、24 项 DOM/集成测试、Go 测试。
- 下一步：真实浏览器验收与正式 T2 仍缺真实材料。Linux 预览 PID 258669，地址见 `.local-rehearsal/v024-preview.log`。委派仅 DeepSeek Flash：编码 max，E2E 或模拟 high；OpenAI 子代理须用户事先批准。
