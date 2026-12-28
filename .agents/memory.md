# 交接

- UTC：2026-12-28T07:33:39Z
- 会话：`01a2ba7e-23cf-7223-b12f-8145c9069511`
- 资料：[运行与 MCP](../README.md) · [实现与边界](../docs/implementation-plan.md) · [Skill](skills/doublecheck/SKILL.md) · [真人验收门槛](../docs/e2e.md) · [实验室](../experiment/README.md)
- 现状：`feature/project-annotations` 未提交。v0.2.1 在双栏/标注/Excel 拖框/项目 JSON + 系统写锁与修订校验基础上，新增栏宽拖动、浅深主题、悬停联动、手动批注目录及跨原件搜索。MCP 仅 `read_annotations`（作者与文件组合）和 `write_annotations`。`npm run build`、46 项 JS、Go 测试、六平台 SHA256SUMS 通过，36 对是协议覆盖，非视觉验收。未改 v0.1.0 和 v0.2.0 二进制。
- 现状：Linux v0.2.1 预览 PID 227771，地址见 `.local-rehearsal/v021-preview.log`，与 v0.2.0（PID 213172）共用 `.local-rehearsal/v02/` 虚构样例和五条 AI 引用。新成品已做 DOM 冒烟，不计真人验收。
- 下一步：等待用户在真实浏览器核验交互；正式 T2 仍缺真实资料。用户限定委派仅 DeepSeek Flash：编码 max，E2E 或模拟 high；OpenAI 子代理须用户事先批准。已停两个先前启动的 OpenAI 子代理。
