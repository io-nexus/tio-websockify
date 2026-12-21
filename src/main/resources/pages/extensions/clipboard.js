// Explicit paste needs no clipboard-read permission. Only automatic writes
// from the remote desktop are opt-in.
export function installClipboard({ rfb, container, notify, enabled }) {
    const canvas = container.querySelector('canvas');
    let active = true;
    let pending = null;
    let lastPaste = null;
    let echoTimer;
    const modifiers = new Set();

    function focused() {
        return active && !rfb.viewOnly && document.hasFocus() &&
            document.activeElement === canvas && container.contains(canvas);
    }

    function keyDown(event) {
        if (!event.isTrusted || !focused()) return;
        if (event.key === 'Control' || event.key === 'Shift') {
            modifiers.add(event.code);
        }
        if (event.code !== 'KeyV' || !event.ctrlKey || event.altKey ||
            event.metaKey || event.isComposing) return;

        // Let the browser deliver paste, but not noVNC's original V.
        event.stopPropagation();
        if (event.repeat) {
            event.preventDefault();
            return;
        }
        pending = event;
    }

    function keyUp(event) {
        modifiers.delete(event.code);
        if (pending && event.code === 'KeyV') {
            pending = null;
            if (focused()) notify('未收到浏览器粘贴事件，请使用侧栏剪贴板', 'warn');
        }
    }

    function blur() {
        pending = null;
        // noVNC releases keys on window blur, but focus can also move to
        // another control on this page before the physical keyup.
        for (const code of modifiers) {
            canvas.dispatchEvent(new KeyboardEvent('keyup', { code }));
        }
        modifiers.clear();
    }

    function paste(event) {
        if (!event.isTrusted || !pending || !focused()) return;
        event.preventDefault();
        const key = pending;
        pending = null;
        const text = event.clipboardData?.getData('text/plain');
        if (!text) {
            notify('剪贴板中没有可粘贴的文本', 'warn');
            return;
        }

        // Send Notify before V on the same ordered connection. Extended
        // Clipboard servers may only request the text *after* seeing V.
        lastPaste = text.replace(/\r\n?/g, '\n');
        clearTimeout(echoTimer);
        echoTimer = setTimeout(() => { lastPaste = null; }, 10000);
        rfb.clipboardPasteFrom(lastPaste);

        // Replay through noVNC's Keyboard, not sendKey: on Windows the
        // left Ctrl may still be pending AltGr detection. Physical Ctrl
        // and Shift releases stay paired with their original keydowns.
        const capsLock = key.getModifierState('CapsLock');
        // Some browsers report Ctrl+Shift+V as 'v'. TigerVNC synthesizes
        // a Shift release for that lowercase keysym, breaking terminal paste.
        const init = {
            code: key.code, key: key.shiftKey !== capsLock ? 'V' : 'v',
            ctrlKey: true, shiftKey: key.shiftKey, modifierCapsLock: capsLock,
            modifierNumLock: key.getModifierState('NumLock'),
        };
        // A modifier held before the canvas gained focus was never sent.
        const missing = [];
        for (const name of key.shiftKey ? ['Control', 'Shift'] : ['Control']) {
            if (modifiers.has(name + 'Left') || modifiers.has(name + 'Right')) continue;
            const modifier = { ...init, key: name, code: name + 'Left', location: 1 };
            missing.push(modifier);
            canvas.dispatchEvent(new KeyboardEvent('keydown', modifier));
        }
        canvas.dispatchEvent(new KeyboardEvent('keydown', init));
        canvas.dispatchEvent(new KeyboardEvent('keyup', init));
        for (const modifier of missing.reverse()) {
            canvas.dispatchEvent(new KeyboardEvent('keyup', modifier));
        }
    }

    async function receive(event) {
        const text = event.detail.text;
        const echo = lastPaste === text.replace(/\r\n?/g, '\n');
        lastPaste = null;
        if (echo || !text || !focused() || !enabled()) return;
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            if (focused() && enabled()) {
                notify('无法写入本机剪贴板，请从侧栏复制', 'warn');
            }
        }
    }

    container.addEventListener('keydown', keyDown, true);
    container.addEventListener('keyup', keyUp, true);
    canvas.addEventListener('blur', blur);
    canvas.addEventListener('paste', paste);
    rfb.addEventListener('clipboard', receive);
    return () => {
        active = false;
        clearTimeout(echoTimer);
        lastPaste = pending = null;
        container.removeEventListener('keydown', keyDown, true);
        container.removeEventListener('keyup', keyUp, true);
        canvas.removeEventListener('blur', blur);
        canvas.removeEventListener('paste', paste);
        rfb.removeEventListener('clipboard', receive);
    };
}
