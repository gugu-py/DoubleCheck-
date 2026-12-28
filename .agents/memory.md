# 交接

- UTC：2026-12-28T08:14:00Z
- 会话：`01a2ba7e-23cf-7223-b12f-8145c9069511`
- 资料：[运行与 MCP](../README.md) · [Agent 全平台安装](../docs/agent-setup.md) · [隐私与数据边界](../docs/privacy.md) · [实现与边界](../docs/implementation-plan.md) · [Skill](skills/doublecheck/SKILL.md) · [真人验收门槛](../docs/e2e.md)
- 现状：`feature/project-annotations`（已推送 GitHub，`origin` 为 `git@github.com:gugu-py/DoubleCheck-.git`，公开仓库，默认分支即此分支）。GitHub 将中文名规范化为 `DoubleCheck-`。v0.2.4 含拖入导入、顶部搜索按钮与全平台 Agent 安装/隐私文档；`bin/v0.2.4/` 共 13 个文件及 `SHA256SUMS` 已校验。`.gitignore` 显式覆盖 `experiment/`、`e2e/`、`e2e-testing/`，这些路径不在跟踪树和提交历史中。MCP 仅 `read_annotations` / `write_annotations`。
- 验证：`npm run build`、8 项 web 单测、24 项 DOM/集成测试、Go 测试通过；六平台交叉编译不等同于各平台实机验收。正式 T2 仍缺真实材料。Linux v0.2.4 预览 PID 258669，地址见 `.local-rehearsal/v024-preview.log`。
- 下一步：用户在真实浏览器验收；如需其他分支或远端命名的后续调整另行确认。委派仅 DeepSeek Flash：编码 max，E2E 或模拟 high；OpenAI 子代理须用户事先批准。
