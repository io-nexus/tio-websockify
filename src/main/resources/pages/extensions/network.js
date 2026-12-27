// Profiles request a real desktop size, not just a smaller browser canvas.
export const profiles = {
    hd:          { w: 1920, h: 1080, quality: 8, fps: 60 },
    standard:    { w: 1600, h: 900,  quality: 6, fps: 30 },
    weak:        { w: 1280, h: 720,  quality: 3, fps: 15 },
    'very-weak': { w: 1024, h: 768,  quality: 1, fps: 10 },
};

const levels = ['very-weak', 'weak', 'standard'];

export class AdaptiveMode {
    constructor() {
        this.level = levels.length - 1;
        this.score = 0;
        this.probes = [];
        this.baseRtt = null;
        this.lastSample = null;
    }

    get profile() { return levels[this.level]; }

    sample({ rtt, waiting = 0, bytesPerSecond, fps }, now = performance.now()) {
        if (this.lastSample !== null && now - this.lastSample > 3000) this.score = 0;
        this.lastSample = now;

        // A long path need not be congested. Only completed Fence probes can
        // establish the rolling minimum; a pending probe is just a lower bound.
        this.probes = this.probes.filter(p => now - p.time < 60000);
        if (!waiting && rtt !== null) this.probes.push({ time: now, rtt });
        this.baseRtt = this.probes.length ? Math.min(...this.probes.map(p => p.rtt)) : null;
        const delay = waiting || rtt;
        const extra = delay === null || this.baseRtt === null ? null : delay - this.baseRtt;

        // An idle desktop isn't a slow link. A stream with bytes but few
        // complete updates is useful evidence even without Fence support.
        const stalled = bytesPerSecond >= 8192 && fps < 2;
        const busy = fps >= 2 || bytesPerSecond >= 8192;
        const slow = stalled || (extra !== null && extra >= (this.level === 2 ? 120 : 250));
        const fast = !waiting && (extra === null ? fps >= 8 : fps >= 5 && extra < (this.level === 0 ? 120 : 60));
        if (busy && slow && this.level > 0) {
            this.score = Math.min(0, this.score) - 1;
        } else if (busy && fast && this.level < levels.length - 1) {
            this.score = Math.max(0, this.score) + 1;
        } else {
            this.score = 0;
        }
        // Downgrade after three pressured samples; recover more slowly so
        // that a single page load doesn't cause repeated desktop resizes.
        if (this.score <= -3 || this.score >= 8) {
            this.level += Math.sign(this.score);
            this.score = 0;
        }
        return this.profile;
    }
}

export function applyProfile(rfb, name, manual, initialSize) {
    const profile = profiles[name];
    rfb.qualityLevel = profile ? profile.quality : manual.quality;
    rfb.compressionLevel = profile ? 2 : manual.compression;
    rfb.frameRate = profile ? profile.fps : 0;
    // Auto must not enlarge a desktop that was smaller to begin with.
    let size = profile || null;
    if (profile && initialSize) {
        size = { w: Math.min(initialSize.width, profile.w), h: Math.min(initialSize.height, profile.h) };
    }
    rfb.targetSize = size;
}
