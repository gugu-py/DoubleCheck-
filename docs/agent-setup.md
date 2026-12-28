# DoubleCheck Agent README：安装和升级 MCP 与 Skill

收到用户提供的本页链接时，直接完成安装和配置，不要让非技术用户复制命令。能由你执行的下载、校验、目录创建和配置合并由你完成；需要用户选择专用工作目录、确认系统权限或重启客户端时再询问。不要覆盖宿主已有的其他 MCP server，不读取无关私密目录。

## 1. 选择二进制

安装或升级都需要同一发布版本的两项交付物：一个对应平台的 MCP 程序和一份跨平台的 `doublecheck` Skill（`SKILL.md`）。两者都校验通过后再更新宿主；缺一项就报告安装未完成。以下是程序的六种选择：

| 系统 | 架构 | 文件 |
|---|---|---|
| Linux | x86_64 / amd64 | `doublecheck-linux-amd64` |
| Linux | aarch64 / arm64 | `doublecheck-linux-arm64` |
| macOS | Intel x86_64 | `doublecheck-darwin-amd64` |
| macOS | Apple Silicon arm64 | `doublecheck-darwin-arm64` |
| Windows | x64 / AMD64 | `doublecheck-windows-amd64.exe` |
| Windows | ARM64 | `doublecheck-windows-arm64.exe` |

POSIX 上运行 `uname -s` 和 `uname -m`。Windows PowerShell 上运行：

```powershell
[System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture
```

## 2. 下载、校验并放到用户目录

