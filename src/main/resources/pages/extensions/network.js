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
    }

    get profile() { return levels[this.level]; }

    sample({ rtt, bytesPerSecond, fps }) {
        // An idle desktop isn't a slow link. A stream with bytes but few
        // complete updates is useful evidence even without Fence support.
        const stalled = bytesPerSecond >= 8192 && fps < 2;
        const busy = fps >= 2 || bytesPerSecond >= 8192;
        const slow = stalled || (rtt !== null && rtt >= (this.level === 2 ? 180 : 380));
        const fast = fps >= 5 && (rtt !== null ? rtt < (this.level === 0 ? 230 : 100) : fps >= 8);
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
