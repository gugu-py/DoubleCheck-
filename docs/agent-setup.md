# Agent 快速安装与配置

本页写给执行安装的 Agent。目标：判断平台，校验发布二进制，配置宿主 MCP，确认只暴露两个 DoubleCheck 工具。不要代用户选择工作区之外的目录，不要覆盖宿主已有的其他 MCP 配置。

## 1. 选择二进制

发布目录包含 `SHA256SUMS`、六个无安装器的单文件程序、README、`docs/` 和 Agent Skill；`SHA256SUMS` 覆盖程序与随附文档：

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

从发布包解压二进制与 `SHA256SUMS`；若从源码构建，先确认 Node 22.13+、Go 1.26.12+，在仓库根目录执行 `npm ci` 和 `npm run build`，产物在 `bin/v0.2.4/`。不要从命名相似但版本未知的文件推断安全性。

## 2. 校验并在受限位置放置

先核对所选文件在 `SHA256SUMS` 中的 SHA-256，再运行：

```sh
# Linux
sha256sum doublecheck-linux-amd64
# macOS
shasum -a 256 doublecheck-darwin-arm64
```

```powershell
# Windows PowerShell
Get-FileHash -Algorithm SHA256 .\doublecheck-windows-amd64.exe
```

哈希必须与 `SHA256SUMS` 对应行完全一致；不一致就停止，不执行文件。建议放在用户可写的专用目录，如 `~/.local/bin`、`~/bin` 或 `%USERPROFILE%\tools\doublecheck\`，一般不需要管理员权限。

```sh
chmod +x /path/to/doublecheck-linux-amd64
```

如果 macOS 因从浏览器下载而阻止启动，且哈希已核对，可在用户同意后对该文件执行 `xattr -d com.apple.quarantine /path/to/doublecheck-darwin-arm64`。Windows 若报告下载文件被阻止，可在哈希核对后用 `Unblock-File .\doublecheck-windows-amd64.exe`；不要关闭系统安全防护。

## 3. 准备专用工作区

`-root` 是整个应用的读写授权边界。只在用户指定的专用项目目录上授权，不要指向主目录、磁盘根目录或包含无关材料的目录：

```sh
mkdir -p /path/to/doublecheck-workspace
/path/to/doublecheck-linux-amd64 -version
```

应输出版本（当前发布为 `0.2.4`）。`-root` 目录必须已经存在。不要把 `-no-open` 写进长期 MCP 配置；首次成功写入或显式 `-project` 时通常需要打开本机浏览器，若当时不需要启动浏览器，临时加 `-no-open` 并从工具结果取 URL。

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

## 5. 验证与首次使用

在宿主里确认工具列表只包含 `read_annotations` 和 `write_annotations`。不要手写 stdio 客户端或直接请求本地 HTTP 来代替宿主 MCP 取证。然后用宿主的原生文件工具把资料放入工作区，调用 `read_annotations({})` 取得修订号与本机 URL，写入带 `reference` 的 AI 标注，由用户打开 URL 浏览。

完整标注格式、坐标约定和修订流程见 [DoubleCheck Skill](../.agents/skills/doublecheck/SKILL.md)。数据会保存什么、会访问什么，见 [隐私与数据边界](privacy.md)。

## 常见问题

| 现象 | 处理 |
|---|---|
| `ENOENT`、权限拒绝或双击无反应 | 核对命令的绝对路径；Unix 执行 `chmod +x`；Windows 用 `.exe` 结尾的文件 |
| `Exec format error`、Bad CPU type | 平台或架构选错，重新选择六平台对应文件 |
| macOS“无法验证开发者” | 先校验 SHA-256；确认后只移除该文件的 quarantine 属性 |
| Windows SmartScreen 或文件被阻止 | 先校验 SHA-256；确认后 `Unblock-File`，不关闭安全防护 |
| 宿主仍显示旧工具或找不到工具 | 核对配置路径与 `-root`，重启宿主；确认没有旧版进程占用同名 server |
| 浏览器没有自动出现 | 服务只监听 `127.0.0.1`；使用返回的 URL 直接打开，检查本机浏览器；`-project` 可单独启动界面 |
| 提示锁占用或修订冲突 | 重新 `read_annotations`，核对最新修订和人工标注后再提交，不强制重放 |

运行时不依赖 Node 或 Go。前端依赖许可可用 `<二进制> -licenses` 查看；发布目录的 `SHA256SUMS` 用于传输完整性校验。
