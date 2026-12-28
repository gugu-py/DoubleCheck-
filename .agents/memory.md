# 交接

- UTC：2026-12-28T08:08:11Z
- 会话：`01a2ba7e-23cf-7223-b12f-8145c9069511`
- 资料：[运行与 MCP](../README.md) · [实现与边界](../docs/implementation-plan.md) · [Skill](skills/doublecheck/SKILL.md) · [真人验收门槛](../docs/e2e.md)
- 现状：`feature/project-annotations`。正式界面只维护 `web/`，单文件 CLI 复用同一阅读器；演示、素材、旧实现与旧测试留在被忽略的本地 `experiment/`。v0.2.3 增加悬停对侧即时预览、点击无临时评论提示、搜索候选实时高亮。v0.2.4 支持把文件直接拖入窗口（多文件确认、复用相同内容、不覆盖同名），顶部「搜索原件」带文字按钮位于「导入原件」前。MCP 仍仅 `read_annotations`（作者/文件组合）与 `write_annotations`。
- 验证：v0.2.4 六平台构建与 `SHA256SUMS` 通过；`npm run check` 通过（web 单测 8 项、DOM/集成 24 项、Go）。实际 v0.2.4 页面 DOM 冒烟验证搜索实时高亮；拖放确认由组件测试覆盖，均非真人 E2E。T2 仍缺真实材料。
- 现状：Linux v0.2.4 预览 PID 258669，地址见 `.local-rehearsal/v024-preview.log`，使用独立复制的虚构工作区。下一步由用户在真实浏览器验收。委派仅 DeepSeek Flash：编码 max，E2E 或模拟 high；OpenAI 子代理须用户事先批准。
