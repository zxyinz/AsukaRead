import { plugin_card_styles, plugin_workspace_styles } from '../card-styles';
import type { ScriptUiData } from './type';

export enum ScriptUiMessageType {
    READY = 'ready',
    ERROR = 'error',
    PLAY = 'play',
    PAUSE = 'pause',
    DISPOSE = 'dispose',
    TOOLBAR = 'toolbar',
    SELECT = 'select',
    POSITION_PANEL = 'position-panel',
}

export interface ScriptUiToolbarOption {
    id: number;
    group: string;
    label: string;
    pressed?: boolean;
    disabled: boolean;
    has_panel: boolean;
}

export interface ScriptUiMessage {
    channel: string;
    type: ScriptUiMessageType;
    message?: string;
    options?: ScriptUiToolbarOption[];
}

export interface ScriptUiThreeModules {
    core: string;
    module: string;
}

function ScriptValue(value: unknown): string {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}

/** 只把应用自身的数据放入独立源页面，所有执行都发生在 iframe 内。 */
export function BuildScriptUiDocument(data: ScriptUiData, channel: string, three_modules?: ScriptUiThreeModules): string {
    const nonce = crypto.randomUUID().replaceAll('-', '');
    const policy = `default-src 'none'; script-src 'nonce-${nonce}' data:; script-src-attr 'none'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; media-src 'none'; font-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
    const bootstrap = `
const channel = ${ScriptValue(channel)};
const Report = (type, message) => parent.postMessage({ channel, type, message }, '*');
addEventListener('error', event => Report('error', event.message || 'Script error'));
addEventListener('unhandledrejection', event => Report('error', String(event.reason?.message ?? event.reason)));
`;
    const runtime = `
${three_modules ? "import * as THREE from 'three';" : 'const THREE = undefined;'}
const channel = ${ScriptValue(channel)};
const Report = (type, message) => parent.postMessage({ channel, type, message }, '*');
const root = document.getElementById('app');
root.innerHTML = ${ScriptValue(data.html ?? '')};
const style = document.createElement('style');
style.textContent = ${ScriptValue(plugin_card_styles + plugin_workspace_styles + (data.css ?? ''))};
document.head.append(style);
let controller;
let frame;
let previous = 0;
let elapsed = 0;
let running = true;
let disposed = false;
let paused_animations = [];
// 宿主只显示按钮文字和状态，事件处理仍在沙箱内执行。
const toolbar_observer = new MutationObserver(SyncToolbar);
let toolbar_buttons = [];
let toolbar_snapshot = '';
let active_panel;
function SyncToolbar() {
    const options = [];
    toolbar_buttons = Array.from(root.querySelectorAll('.plugin-toolbar button'));
    for (const [id, button] of toolbar_buttons.entries()) {
        const group = button.closest('.plugin-toolbar');
        if (group.hidden || button.hidden) { continue; }
        const pressed = button.getAttribute('aria-pressed');
        options.push({
            id, group: group.getAttribute('aria-label') || '',
            label: button.textContent, disabled: button.disabled, has_panel: !!button.dataset.panel,
            pressed: pressed === null ? undefined : pressed === 'true',
        });
    }
    const snapshot = JSON.stringify(options);
    if (snapshot === toolbar_snapshot) { return; }
    toolbar_snapshot = snapshot;
    parent.postMessage({ channel, type: 'toolbar', options }, '*');
}
function PositionPanel({ id, left, top }) {
    const panel_id = toolbar_buttons[id]?.dataset.panel;
    const panel = panel_id && document.getElementById(panel_id);
    if (active_panel !== panel) {
        active_panel?.classList.remove('active');
        active_panel = panel;
    }
    if (!panel) { return; }
    panel.style.setProperty('--anchor-x', left + 'px');
    panel.style.top = top + 'px';
    panel.classList.add('active');
}
function Fail(error) {
    running = false;
    cancelAnimationFrame(frame);
    Report('error', String(error?.message ?? error));
}
function Frame(now) {
    if (!running || disposed) { return; }
    const delta = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
    previous = now;
    elapsed += delta;
    try {
        controller?.update?.(delta, elapsed);
    } catch (error) { Fail(error); return; }
    frame = requestAnimationFrame(Frame);
}
function Dispose() {
    disposed = true;
    running = false;
    cancelAnimationFrame(frame);
    toolbar_observer.disconnect();
    for (const animation of document.getAnimations()) { animation.cancel(); }
    try { controller?.dispose?.(); } catch (error) { Report('error', String(error?.message ?? error)); }
}
addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== channel) { return; }
    if (event.data.type === 'select') {
        toolbar_buttons[event.data.id]?.click();
    } else if (event.data.type === 'position-panel') {
        PositionPanel(event.data);
    } else if (event.data.type === 'pause') {
        running = false;
        cancelAnimationFrame(frame);
        paused_animations = document.getAnimations().filter(animation => animation.playState === 'running');
        for (const animation of paused_animations) { animation.pause(); }
    } else if (event.data.type === 'play' && !running && !disposed) {
        running = true;
        previous = 0;
        for (const animation of paused_animations) { animation.play(); }
        paused_animations = [];
        if (typeof controller?.update === 'function') { frame = requestAnimationFrame(Frame); }
    } else if (event.data.type === 'dispose' && !disposed) { Dispose(); }
});
addEventListener('pagehide', Dispose, { once: true });
try {
    controller = await (async function(root, THREE) {
${data.script}
    })(root, THREE);
    if (!disposed) {
        const toolbar_groups = root.querySelectorAll('.plugin-toolbar');
        for (const group of toolbar_groups) {
            toolbar_observer.observe(group, {
                subtree: true, childList: true, characterData: true,
                attributeFilter: ['hidden', 'disabled', 'aria-pressed', 'aria-label'],
            });
        }
        if (toolbar_groups.length) { SyncToolbar(); }
        if (typeof controller?.update === 'function') { frame = requestAnimationFrame(Frame); }
        Report('ready');
    }
} catch (error) { Fail(error); }
`;
    const runtime_url = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(runtime);
    const import_map = three_modules ? `<script type="importmap" nonce="${nonce}">${ScriptValue({ imports: {
        three: three_modules.module, 'three-core': three_modules.core,
    } })}</script>` : '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>html,body{height:100%;margin:0;color:#202124;background:#fff;font:14px/1.5 system-ui,sans-serif}#app{box-sizing:border-box;min-height:100%;overflow:auto}button,input,select,textarea{font:inherit}canvas{display:block;max-width:100%}</style>${import_map}<script nonce="${nonce}">${bootstrap}</script></head><body><main id="app"></main><script type="module" nonce="${nonce}" src="${runtime_url}"></script></body></html>`;
}
