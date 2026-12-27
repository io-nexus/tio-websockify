// Sample the existing connection. A Fence round trip includes both the
// WebSocket relay and VNC server; it is not a ping to the HTTP server.
export function monitorConnection(rfb, report) {
    let last = rfb.connectionStats;
    let previous = performance.now();
    let pending = null;
    let rtt = null;

    function reply(event) {
        if (event.detail !== String(pending) || pending === null) return;
        rtt = Math.round(performance.now() - pending);
        pending = null;
    }

    function sample() {
        const now = performance.now();
        const current = rfb.connectionStats;
        const seconds = (now - previous) / 1000;
        if (document.hidden || seconds > 3) {
            pending = rtt = null;
        } else {
            const waiting = pending === null ? 0 : Math.round(now - pending);
            report({ ...current,
                     bytesPerSecond: (current.bytes - last.bytes) / seconds,
                     fps: (current.frames - last.frames) / seconds,
                     rtt: waiting ? null : rtt, waiting });
            if (pending === null || waiting >= 5000) {
                rtt = null;
                pending = rfb.probeLatency(now) ? now : null;
            }
        }
        last = current;
        previous = now;
    }

    rfb.addEventListener('latencyprobe', reply);
    const timer = setInterval(sample, 1000);
    return () => {
        clearInterval(timer);
        rfb.removeEventListener('latencyprobe', reply);
    };
}

export function formatStats({ width, height, bytesPerSecond, fps, rtt, waiting }, baseRtt = null) {
    const latency = waiting ? `≥${waiting} ms` : rtt === null ? '—' : `${rtt} ms`;
    const rate = bytesPerSecond < 1048576 ? `${(bytesPerSecond / 1024).toFixed(1)} KiB/s` :
        `${(bytesPerSecond / 1048576).toFixed(2)} MiB/s`;
    let text = `${width}×${height}  ·  ↓ ${rate}  ·  ${Math.round(fps)} FPS  ·  RTT ${latency}`;
    if (baseRtt !== null) {
        text += `  ·  Base ${baseRtt} ms`;
        if (rtt !== null) text += `  ·  Δ +${rtt - baseRtt} ms`;
    }
    return text;
}
