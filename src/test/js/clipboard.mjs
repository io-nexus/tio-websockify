// node --test src/test/js/clipboard.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installClipboard } from '../../main/resources/pages/extensions/clipboard.js';

// Exercise noVNC's actual Windows keyboard (including AltGr detection).
globalThis.window = new EventTarget();
globalThis.document = {
    documentElement: {}, hasFocus: () => true,
    body: { appendChild() {}, removeChild() {} },
    createElement: () => ({ style: {}, appendChild() {}, parentNode: document.body }),
};
globalThis.MutationObserver = class {};
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'Win32', userAgent: 'Chrome' } });
globalThis.KeyboardEvent = class {
    constructor(type, props) { this.type = type; Object.assign(this, props); }
    getModifierState() { return false; }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.stopped = true; }
};
const { default: Keyboard } = await import('../../main/resources/pages/core/input/keyboard.js');

class Target {
    handlers = new Map();
    addEventListener(name, fn) { this.handlers.set(name, fn); }
    removeEventListener(name, fn) { if (this.handlers.get(name) === fn) this.handlers.delete(name); }
    dispatchEvent(event) { return this.handlers.get(event.type)?.(event); }
}

function setup(t) {
    const canvas = document.activeElement = new Target();
    const container = new Target();
    container.querySelector = () => canvas;
    container.contains = element => element === canvas;
    const rfb = new Target();
    const calls = [], keysyms = [];
    rfb.clipboardPasteFrom = text => calls.push(text);
    const keyboard = new Keyboard(canvas);
    keyboard.onkeyevent = (keysym, code, down) => {
        if (code === 'KeyV' && down) keysyms.push(keysym);
        calls.push(`${code}${down ? '+' : '-'}`);
    };
    keyboard.grab();
    navigator.clipboard = { writeText: text => calls.push(`write:${text}`) };
    const cleanup = installClipboard({ rfb, container, enabled: () => rfb.sync, notify: (_, type) => calls.push(type) });
    t.after(() => { cleanup(); keyboard.ungrab(); });
    function key(code, key, down, extras = {}) {
        const event = new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key, isTrusted: true, ...extras });
        container.dispatchEvent(event);
        if (!event.stopped) canvas.dispatchEvent(event);
        return event;
    }
    const paste = text => canvas.dispatchEvent({ type: 'paste', isTrusted: true,
        clipboardData: { getData: () => text }, preventDefault() {} });
    const receive = text => rfb.dispatchEvent({ type: 'clipboard', detail: { text } });
    return { canvas, rfb, calls, keysyms, key, paste, receive, cleanup };
}

for (const shiftKey of [false, true]) {
    test(`Windows Ctrl+${shiftKey ? 'Shift+' : ''}V sends text before a single V`, t => {
        const { calls, keysyms, key, paste, receive, rfb } = setup(t);
        key('ControlLeft', 'Control', true);
        if (shiftKey) key('ShiftRight', 'Shift', true);
        const v = () => key('KeyV', 'v', true, { ctrlKey: true, shiftKey });
        assert.ok(!v().defaultPrevented);
        paste('中文\r\n🙂');
        paste('duplicate');
        key('KeyV', 'v', false);
        if (shiftKey) key('ShiftRight', 'Shift', false);
        key('ControlLeft', 'Control', false);
        rfb.sync = true;
        receive('中文\n🙂');
        assert.deepEqual(keysyms, [shiftKey ? 0x56 : 0x76]);
        assert.deepEqual(calls, shiftKey ?
            ['ControlLeft+', 'ShiftRight+', '中文\n🙂', 'KeyV+', 'KeyV-', 'ShiftRight-', 'ControlLeft-'] :
            ['中文\n🙂', 'ControlLeft+', 'KeyV+', 'KeyV-', 'ControlLeft-']);
    });
}

test('modifiers held before focusing the canvas are balanced', t => {
    const { calls, key, paste } = setup(t);
    key('KeyV', 'V', true, { ctrlKey: true, shiftKey: true });
    paste('input');
    key('KeyV', 'V', false);
    assert.deepEqual(calls, ['input', 'ControlLeft+', 'ShiftLeft+', 'KeyV+', 'KeyV-', 'ShiftLeft-', 'ControlLeft-']);
});

test('focus changes cancel pending paste and release pending Ctrl', t => {
    const { canvas, calls, key, paste } = setup(t);
    key('ControlLeft', 'Control', true);
    key('KeyV', 'v', true, { ctrlKey: true });
    canvas.dispatchEvent({ type: 'blur' });
    paste('late');
    assert.deepEqual(calls, ['ControlLeft+', 'ControlLeft-']);
});

test('remote writes require opt-in, focus and a writable session', async t => {
    const { canvas, calls, rfb, receive, cleanup } = setup(t);
    await receive('disabled');
    rfb.sync = true;
    document.activeElement = {};
    await receive('sidebar');
    document.activeElement = canvas;
    rfb.viewOnly = true;
    await receive('read-only');
    rfb.viewOnly = false;
    await receive('ok');
    navigator.clipboard = undefined;
    await receive('blocked');
    cleanup();
    await receive('disconnected');
    assert.deepEqual(calls, ['write:ok', 'warn']);
});
