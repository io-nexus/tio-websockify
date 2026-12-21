# WSL 单容器远程桌面

一个镜像包含 tio-websockify、项目自带的 noVNC、TigerVNC、XFCE、Java 运行环境和 Google Chrome Stable。浏览器连接 noVNC 后，双击桌面的 **Google Chrome** 即可启动容器中的浏览器。Chrome 从 Google 官方签名软件源安装，首次构建获取当时的最新稳定版。

## 在 Windows 上启动

要求本机已有启用 systemd 的 Ubuntu WSL、`build`、Java 和 Maven。默认不使用代理。Windows WSL 与 Linux 的有代理、无代理构建步骤见 [项目 README](../readme.md#docker-桌面四种构建方式)。项目根目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File docker/Start-Desktop.ps1
```

启动成功后脚本进入 WSL 终端，使用桌面期间保持这个终端打开，避免 WSL 空闲退出。在另一个 PowerShell 窗口的项目根目录读取密码：

```powershell
Get-Content .local/vnc-password
```

脚本按 `build.txt` 执行 `build`，跳过 GPG；在 WSL 中安装缺失的 Docker 和 Compose，配置 Docker 下载代理，构建镜像并等待容器健康。首次启动生成随机的 8 字符 VNC 密码，密码文件已被 Git 和镜像构建上下文排除。

镜像内 Debian 软件包默认从中科大镜像源下载，Chrome 使用 Google 官方签名源。更换 Debian 源时可向 `docker build` 传入 `--build-arg DEBIAN_MIRROR=deb.debian.org`。Docker daemon 的代理配置发生变化时，脚本会重启 WSL 中的 Docker 服务。

打开 <http://localhost:8080/vnc.html>，点击连接，输入密码。也可用 <http://localhost:8080/vnc.html?autoconnect=true&resize=scale> 自动发起连接。已有容器升级时需要重新打包 JAR、构建镜像并重建容器；只执行 `docker compose restart` 不会加载新版页面。Windows 可重新运行上述脚本，Linux 按[项目构建步骤](../readme.md#docker-桌面四种构建方式)执行。

## 剪贴板和弱网

- 在 Windows 复制文本后，点击 noVNC 中的 Linux 应用，按 `Ctrl+V`，XFCE 终端用 `Ctrl+Shift+V`。反向复制需在侧栏“剪贴板”中勾选“桌面聚焦时将远端文本自动复制到本机”，再点回桌面。该选项会覆盖本机剪贴板，断开后关闭；浏览器拒绝写入时可从侧栏手动复制。
- 带宽不稳定时，打开[自适应模式和统计](http://localhost:8080/vnc.html?autoconnect=1&network=auto&stats=1&resize=scale)。要固定低流量档位，将 `network` 改成 `weak` 或 `very-weak`。`resize=scale` 只改变本地显示大小，不节省传输流量。
- `VNC_GEOMETRY` 指定 TigerVNC 启动时的分辨率；预设可能在连接后改变整个共享桌面。多人共用且不希望自动调整时，选择 `network=manual` 并使用本地缩放。详见[浏览器远程桌面](../readme.md#浏览器远程桌面)。

## 代理

构建代理和 Chrome 代理默认均为空。需要代理时，向 PowerShell 启动器传入 `-BuildProxy` 和 `-ChromeProxy`，或在 Linux/WSL 中显式设置下面的环境变量。WSL NAT 模式下可使用 Windows 的 WSL 网关地址；WSL 重启后网关可能变化，需要重新计算并传入。Maven 代理需另外配置到用户的 `settings.xml`。

如采用镜像网络或其他代理地址，可在 WSL 中指定：

```bash
sudo BUILD_PROXY=http://<代理可达地址>:10808 \
  CHROME_PROXY_SERVER=http://<Windows可达地址>:10808 \
  bash docker/wsl-desktop.sh up
```

注意：Chrome 运行在容器自己的网络命名空间内。上面的 Chrome 地址必须换成**容器可以访问**的代理地址；一般使用 Windows 的 WSL 网关地址，不能照搬容器内的 `127.0.0.1`。`BUILD_PROXY` 用于构建和 Docker daemon，`CHROME_PROXY_SERVER` 用于桌面浏览器，可以分别指定。

## 日常管理

在项目根目录运行：

```powershell
wsl -d Ubuntu -u root -- docker compose ps
wsl -d Ubuntu -u root -- docker compose logs --tail=100
wsl -d Ubuntu -u root -- docker compose restart
wsl -d Ubuntu -u root -- docker compose down
```

`desktop-home` 数据卷保存桌面文件和 Chrome 用户数据。`down` 保留数据卷；不要在需要保留数据时使用 `down -v`。重新创建容器时，应再次使用启动脚本，确保 Chrome 代理环境变量正确传入。

更改密码时修改 `.local/vnc-password`，保留 6～8 个 ASCII 字符，再执行 `docker compose restart`。VNC 传统认证只使用前 8 个字符，因此启动脚本拒绝超长密码。

## 更新 Chrome

普通构建可能复用 Docker 软件安装层。需要重新获取 Google 当前最新稳定版时，在 WSL 项目目录执行：

```bash
export BUILD_PROXY="http://$(ip -4 route show default | awk 'NR == 1 {print $3}'):10808"
export CHROME_PROXY_SERVER="$BUILD_PROXY"
sudo docker build --pull --no-cache \
  --build-arg HTTP_PROXY="$BUILD_PROXY" \
  --build-arg HTTPS_PROXY="$BUILD_PROXY" \
  -t tio-websockify-desktop:latest .
sudo --preserve-env=CHROME_PROXY_SERVER docker compose up -d --wait
sudo docker exec tio-websockify-desktop google-chrome --version
```

## 运行配置

镜像内包含 `fonts-noto-cjk`、`fonts-liberation`、`fonts-noto-core`、`fonts-noto-extra` 和 `fonts-noto-color-emoji`，覆盖中文、常见西文字体、阿拉伯文、印度文字等多语种字符，并提供彩色 Emoji。构建时执行 `fc-cache -f` 更新字体缓存；字体随镜像安装，重新创建容器后仍然可用。

| 配置 | 默认值 | 用途 |
| --- | --- | --- |
| `DESKTOP_PORT` | `8080` | Windows/WSL 本机访问端口 |
| `VNC_GEOMETRY` | `1600x900` | TigerVNC 启动分辨率 |
| `BUILD_PROXY` | 空（直连） | 镜像拉取和软件安装代理 |
| `CHROME_PROXY_SERVER` | 空（直连） | Chrome 网页访问代理 |
| `VNC_PASSWORD_FILE` | `/run/secrets/vnc_password` | 容器内密码文件 |

容器以普通用户 `desktop` 运行，仅向本机发布 HTTP 端口，VNC 端口只监听容器回环地址。Supervisor 管理 Java、VNC 和桌面进程；健康检查验证 noVNC 页面及 VNC 端口。

Chrome 启动器使用 `--no-sandbox` 兼容默认 Docker 环境，并以普通用户运行；因此浏览器不具备 Chrome 自身沙箱隔离。此配置适用于本机开发桌面，不应将桌面服务直接暴露到公网。对外部署应通过 HTTPS 和额外的访问认证入口。

Google 的安装说明：[在 Linux 安装 Chrome](https://support.google.com/chrome/answer/95346)。

## 历史实机验收

2026-10-09 在本机 Ubuntu WSL 中构建并启动单容器，通过 Windows 可见 Chrome 窗口使用 deepseek-browser-use 验证：

| 验证项 | 结果 | 证据 |
| --- | --- | --- |
| Java 打包 | PASS | `build` 输出 `BUILD SUCCESS`，已跳过 GPG |
| Docker 服务 | PASS | 容器状态 `healthy`，HTTP 页面与 VNC 端口可用 |
| VNC 认证及桌面 | PASS | 输入密码后页面状态为 `noVNC_connected`，显示完整桌面 |
| 桌面双击 Chrome | PASS | 真实鼠标双击图标后出现 Chrome 窗口，容器内进程由 `desktop` 用户运行 |
| Chrome 版本 | PASS | 官方 Stable 源安装，命令回读 `Google Chrome 155.0.8059.39` |
| Chrome 代理及网页访问 | PASS | 进程参数包含指定代理，地址栏输入 HTTPS 地址后显示 Example Domain 页面 |
| 多语言及 Emoji 字体 | PASS | 浏览器实测中文、英文、阿拉伯文、印地文、孟加拉文、泰文和彩色 Emoji 正常显示 |

以下图片通过浏览器读取 noVNC 的 canvas 帧缓冲保存，覆盖完整的 1600×900 远程桌面。它们不包含 Windows 外层浏览器边框，不是外层网页的整页截图。浏览器整页截图接口在连接后超时，故使用实际显示的远程桌面帧作为图片证据。

![远程桌面及 Chrome 图标](../assets/desktop.png)

![双击启动 Google Chrome](../assets/chrome-launch.png)

![Chrome 通过代理访问网页](../assets/chrome-example.png)

![Chrome 多语言与彩色 Emoji 显示效果](../assets/chrome-fonts.png)
