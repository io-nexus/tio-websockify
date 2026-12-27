import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveMode, applyProfile } from '../../main/resources/pages/extensions/network.js';
import { formatStats, monitorConnection } from '../../main/resources/pages/extensions/performance.js';

// Load noVNC's browser feature checks, then exercise the real RFB message loop.
globalThis.window = new EventTarget();
globalThis.document = {
    documentElement: {}, body: { appendChild() {}, removeChild() {} },
    createElement: () => ({ style: {}, appendChild() {}, parentNode: document.body }),
};
globalThis.MutationObserver = class {};
const { default: RFB } = await import('../../main/resources/pages/core/rfb.js');

function updateSession(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(performance, 'now', () => 1000);
    const sent = [];
    const rfb = Object.assign(Object.create(RFB.prototype), {
        _sock: {}, _FBU: { rects: 0 }, _rfbConnectionState: 'connected',
        _fbWidth: 1280, _fbHeight: 720, _framesReceived: 0,
        _frameTimer: null, _lastFrameRequest: 0,
        _framebufferUpdate: () => true, _sendEncodings() {},
    });
    t.mock.method(RFB.messages, 'enableContinuousUpdates', (_, enable, x, y, w, h) => sent.push([enable, w, h]));
    t.mock.method(RFB.messages, 'fbUpdateRequest', (_, incremental) => sent.push(incremental));
    function receive(type) {
        rfb._sock.rQshift8 = () => type;
        assert.equal(rfb._normalMsg(), true);
    }
    return { rfb, sent, receive };
}

test('weak presets use server push without a round trip per update, even across profile changes', t => {
    const { rfb, sent, receive } = updateSession(t);
    const manual = { quality: 6, compression: 2 };
    applyProfile(rfb, 'weak', manual);
    receive(150); // First EndOfContinuousUpdates advertises support.
    for (const mode of ['very-weak', 'manual', 'standard', 'weak']) {
        applyProfile(rfb, mode, manual);
        receive(0); // FramebufferUpdate
    }
    t.mock.timers.tick(1000);
    assert.equal(rfb.connectionStats.frames, 4);
    assert.deepEqual(sent, [[true, 1280, 720]]);
    receive(150); // Server stopped pushing: resume incremental requests.
    assert.deepEqual(sent, [[true, 1280, 720], true]);
});

test('legacy servers get paced requests; a late push announcement cancels the pending pull', t => {
    const { rfb, sent, receive } = updateSession(t);
    applyProfile(rfb, 'very-weak', {});
    receive(0);
    receive(0);
    t.mock.timers.tick(99);
    assert.deepEqual(sent, [true]);
    t.mock.timers.tick(1);
    assert.deepEqual(sent, [true, true]);
    receive(0);
    receive(150);
    t.mock.timers.tick(100);
    assert.deepEqual(sent, [true, true, [true, 1280, 720]]);
});

test('profiles and manual settings can be changed on a live session', () => {
    const rfb = {};
    const manual = { quality: 7, compression: 5 };
    for (const [name, width, height, quality, fps] of [
        ['hd', 1920, 1080, 8, 60], ['standard', 1600, 900, 6, 30],
        ['weak', 1280, 720, 3, 15], ['very-weak', 1024, 768, 1, 10],
    ]) {
        applyProfile(rfb, name, manual);
        assert.deepEqual([rfb.targetSize.w, rfb.targetSize.h, rfb.qualityLevel,
                          rfb.frameRate, rfb.compressionLevel], [width, height, quality, fps, 2]);
    }
    applyProfile(rfb, 'standard', manual, { width: 900, height: 600 });
    assert.deepEqual(rfb.targetSize, { w: 900, h: 600 });
    applyProfile(rfb, 'manual', manual);
    assert.deepEqual(rfb, { targetSize: null, frameRate: 0, qualityLevel: 7, compressionLevel: 5 });
});

test('adaptive keeps a smooth 460 ms desktop at standard regardless of traffic volume', () => {
    for (const bytesPerSecond of [11.6 * 1024, 1024 * 1024]) {
        const mode = new AdaptiveMode();
        for (const rtt of [460, 460, 460, 460, 460, 460, 452, 480, 475, 460]) {
            assert.equal(mode.sample({ rtt, fps: 24, bytesPerSecond }), 'standard');
        }
    }
});

