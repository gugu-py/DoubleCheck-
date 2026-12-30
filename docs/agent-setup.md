# DoubleCheck Agent README：安装和升级 MCP 与 Skill

收到本页链接时，直接完成下载、校验、安装和配置合并。不要让非技术用户复制命令。安装时不要求选择工作区，不创建项目。需要用户确认权限或重启客户端时再询问。不覆盖宿主已有的其他 MCP server，不读取无关私密目录。配置前读 [隐私与数据边界](privacy.md)。

## 1. 选择版本与平台

先从 [最新稳定版](https://github.com/gugu-py/DoubleCheck-/releases/latest) 确认一次 `<tag>`（含 `v`），固定该标签下载。**以下步骤适用于 v0.3.0 起的动态工作区版本**。若发布页仍是 v0.2.5，该版只支持固定 `-root` 和单文件 Skill；需要动态工作区时说明尚未发布，可从本版源码构建。用户选择旧版时按该标签的 [旧版安装说明](https://github.com/gugu-py/DoubleCheck-/blob/v0.2.5/docs/agent-setup.md) 操作，不混装。

POSIX 上运行 `uname -s` 和 `uname -m`，Windows PowerShell 上运行 `[System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture`。

| 系统 | 架构 | 文件 |
|---|---|---|
| Linux | x86_64 / amd64 | `doublecheck-linux-amd64` |
| Linux | aarch64 / arm64 | `doublecheck-linux-arm64` |
| macOS | Intel x86_64 | `doublecheck-darwin-amd64` |
| macOS | Apple Silicon arm64 | `doublecheck-darwin-arm64` |
| Windows | x64 / AMD64 | `doublecheck-windows-amd64.exe` |
| Windows | ARM64 | `doublecheck-windows-arm64.exe` |

## 2. 下载与校验

安装和升级都要取得同一发布版本的 MCP 程序、跨平台 Skill 包和校验清单。下载到新建的临时目录，公开仓库无需 token：

```text
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/<文件名>
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/doublecheck-skill.zip
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/SHA256SUMS
```

Linux / macOS 可用 `curl -fL <URL> -o <目标文件>`，Windows PowerShell 可用 `Invoke-WebRequest <URL> -OutFile <目标文件>`。已有 `gh` 时也可用 `gh release download <tag> --repo gugu-py/DoubleCheck- --pattern "<文件名>" --pattern doublecheck-skill.zip --pattern SHA256SUMS --dir "<目标目录>"`。

分别核对程序和 ZIP 在 `SHA256SUMS` 中对应文件名的 SHA-256，下例按实际平台替换程序名：

```sh
# Linux
sha256sum doublecheck-linux-amd64 doublecheck-skill.zip
# macOS
shasum -a 256 doublecheck-darwin-arm64 doublecheck-skill.zip
```

```powershell
Get-FileHash -Algorithm SHA256 -Path .\doublecheck-windows-amd64.exe, .\doublecheck-skill.zip
```

缺少记录或校验失败就停止，不执行文件、不加载 Skill。无法下载 Release 时可从可信源码构建：确认 Node 22.13+、Go 1.26.12+，在仓库根目录执行 `npm ci` 和 `npm run build`，从同一 `bin/v<package.json 版本>/` 取程序、ZIP 和清单。

## 3. 安装程序与完整 Skill

程序放入用户可写的专用目录，如 `~/.local/bin`、`~/bin` 或 `%USERPROFILE%\tools\doublecheck\`。Unix 用 `chmod +x <程序路径>`。macOS 若阻止已校验的程序启动，在用户同意后仅对该文件执行 `xattr -d com.apple.quarantine <程序路径>`。Windows 文件被阻止时在校验后用 `Unblock-File <程序路径>`。不要关闭系统安全防护。

将 ZIP 解压至空临时目录（POSIX：`unzip doublecheck-skill.zip -d unpacked`；PowerShell：`Expand-Archive .\doublecheck-skill.zip -DestinationPath .\unpacked`），检查以下文件（已发布的 v0.3.0 不含 `evidence.md`）：

```text
doublecheck/
  SKILL.md
  references/first-use.md
  references/evidence.md
```

程序 `-version`、`SKILL.md` 的 `metadata.version` 和去掉 `v` 的标签必须一致。已校验的程序可用 `-skill-zip` 向标准输出导出完整 ZIP；离线恢复时按原始字节保存，避免 shell 转码，再按清单校验。`-skill` 只输出入口 Markdown，不足以单独安装。

- 按宿主文档或现有 Skill 目录确认位置，使用宿主原生机制安装整个 `doublecheck/` 目录。常见布局为 `<宿主的 skills 目录>/doublecheck/SKILL.md` 和同级 `references/first-use.md`。升级时检查实际加载位置，避免加载旧副本。
- 宿主没有 Skill 机制时，把完整目录保存到用户目录，在已有的用户或项目指令文件中加入简短指引，要求使用 DoubleCheck 前先读该 `SKILL.md` 的绝对路径。保留无关指令。

## 4. 配置宿主 MCP

新安装只注册程序**绝对路径**，不传工作区。下例为通用 stdio 配置；若宿主有专用命令，用其方式合并。不要猜测配置位置或修改无关文件。

Linux / macOS：

```json
{
  "mcpServers": {
    "doublecheck": {
      "command": "/absolute/path/to/doublecheck-linux-amd64"
    }
  }
}
```

Windows：

```json
{
  "mcpServers": {
    "doublecheck": {
      "command": "C:\\Users\\you\\tools\\doublecheck\\doublecheck-windows-amd64.exe"
    }
  }
}
```

- **升级已有 `-root` 配置**：默认保留固定目录限制。只有用户同意让 Agent 动态选择目录时才移除 `-root` 及其值。需要固定目录时使用 `"args": ["-root", "<已有专用项目目录绝对路径>"]`。
- 不要把可执行文件放进 `args`，不用已移除的 `-session`、`-sessions-dir`。不要把 `-no-open` 写入长期配置；每个项目首次成功写入通常会打开浏览器。
- 更新后按宿主方式刷新或重启，使其重新拉起 stdio 进程并加载 Skill。

## 5. 验证安装

在宿主中核对与同版 Skill 相符的工具。已发布的 v0.3.0 提供 `open_workspace`、`read_annotations` 和 `write_annotations`。带 `references/evidence.md` 的版本另有 `inspect_evidence`、`resolve_evidence`，且 `write_annotations` 支持 `batch_file`。各工具都有可选 `workspace` 参数。确认宿主发现本版 [Skill](../skills/doublecheck/SKILL.md) 并能读取相对链接的 [首次使用指南](../skills/doublecheck/references/first-use.md)；没有 Skill 机制时确认指令文件已生效。缺任一项就报告缺口，不假定安装完成。不用脚本、手写 stdio 或 HTTP 代替宿主 MCP 取证。

**安装验证到此结束**，不要为了验证而初始化项目。告诉用户以后只需把材料交给你并说“用 DoubleCheck 检查 / 打开”。收到实际任务后再按已安装 Skill 的 `references/first-use.md` 选择项目，无需重新配置宿主。

## 常见问题

| 现象 | 处理 |
|---|---|
| `ENOENT`、权限拒绝或双击无反应 | 核对命令绝对路径；Unix 执行 `chmod +x`；Windows 用 `.exe` 结尾的文件 |
| `Exec format error`、Bad CPU type | 平台或架构选错，重新选择对应文件 |
| 工具仍是旧版或没有 `workspace` | 核对程序路径及版本，重启宿主；排除旧版同名 server |
| 找不到首次使用指南 | 从同版 ZIP 重新安装完整目录，保留相对路径 |
| 提示 `no .dcheck` | MCP 进程目录未初始化；调用 `open_workspace` 传项目目录绝对路径，不改宿主配置 |
| 浏览器没有自动出现 | 服务只监听 `127.0.0.1`；直接打开返回 URL；`-root DIR -project` 可单独启动界面 |
| 提示锁占用或修订冲突 | 在同一工作区重新 `read_annotations`，核对修订和人工标注后再提交，不强制重放 |

运行时不依赖 Node 或 Go。前端及定位器依赖许可可用 `<二进制> -licenses` 查看。
