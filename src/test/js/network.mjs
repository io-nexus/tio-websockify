import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveMode, applyProfile } from '../../main/resources/pages/extensions/network.js';
import { formatStats, monitorConnection } from '../../main/resources/pages/extensions/performance.js';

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

test('adaptive ignores idle links and spikes and recovers in steps', () => {
    const mode = new AdaptiveMode();
    const feed = (count, rtt, fps, bytesPerSecond) => {
        for (let i = 0; i < count; i++) mode.sample({ rtt, fps, bytesPerSecond });
        return mode.profile;
    };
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
    tick();
    assert.equal(samples[2].waiting, 1000);
    document.hidden = true;
    tick();
    stop();
    document.hidden = false;
    tick();
    assert.equal(samples.length, 3);
});
