import { getConfigVar } from '../app/webutil.js';
import { installClipboard } from './clipboard.js';
import { AdaptiveMode, applyProfile } from './network.js';
import { formatStats, monitorConnection } from './performance.js';

export function initNetworkSettings(ui) {
    const select = document.getElementById('noVNC_setting_network');
    ui.initSetting('network', 'manual');
    ui.initSetting('stats', false);
    // A manual URL must still work after a previous session used a preset.
    if (getConfigVar('network') === null &&
        (getConfigVar('quality') !== null || getConfigVar('compression') !== null)) {
        select.value = 'manual';
    }
    if (['quality', 'compression', 'resize'].some(name => name in ui.customSettings.mandatory)) {
        select.value = 'manual';
        select.disabled = true;
    }
    function updateControls() {
        const manual = select.value === 'manual';
        for (const key of ['quality', 'compression']) {
            document.getElementById('noVNC_setting_' + key).closest('li').hidden = !manual;
        }
        document.getElementById('noVNC_network_hint').hidden = manual;
        document.querySelector('#noVNC_setting_resize option[value="remote"]').disabled = !manual;
    }
    ui.addSettingChangeHandler('network');
    ui.addSettingChangeHandler('network', updateControls);
    ui.addSettingChangeHandler('stats');
    updateControls();
}

export function installSession(ui) {
    const rfb = ui.rfb;
    const select = document.getElementById('noVNC_setting_network');
    const stats = document.getElementById('noVNC_setting_stats');
    const overlay = document.getElementById('noVNC_network_stats');
    const copy = document.getElementById('noVNC_clipboard_copy');
    let adaptive, profile, initialSize, stopMonitor, removeClipboard;

    function apply(name) {
        profile = name;
        applyProfile(rfb, name, {
            quality: parseInt(ui.getSetting('quality')),
            compression: parseInt(ui.getSetting('compression')),
        }, adaptive ? initialSize : null);
    }

    function report(sample) {
        if (adaptive) {
            const next = adaptive.sample(sample);
            if (next !== profile) apply(next);
        }
        if (stats.checked) {
            const label = select.querySelector(`option[value="${profile}"]`).textContent.split(' · ')[0];
            const mode = adaptive ? `${select.selectedOptions[0].textContent} · ${label}` : label;
            overlay.textContent = `${mode}  ·  ${formatStats(sample, adaptive?.baseRtt)}`;
        }
    }

    function monitor() {
        overlay.hidden = !stats.checked;
        if (!ui.connected) return;
        if ((stats.checked || adaptive) && !stopMonitor) {
            stopMonitor = monitorConnection(rfb, report);
        } else if (!stats.checked && !adaptive && stopMonitor) {
            stopMonitor();
            stopMonitor = null;
        }
    }

    function changeMode() {
        adaptive = select.value === 'auto' ? new AdaptiveMode() : null;
        apply(adaptive ? adaptive.profile : select.value);
        monitor();
    }

    select.addEventListener('change', changeMode);
    stats.addEventListener('change', monitor);
    changeMode();
    rfb.addEventListener('connect', () => {
        initialSize = rfb.connectionStats;
        if (adaptive) apply(adaptive.profile);
        monitor();
        removeClipboard = installClipboard({
            rfb, container: document.getElementById('noVNC_container'),
            enabled: () => copy.checked, notify: ui.showStatus,
        });
    });
    rfb.addEventListener('disconnect', () => {
        stopMonitor?.();
        removeClipboard?.();
        select.removeEventListener('change', changeMode);
        stats.removeEventListener('change', monitor);
        overlay.hidden = true;
        overlay.textContent = '';
        copy.checked = false;
        document.getElementById('noVNC_clipboard_text').value = '';
    });
}
