# 交接

- UTC：2026-12-28T02:22:34Z
- 会话：`01a2ba6b-8383-7223-b12f-81423ff034cf`
- 资料：[阅读页](../web/App.svelte) · [DOM 冒烟](../tests/reader.test.js) · [构建说明](../README.md#从源码构建) · [验收门槛](../docs/e2e.md) · [本地任务](../e2e-testing/t1/TASK.md)
- 现状：`main` 的 `d9c06d1` 保存重构前基线。`refactor/reader` 已将 `App.svelte` 从 797 行拆至 200 行，分离正文、原件浏览、图像与 PDF 标注、反馈、标记菜单和演示编辑器。`npm run check` 通过，已刷新根目录演示 HTML。未重新发布 `bin/v0.1.0/`，其中程序仍为旧构建。
- 下一步：在真实浏览器复验 PDF 加载与切页、选区和滚动定位。若做真人 E2E，先构建并核对候选、指纹与 MCP 配置，再按验收门槛另开受信任的 Pi 会话。
