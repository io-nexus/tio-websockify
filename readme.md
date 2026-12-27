# tio-websockify

`tio-websockify` 是基于 tio-boot 的 WebSocket 与 TCP 双向二进制转发服务，内置 noVNC 页面。浏览器通过 `/websockify` 连接已有 VNC 服务，即可操作远程桌面，无需安装 VNC 客户端。

项目同时提供 Docker 桌面环境，将 TigerVNC、XFCE、Google Chrome、Java 和转发服务放入一个容器，适合本地开发与远程调试。

```text
浏览器 noVNC → WebSocket /websockify → tio-websockify → TCP → VNC Server
```

## 功能

- 双向传递原始二进制数据，支持 VNC 的画面、键盘和鼠标操作。
- 每个 WebSocket 使用独立 TCP 连接，共享 TCP 客户端配置。某个方向写入积压时只暂停该方向的读取，避免慢客户端持续堆积数据。
- 正常关闭、客户端断网、后端断开及连接失败时联动清理连接。
- 后端地址支持主机名、IPv4 和 `[IPv6]:端口`，由服务端配置固定目标。
- 内置 [noVNC 1.7.0](https://github.com/novnc/noVNC/tree/v1.7.0)，支持双向文本剪贴板、弱网预设、自适应画质和实时网络统计。
- 提供返回 `RespBodyVo` 的 `GET /websocketify/index` 状态接口。
- Docker 桌面支持持久化、随机密码、健康检查和独立的构建/Chrome 代理。

## 仅构建和运行转发服务

准备 JDK、Maven 和用于读取 `build.txt` 的 `build` 命令。使用 JDK 8 构建，容器使用 Java 21 运行。Windows 构建前将 `build.txt` 的 `JAVA_HOME` 改成实际 JDK 安装目录。Linux 使用当前 `JAVA_HOME` / `PATH`。前端静态文件随 JAR 打包，不需要 npm 构建。

项目依赖 `nexus.io:tio-boot:2.1.9`。如果 Maven 仓库没有该版本，或缓存的同版本缺少新接口，先在 [tio-boot 源码目录](https://github.com/io-nexus/tio-boot/tree/bb1c327) 用 JDK 8 执行 `mvn clean install -DskipTests -Dgpg.skip=true`，再回到本项目构建。`bb1c327` 是本次核对的上游提交。

在项目根目录执行：

```bash
build
java -jar target/tio-websockify-1.0.0.jar --server.port=8080 --vnc-server=127.0.0.1:5901
```

`build.txt` 默认跳过 GPG 签名和测试。也可不依赖 `build` 命令，直接用 Maven 打生产包并运行测试：

```bash
mvn clean package -Pproduction -Dgpg.skip=true
python3 src/test/python/relay_integration.py
node --test src/test/js/clipboard.mjs src/test/js/network.mjs
```

第二个命令只需 Python 3 标准库和已打包的 JAR，会启动临时 TCP 服务和 Java 进程，验证双向慢读、并发会话、大帧顺序及断开清理。可用 `RELAY_JAVA` 指定 Java 可执行文件。第三个命令使用 Node.js（建议 22 或更新版本）测试剪贴板按键、档位切换和统计采样，不需要真实 VNC 服务。

打开 [noVNC 页面](http://localhost:8080/vnc.html)，WebSocket 路径使用 `websockify`，输入后端 VNC 密码即可连接。VNC 服务需要预先运行，端口通常为 `5900 + display`。例如 display `:1` 使用 `5901`。

| 配置 | 用途 |
| --- | --- |
| `server.port` | HTTP 和 WebSocket 共用的监听端口；上述示例显式设为 `8080` |
| `vnc-server` | 必填，目标地址，如 `127.0.0.1:5901` 或 `[::1]:5901` |

## 浏览器远程桌面

推荐用 `/vnc.html`。旧入口 `/vnc_auto.html` 会保留查询参数和 `#` 后的参数并跳转到主页面。`/vnc_lite.html` 是上游精简页面，不含下述扩展。远程访问请使用 HTTPS、WSS 和访问认证，反向代理需支持 `/websockify` 的 WebSocket 升级。不要把 VNC 密码写入 URL。

Maven 打包时为主页面和精简页面生成 `novnc-<构建时间>/` 资源目录，避免浏览器或 CDN 把旧版脚本与新版页面混用。请用 `mvn clean package` 构建，不单独替换 HTML。反向代理需保留该目录的相对路径，入口 HTML 不要设置长时间缓存。

### 双向文本剪贴板

1. **Windows → Linux**：在本机复制文本，点击浏览器中的远端输入框，按 `Ctrl+V`；XFCE 等终端通常用 `Ctrl+Shift+V`。页面只处理主动粘贴，不轮询本机剪贴板，也不申请读取权限。
2. **Linux → Windows**：打开侧栏的“剪贴板”，勾选“桌面聚焦时将远端文本自动复制到本机”，再点击远端桌面并在 Linux 应用中复制。此功能会覆盖本机剪贴板，只在信任的会话中使用；默认关闭，断开后重置。需要 HTTPS 或本机 `localhost` 等安全上下文，浏览器也必须允许写入剪贴板。
3. **手动方式**：若浏览器没有触发粘贴或不允许自动写入，可在侧栏文本框中手动复制或粘贴。向远端发送时先点击文本框外使编辑生效，再用远端应用的“粘贴”菜单。

仅支持文本，不传输图片或文件。“仅查看”模式不启用双向快捷操作。VNC 服务端需允许相应方向的剪贴板传输；中文和 emoji 需要 Extended Clipboard 支持，旧协议仅支持 Latin-1。扩展协议由服务端按需请求内容，弱网下请等一次粘贴完成再复制下一段。

### 弱网和实时统计

先试 [自适应 + 统计](http://localhost:8080/vnc.html?autoconnect=1&resize=scale&network=auto&stats=1)。若希望固定带宽较低的档位，在侧栏“设置 → 网络模式”切换，或用 [弱网](http://localhost:8080/vnc.html?network=weak&resize=scale&stats=1) 链接。切换无需重连。

| `network` | 模式 | 请求的远端分辨率 | 画质（0～9） | 回退到拉取时的请求上限 |
| --- | --- | --- | --- | --- |
| `manual` | 手动，首次使用默认 | 按原缩放设置 | 默认 6，可调 | 不额外限制 |
| `auto` | 自适应 | 标准、弱网、极弱网之间切换，不超过连接时的宽高 | 随档位 | 随档位 |
| `hd` | 高清 | 1920×1080 | 8 | 60 次/秒 |
| `standard` | 标准 | 1600×900 | 6 | 30 次/秒 |
| `weak` | 弱网 | 1280×720 | 3 | 15 次/秒 |
| `very-weak` | 极弱网 | 1024×768 | 1 | 10 次/秒 |

- 服务端支持 ContinuousUpdates 时，各档位均使用连续推送，切换档位也不用逐帧等待网络往返。此时更新频率由服务端控制，弱网档通过降低画质和分辨率节省带宽；频繁变化的画面可能比逐帧拉取消耗更多流量。仅在服务端不支持或停止推送时，才按表中上限拉取增量更新。
- 自适应从标准档开始，每秒采样，以最近 60 秒已完成探测的最低 RTT 为基准。稳定的高 RTT 不会单独触发降档。桌面有活动时，额外延迟连续 3 次达到 120 ms（标准 → 弱网）或 250 ms（弱网 → 极弱网），或持续收到数据但画面更新停滞，才会降档。连续 8 次画面流畅且额外延迟低于 120 ms（极弱网 → 弱网）或 60 ms（弱网 → 标准）时升档。空闲时不会因为低帧率降档；没有 Fence 支持时按流量和更新频率判断。
- 预设的压缩级别为 2；切回手动恢复原来的 `quality`、`compression`，不强制恢复旧分辨率。
- **预设可能改变其他人看到的共享桌面**。远端调整大小需要服务端支持 ExtendedDesktopSize 且不是仅查看模式。若服务端拒绝，可直接降低 VNC 服务启动分辨率。`resize=scale` 只缩放浏览器画布，本身不减少流量。
- 勾选“显示网络统计”或指定 `stats=1`，右下角显示生效档位、实际分辨率、每秒接收的 WebSocket 有效载荷、完整画面更新次数（FPS）以及到 VNC 服务端的往返时间（RTT）。静止桌面 0 FPS 属正常情况。服务端不支持 Fence 探测时 RTT 显示 `—`；`≥` 表示仍在等待响应。
- 自适应模式下还会显示 `Adaptive`、基准 `Base` 和当前 RTT 比基准多出的时间 `Δ`。差值包含转发和应用处理等耗时变化，不等于纯网络排队时间。`↓` 是实际接收速率，不是可用带宽上限。隐藏统计不影响自适应采样，打开统计不会重复探测。

**流量对照示例（旧版逐帧拉取）**：本机浏览器连接独立 TigerVNC，在各档位稳定后，用同一个 640×360 窗口以每秒 24 次滚动相同的文字和彩色图案，共 5 秒。浏览器收到的有效载荷分别为标准 5.75 MiB、弱网 1.91 MiB、极弱网 1.06 MiB，不含 TCP、TLS 和 WebSocket 头。这是该场景的测量值，不是固定节省比例。复测时应保持画面、操作时长和服务端相同，排除初次连接和分辨率切换时的全屏刷新。

## Docker 桌面：四种构建方式

镜像目前面向 **Linux amd64**。脚本适用于启用 systemd 的 Ubuntu / Debian；Windows 使用 Ubuntu WSL 内的 Docker Engine。需要管理员/root 权限，脚本会安装缺失的 Docker/Compose，并配置 Docker 服务代理；代理变化时会重启 Docker，影响该主机上的其他容器。已有 Docker Desktop 的环境应避免混用此脚本管理的 WSL Docker Engine。

所有命令都在项目根目录执行。无代理模式要求网络可直接访问 Maven 仓库、容器仓库、Debian 软件源和 Google Chrome 软件源。

### Windows WSL：无代理

Windows 准备 JDK、Maven、`build` 和 Ubuntu WSL。若 Maven 配置中已有代理，将对应 `<active>` 设为 `false`。PowerShell 执行：

```powershell
powershell -ExecutionPolicy Bypass -File docker/Start-Desktop.ps1
```

默认构建代理和 Chrome 代理均为空。脚本在 Windows 执行 `build`，再进入 WSL 构建和启动镜像，最后保留一个 WSL 终端。使用桌面期间保持终端打开。

### Windows WSL：有代理

例如 Windows HTTP 代理端口为 `10808`。先按下文配置 Windows Maven 的代理，然后执行：

```powershell
$gateway = (wsl -d Ubuntu -- sh -c "ip -4 route show default | cut -d ' ' -f 3 | head -n 1").Trim()
$proxy = "http://${gateway}:10808"
powershell -ExecutionPolicy Bypass -File docker/Start-Desktop.ps1 -BuildProxy $proxy -ChromeProxy $proxy
```

此示例适用于 WSL NAT 网络，Windows 代理需要监听 WSL 能访问的地址并允许相应防火墙流量。使用镜像网络或独立代理服务器时，将 `$proxy` 改为实际地址。Chrome 在容器内运行，不能用容器内的 `127.0.0.1` 访问 Windows 代理。仅构建需要代理时省略 `-ChromeProxy`。

### Linux：无代理

先准备 JDK、Maven 和 `build`，禁用 Maven 配置中已有的代理。然后执行：

```bash
build
sudo env BUILD_PROXY= CHROME_PROXY_SERVER= bash docker/wsl-desktop.sh up
```

脚本名称保留 `wsl-desktop.sh`，同样可用于启用 systemd 的 Ubuntu / Debian。空值会明确禁用脚本管理的代理，不会自动回退到网关地址。

### Linux：有代理

先按下文配置 Linux Maven 代理。以下示例中 `192.168.1.10:10808` 是宿主机及容器都能访问的 HTTP 代理，请替换成实际地址：

```bash
build
sudo env BUILD_PROXY=http://192.168.1.10:10808 \
  CHROME_PROXY_SERVER=http://192.168.1.10:10808 \
  bash docker/wsl-desktop.sh up
```

如果代理仅监听 Linux 宿主机 `127.0.0.1`，可以用于 Docker daemon，但镜像构建网络及 Chrome 容器不能直接访问该回环地址；请使用容器可达的宿主机地址。仅构建需要代理时使用 `CHROME_PROXY_SERVER=`。

### Maven 代理与 Docker 代理分别配置

`BUILD_PROXY` 负责脚本中的软件安装、Docker 拉取和镜像构建；`CHROME_PROXY_SERVER` 只负责桌面浏览器。它们不会自动配置 Maven。

需要 Maven 代理时，将下面的 `<proxies>` 合并到当前用户的 Maven `settings.xml`：Windows 为 `%USERPROFILE%/.m2/settings.xml`，Linux 为 `~/.m2/settings.xml`。已有 `<mirrors>`、`<servers>` 和 `<profiles>` 应保留。示例代理地址按执行 Maven 的系统填写，Windows 本机 Maven 可以使用 `127.0.0.1`。

```xml
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">
  <proxies>
    <proxy>
      <id>build-proxy</id>
      <active>true</active>
      <protocol>http</protocol>
      <host>127.0.0.1</host>
      <port>10808</port>
      <nonProxyHosts>localhost|127.0.0.1</nonProxyHosts>
    </proxy>
  </proxies>
</settings>
```

切回直连时将 `<active>` 改为 `false`。如果需要代理认证，可在该本地配置中填写 `username` 和 `password`，不要提交凭据到仓库。

## 使用 Docker 桌面

启动后访问 [远程桌面](http://localhost:8080/vnc.html)，输入首次生成的密码，双击桌面上的 Google Chrome 图标即可打开浏览器。

Windows 查看密码：

```powershell
Get-Content .local/vnc-password
```

Linux 查看密码（文件属于容器用户）：

```bash
sudo cat .local/vnc-password
```

服务默认仅绑定本机 `127.0.0.1:8080`。配置、更新 Chrome、日志、停止服务和持久化说明见 [Docker 桌面部署指南](docker/README.md)。

![桌面和 Chrome](assets/chrome-example.png)

## 代码组织

- `handler`：HTTP/WebSocket 入口与 TCP 数据编解码。
- `service`：由 WebSocket handler 显式创建并在所有连接间共享的转发服务。
- `model`：连接会话和双向流量控制。每方向按待写字节及每包 256 字节估算开销计数，达到 512 KiB 后暂缓下一次读取，降至 256 KiB 时恢复。水位不是单帧大小或进程内存硬上限。
- `listener`：写完成后更新水位，底层连接关闭时清理转发会话。
- `config`：注册 GET 与 WebSocket 路由。
- `src/main/resources/pages/extensions`：剪贴板、网络档位和统计扩展。升级 noVNC 时保留 `vnc.html`、`app/ui.js` 和中文翻译的接入点，以及 `core/rfb.js`、`core/websock.js` 的帧请求、尺寸、Fence 和字节统计改动。

项目地址：[tio-websockify](https://github.com/io-nexus/tio-websockify)。
