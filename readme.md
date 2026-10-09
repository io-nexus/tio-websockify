# tio-websockify

`tio-websockify` 是基于 tio-boot 的 WebSocket 与 TCP 双向二进制转发服务，内置 noVNC 页面。浏览器通过 `/websockify` 连接已有 VNC 服务，即可操作远程桌面，无需安装 VNC 客户端。

项目同时提供 Docker 桌面环境，将 TigerVNC、XFCE、Google Chrome、Java 和转发服务放入一个容器，适合本地开发与远程调试。

```text
浏览器 noVNC → WebSocket /websockify → tio-websockify → TCP → VNC Server
```

## 功能

- 双向传递原始二进制数据，支持 VNC 的画面、键盘和鼠标操作。
- 每个 WebSocket 使用独立 TCP 连接，共享 TCP 客户端配置。
- 正常关闭、客户端断网、后端断开及连接失败时联动清理连接。
- 后端地址支持主机名、IPv4 和 `[IPv6]:端口`，由服务端配置固定目标。
- 内置 noVNC 静态资源，以及返回 `RespBodyVo` 的 `GET /websocketify/index` 状态接口。
- Docker 桌面支持持久化、随机密码、健康检查和独立的构建/Chrome 代理。

## 仅构建和运行转发服务

准备 JDK、Maven 和用于读取 `build.txt` 的 `build` 命令。当前 Java 源码兼容 Java 8；容器使用 Java 21。Windows 构建前将 `build.txt` 的 `JAVA_HOME` 改成实际 JDK 安装目录。Linux 使用当前 `JAVA_HOME` / `PATH`。Maven 需能访问项目依赖所在仓库。

在项目根目录执行：

```bash
build
java -jar target/tio-websockify-1.0.0.jar --server.port=8080 --vnc-server=127.0.0.1:5901
```

`build.txt` 的 Windows 和 Linux 构建均执行生产打包并跳过 GPG 签名和测试，产物位于 `target`。单独运行测试：

```bash
mvn test -Dgpg.skip=true
python src/test/python/relay_integration.py
```

第二个命令需要 Python 3 和已打包的 JAR，会启动临时 TCP 服务和 Java 进程，验证二进制转发及连接关闭行为。可以通过 `RELAY_JAVA` 环境变量指定测试使用的 Java 可执行文件。

打开 [noVNC 页面](http://localhost:8080/vnc.html)，WebSocket 路径使用 `websockify`，输入后端 VNC 密码即可连接。VNC 服务需要预先运行，端口通常为 `5900 + display`。例如 display `:1` 使用 `5901`。

| 配置 | 用途 |
| --- | --- |
| `server.port` | HTTP 和 WebSocket 共用的监听端口；上述示例显式设为 `8080` |
| `vnc-server` | 必填，目标地址，如 `127.0.0.1:5901` 或 `[::1]:5901` |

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
- `model`：连接会话数据及生命周期。
- `listener`：底层连接关闭时清理转发会话。
- `config`：注册 GET 与 WebSocket 路由。

项目地址：[tio-websockify](https://github.com/litongjava/tio-websockify)。
