FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive
ARG DEBIAN_MIRROR=mirrors.ustc.edu.cn
RUN sed -i "s/deb.debian.org/${DEBIAN_MIRROR}/g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates curl gnupg openjdk-21-jre-headless \
       xfce4 xfce4-terminal dbus-x11 x11-utils \
       tigervnc-standalone-server tigervnc-tools supervisor \
       fonts-noto-cjk fonts-liberation \
    && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub \
       | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
    && echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main' \
       > /etc/apt/sources.list.d/google-chrome.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends google-chrome-stable \
    && google-chrome --version \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 --shell /bin/bash desktop

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       fonts-noto-core fonts-noto-extra fonts-noto-color-emoji \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

COPY target/tio-websockify-1.0.0.jar /opt/tio-websockify/app.jar
COPY docker/supervisord.conf /etc/supervisor/supervisord.conf
COPY docker/entrypoint.sh docker/start-desktop.sh docker/start-chrome.sh /usr/local/bin/
COPY docker/google-chrome.desktop /opt/desktop/google-chrome.desktop
COPY docker/google-chrome.desktop /usr/share/applications/google-chrome.desktop
RUN chmod +x /usr/local/bin/*.sh \
    && mkdir -p /opt/tio-websockify/logs \
    && chown -R desktop:desktop /opt/tio-websockify

USER desktop
WORKDIR /opt/tio-websockify
ENV HOME=/home/desktop DISPLAY=:1 LANG=C.UTF-8 \
    XDG_RUNTIME_DIR=/tmp/runtime-desktop VNC_GEOMETRY=1600x900
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/vnc.html >/dev/null && bash -c 'exec 3<>/dev/tcp/127.0.0.1/5901'
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