先从 [最新稳定版](https://github.com/gugu-py/DoubleCheck-/releases/latest) 确认一次 `<tag>`（含前缀 `v`），固定该标签下载对应程序、`SKILL.md` 与 `SHA256SUMS` 到临时目录，避免升级时混用不同版本。公开仓库无需口令或 token：

```text
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/<文件名>
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/SKILL.md
https://github.com/gugu-py/DoubleCheck-/releases/download/<tag>/SHA256SUMS
```

Linux / macOS 可用 `curl -fL <URL> -o <目标文件>`。Windows PowerShell 可用 `Invoke-WebRequest <URL> -OutFile <目标文件>`；已安装 `gh` 时也可运行 `gh release download <tag> --repo gugu-py/DoubleCheck- --pattern "<文件名>" --pattern "SKILL.md" --pattern SHA256SUMS --dir "<目标目录>"`。

核对所选文件在 `SHA256SUMS` 中的 SHA-256：

```sh
# Linux
sha256sum doublecheck-linux-amd64 SKILL.md
# macOS
shasum -a 256 doublecheck-darwin-arm64 SKILL.md
```

```powershell
# Windows PowerShell
Get-FileHash -Algorithm SHA256 -Path .\doublecheck-windows-amd64.exe, .\SKILL.md
```

两项哈希必须分别与 `SHA256SUMS` 中对应文件名的记录一致。自 v0.2.5 起匹配根目录的 `SKILL.md`；旧版本可能只列 `skills/doublecheck/SKILL.md` 或 `.agents/skills/doublecheck/SKILL.md`。缺少记录或校验失败就停止，不执行文件、不加载 Skill。建议放在用户可写的专用目录，如 `~/.local/bin`、`~/bin` 或 `%USERPROFILE%\tools\doublecheck\`，一般不需要管理员权限。

```sh
chmod +x /path/to/doublecheck-linux-amd64
```

macOS 若因从浏览器下载而阻止启动，且哈希已核对，在用户同意后对该文件执行 `xattr -d com.apple.quarantine /path/to/doublecheck-darwin-arm64`。Windows 若报告下载文件被阻止，在哈希核对后用 `Unblock-File .\doublecheck-windows-amd64.exe`；不要关闭系统安全防护。

无法下载 Release 时再从源码构建：确认 Node 22.13+、Go 1.26.12+，在仓库根目录执行 `npm ci` 和 `npm run build`，从同一 `bin/v<package.json 版本>/` 取程序、Skill 和校验清单。不要从未知来源或仅凭文件名推断安全性。

## 3. 准备专用工作区

先让用户指定一个专用项目文件夹（或确认你为当前任务新建的文件夹）。`-root` 是整个应用的读写授权边界，不要指向主目录、磁盘根目录或包含无关材料的目录：

```sh
mkdir -p /path/to/doublecheck-workspace
/path/to/doublecheck-linux-amd64 -version
```

输出版本号应与标签去掉 `v` 后一致。自 v0.2.5 起，`SKILL.md` 的 `metadata.version` 也必须匹配。已校验的程序可通过 `-skill` 将同版 Skill 原样输出到标准输出；离线恢复时按字节保存，避免 shell 转码，再与清单核对。`-root` 目录必须已经存在。不要把 `-no-open` 写进长期 MCP 配置；首次成功写入或显式 `-project` 时通常需要打开本机浏览器，若当时不需要启动浏览器，临时加 `-no-open` 并从工具结果取 URL。

## 4. 配置宿主 MCP

使用所选二进制的**绝对路径**，参数为 `["-root", "<专用工作区绝对路径>"]`。下面是通用 stdio 配置形状；若宿主有自己的 MCP 配置命令，用宿主的方式合并，保留其他 server。配置位置由宿主决定，不要猜测或修改无关配置文件。

Linux / macOS：

```json
{
  "mcpServers": {
    "doublecheck": {
      "command": "/absolute/path/to/doublecheck-linux-amd64",
      "args": ["-root", "/absolute/path/to/doublecheck-workspace"]
    }
  }
}
```

Windows：

```json
{
  "mcpServers": {
    "doublecheck": {
      "command": "C:\\Users\\you\\tools\\doublecheck\\doublecheck-windows-amd64.exe",
      "args": ["-root", "C:\\Users\\you\\doublecheck-workspace"]
    }
  }
}
```

JSON 字符串里的反斜杠要写成 `\\`，或统一使用 `/`。不要把可执行文件放进 MCP 配置的 `args`，不要使用已经移除的 `-session`、`-sessions-dir`，也不要保留旧工具名。更新配置后重启宿主客户端，使其重新拉起 stdio 进程。

## 5. 安装 Agent Skill

MCP 只提供 `read_annotations` 和 `write_annotations` 两个工具。Skill 是独立的宿主侧指令，负责标注角色、锚点坐标、修订冲突和人工反馈流程。配置 MCP 或执行 `-skill` 不会自动注册 Skill。升级时核对宿主实际加载的位置，避免继续使用旧副本。

把已校验的 `SKILL.md` 安装到宿主的 Skill 机制中：

- 先按宿主自身文档或已有 Skill 目录确认位置，使用宿主原生的 Skill 安装或注册方式；不要猜测或修改无关配置。通用布局是 `<宿主的 skills 目录>/doublecheck/SKILL.md`，例如本仓库的 `skills/doublecheck/SKILL.md`。安装后按宿主方式刷新或重启。
- 宿主没有 Skill 机制时，把 `SKILL.md` 保存到用户目录（例如与二进制同目录），并在宿主已有的用户或项目指令文件中加入简短指引，要求使用 DoubleCheck 前先读取该文件的绝对路径；不要覆盖或改动无关指令。
- Skill 内的说明链接指向公开仓库，单独复制 `SKILL.md` 不会失效。

## 6. 验证与首次使用

在宿主里确认 DoubleCheck 的工具列表只包含 `read_annotations` 和 `write_annotations`，并确认宿主能够发现本次安装的 `doublecheck` Skill；若宿主没有 Skill 机制，确认上面的指令文件已生效。无法确认时如实告诉用户缺口，不要假定已加载。不要手写 stdio 客户端或直接请求本地 HTTP 来代替宿主 MCP 取证。然后用宿主的原生文件工具把资料放入工作区，调用 `read_annotations({})` 取得修订号与本机 URL，写入带 `reference` 的 AI 标注，由用户打开 URL 浏览。安装确认后直接告诉用户：以后只需把材料交给你并说“用 DoubleCheck 检查 / 打开”，不用自己输入命令。

完整标注格式、坐标约定和修订流程见 [DoubleCheck Skill](../skills/doublecheck/SKILL.md)。数据会保存什么、会访问什么，见 [隐私与数据边界](privacy.md)。

## 常见问题

| 现象 | 处理 |
|---|---|
| `ENOENT`、权限拒绝或双击无反应 | 核对命令的绝对路径；Unix 执行 `chmod +x`；Windows 用 `.exe` 结尾的文件 |
| `Exec format error`、Bad CPU type | 平台或架构选错，重新选择六平台对应文件 |
| macOS“无法验证开发者” | 先校验 SHA-256；确认后只移除该文件的 quarantine 属性 |
| Windows SmartScreen 或文件被阻止 | 先校验 SHA-256；确认后 `Unblock-File`，不关闭安全防护 |
| 宿主仍显示旧工具或找不到工具 | 核对配置路径与 `-root`，重启宿主；确认没有旧版进程占用同名 server |
| 宿主找不到 `doublecheck` Skill | 按宿主文档确认 Skill 目录与加载方式；没有 Skill 机制时按第 5 节保存并用指令文件引用绝对路径 |
| 浏览器没有自动出现 | 服务只监听 `127.0.0.1`；使用返回的 URL 直接打开，检查本机浏览器；`-project` 可单独启动界面 |
| 提示锁占用或修订冲突 | 重新 `read_annotations`，核对最新修订和人工标注后再提交，不强制重放 |

运行时不依赖 Node 或 Go。前端依赖许可可用 `<二进制> -licenses` 查看；发布目录的 `SHA256SUMS` 用于传输完整性校验。
