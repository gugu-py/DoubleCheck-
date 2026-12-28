# 交接

- UTC：2026-12-28T07:57:48Z
- 会话：`01a2ba7e-23cf-7223-b12f-8145c9069511`
- 资料：[运行与 MCP](../README.md) · [实现与边界](../docs/implementation-plan.md) · [Skill](skills/doublecheck/SKILL.md) · [真人验收门槛](../docs/e2e.md)
- 现状：`feature/project-annotations` 已统一为 `web/` 一套阅读器：单文件 CLI 复用同一界面但仅提供文件快照与进程内批注；静态演示、旧实现、素材和旧测试已移到被忽略的本地 `experiment/`，正式构建/测试无隐式依赖。P0 已修：文件改名后轮询与标注能持续追踪新路径；导入失败在写锁内回滚。PDF Worker 与文件指纹逻辑已合并，无旧版 MCP 或存档依赖。
- 验证：v0.2.2 六平台构建与 `SHA256SUMS` 通过；`npm run check`、`go test -race ./...` 通过；无 `experiment/dist/bin` 的干净源码检查通过；旧静态演示迁出后 17 项测试通过。实际二进制验证了改名→修改→恢复、改名后人工保存、单文件 CLI 隔离和批注保存。均为自动校验，不是真人 E2E。
- 现状：Linux v0.2.2 预览 PID 247739，地址见 `.local-rehearsal/v022-preview.log`，使用独立复制的虚构工作区。正式 T2 仍缺真实材料。
- 下一步：用户在真实浏览器核验；T2 须另起会话与真实工作区。委派仅 DeepSeek Flash：编码 max，E2E 或模拟 high；OpenAI 子代理须用户事先批准。