test('adaptive responds to extra delay and recovers on a high-latency path', () => {
    const mode = new AdaptiveMode();
    const feed = (count, rtt) => {
        for (let i = 0; i < count; i++) mode.sample({ rtt, fps: 24, bytesPerSecond: 12000 });
        return mode.profile;
    };
    assert.equal(feed(3, 460), 'standard');
    assert.equal(feed(2, 750), 'standard');
    assert.equal(feed(1, 750), 'weak');
    assert.equal(feed(3, 750), 'very-weak');
    assert.equal(feed(7, 475), 'very-weak');
    assert.equal(feed(1, 475), 'weak');
    assert.equal(feed(8, 475), 'standard');
});

test('only completed probes in the last minute set the RTT baseline', () => {
    const mode = new AdaptiveMode();
    const sample = (now, rtt, waiting = 0) => mode.sample({ rtt, waiting, fps: 24, bytesPerSecond: 12000 }, now);
    sample(0, null, 1000);
    assert.equal(mode.baseRtt, null);
    sample(1000, 210);
    sample(59000, 460);
    sample(60000, null, 1000);
    assert.equal(mode.baseRtt, 210);
    assert.equal(sample(61000, 460), 'standard');
    assert.equal(mode.baseRtt, 460);
    assert.equal(sample(62000, 460), 'standard');
    assert.equal(sample(63000, 460), 'standard');
    sample(124000, null);
    assert.equal(mode.baseRtt, null);
});

test('pending probes can signal rising delay but cannot set a baseline or trigger recovery', () => {
    const mode = new AdaptiveMode();
    const feed = (now, rtt, waiting = 0) => mode.sample({ rtt, waiting, fps: 24, bytesPerSecond: 12000 }, now);
    feed(0, 460);
    feed(1000, null, 1000);
    feed(2000, null, 2000);
    // A backgrounded tab must not carry its streak across the gap.
    assert.equal(feed(10000, null, 1000), 'standard');
    feed(11000, null, 2000);
    assert.equal(feed(12000, null, 3000), 'weak');
    assert.equal(mode.baseRtt, 460);
    for (let i = 1; i <= 8; i++) feed(12000 + i * 1000, null, 100);
    assert.equal(mode.profile, 'weak');
});

test('adaptive ignores idle links and spikes and recovers in steps', () => {
    const mode = new AdaptiveMode();
    const feed = (count, rtt, fps, bytesPerSecond) => {
        for (let i = 0; i < count; i++) mode.sample({ rtt, fps, bytesPerSecond });
        return mode.profile;
    };
    assert.equal(feed(1, 80, 4, 10000), 'standard');
    assert.equal(feed(2, 420, 4, 10000), 'standard');
    assert.equal(feed(10, 420, 0, 32), 'standard');
    assert.equal(feed(3, 220, 4, 10000), 'weak');
    assert.equal(feed(4, 220, 4, 10000), 'weak');
    assert.equal(feed(3, null, 0, 50000), 'very-weak');
    assert.equal(feed(7, 80, 9, 100000), 'very-weak');
    assert.equal(feed(1, 80, 9, 100000), 'weak');
    assert.equal(feed(8, null, 9, 100000), 'standard');
});

test('statistics count completed updates, ignore stale Fence replies and stop on cleanup', t => {
    let now = 0;
    const samples = [];
    const rfb = new EventTarget();
    rfb.connectionStats = { bytes: 100, frames: 2 };
    rfb.probeLatency = id => { rfb.id = id; return true; };
    t.mock.method(performance, 'now', () => now);
    t.mock.timers.enable({ apis: ['setInterval'] });
    globalThis.document = { hidden: false };
    const stop = monitorConnection(rfb, s => samples.push(s));
    const tick = () => { now += 1000; t.mock.timers.tick(1000); };
    tick();
    now += 60;
    for (const id of ['stale', String(rfb.id)]) {
        rfb.dispatchEvent(new CustomEvent('latencyprobe', { detail: id }));
    }
    rfb.connectionStats = { width: 1280, height: 720, bytes: 1048676, frames: 14 };
    now -= 60;
    tick();
    assert.equal(formatStats(samples[1]), '1280×720  ·  ↓ 1.00 MiB/s  ·  12 FPS  ·  RTT 60 ms');
    assert.match(formatStats(samples[1], 50), /RTT 60 ms .*Base 50 ms .*Δ \+10 ms/);
    tick();
    assert.equal(samples[2].waiting, 1000);
    assert.match(formatStats(samples[2], 50), /RTT ≥1000 ms .*Base 50 ms$/);
    document.hidden = true;
    tick();
    stop();
    document.hidden = false;
    tick();
    assert.equal(samples.length, 3);
});
