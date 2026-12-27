// 脚本插件运行在独立页面中，与原生插件共用同一份卡片样式。
export const plugin_card_styles = `
    .plugin-cards {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        padding: 8px 9px 12px;
    }
    .plugin-card {
        box-sizing: border-box;
        min-width: 0;
        padding: 15px 16px;
        border: 0;
        border-radius: 16px;
        background: #fff;
        box-shadow: 0 3px 14px #103b5014, 0 1px 4px #103b5008;
    }
    @media (min-width: 620px) {
        .plugin-cards:not(.stack) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .plugin-cards > .plugin-card:only-child { grid-column: 1 / -1; }
    }
    @media (max-width: 330px) {
        .plugin-card { padding: 11px 9px; }
    }
`;

// 画布独占整个沙箱，浮卡之间的空隙可以直接拖动模型。
export const plugin_workspace_styles = `
    .plugin-toolbar, .plugin-toolbar-panel:not(.active) { display: none !important; }
    .plugin-card.plugin-toolbar-panel {
        --width: min(var(--panel-width, 200px), 100vw - 18px);
        position: fixed;
        z-index: 5;
        left: clamp(9px, var(--anchor-x) - var(--width) / 2, 100vw - var(--width) - 9px);
        width: var(--width);
        display: flex;
        align-items: center;
        gap: clamp(8px, 2vw, 14px);
        padding: 9px 12px;
        font-size: 12px;
        line-height: 1.4;
        color: #324e63;
    }
    .plugin-toolbar-panel > label {
        flex: 1;
        min-width: 0;
        display: grid;
        grid-template-columns: auto 1fr;
        align-items: center;
        gap: 2px;
    }
    .plugin-toolbar-panel input[type=range] { grid-area: 2 / 1 / 3 / -1; }
    .plugin-toolbar-panel output {
        grid-area: 1 / 2;
        justify-self: end;
        color: var(--accent, #146397);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        font-weight: 600;
    }
    .plugin-workspace {
        --inset: clamp(9px, 2vw, 16px);
        position: relative;
        isolation: isolate;
        height: 100vh;
        overflow: hidden;
    }
    .plugin-workspace > .plugin-scene {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        z-index: 0;
    }
    .plugin-scene canvas { display: block; width: 100%; height: 100%; }
    .plugin-workspace > .plugin-cards {
        position: absolute;
        z-index: 1;
        bottom: 0;
        inset-inline: 0;
        box-sizing: border-box;
        max-height: 45%;
        max-width: 840px;
        padding: var(--inset);
        margin-inline: auto;
        gap: 9px;
        overflow: auto;
        scrollbar-width: none;
        pointer-events: none;
    }
    .plugin-workspace > .plugin-cards > .plugin-card {
        pointer-events: auto;
        padding: 12px 15px;
    }
    .plugin-workspace > .plugin-cards > .plugin-card:only-child {
        max-height: calc(45vh - 2 * var(--inset));
        overflow: auto;
        scrollbar-width: none;
    }
    .plugin-workspace > .plugin-card {
        position: absolute;
        z-index: 1;
        display: flex;
        flex-direction: column;
        width: clamp(68px, 13vw, 92px);
        max-height: calc(55% - 66px);
        overflow: auto;
        scrollbar-width: none;
        gap: 9px;
        padding: 10px 8px;
        font-size: 12px;
        text-align: center;
        color: #324e63;
    }
    .plugin-workspace > .plugin-controls {
        top: calc(var(--inset) + 48px);
        left: var(--inset);
    }
    .plugin-workspace button:hover { color: var(--accent, #146397); }
    .plugin-card input[type=range] {
        width: 100%;
        min-width: 0;
        margin: 0;
        appearance: none;
        height: 18px;
        border: none;
        background: transparent;
        cursor: pointer;
        color: var(--accent, #146397);
    }
    .plugin-card input[type=range]::-webkit-slider-runnable-track { height: 3px; border-radius: 4px; background: #d9e7ed; }
    .plugin-card input[type=range]::-webkit-slider-thumb {
        appearance: none;
        margin-top: -4px;
        width: 11px;
        height: 11px;
        border-radius: 50%;
        background: currentColor;
    }
    .plugin-card input[type=range]::-moz-range-track { height: 3px; border-radius: 4px; background: #d9e7ed; }
    .plugin-card input[type=range]::-moz-range-thumb { width: 11px; height: 11px; border: 0; border-radius: 50%; background: currentColor; }
    .plugin-controls button svg { display: block; margin: auto; }
    @media (max-width: 330px) {
        .plugin-workspace > .plugin-card { width: 60px; padding-inline: 4px; font-size: 11px; }
        .plugin-workspace > .plugin-cards > .plugin-card { padding: 10px 12px; }
    }
    @media (max-aspect-ratio: 4/5) {
        .plugin-workspace {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: 1fr auto auto;
        }
        .plugin-workspace > .plugin-card.plugin-controls {
            position: relative;
            inset: auto;
            grid-row: 2;
            flex-direction: row;
            align-items: center;
            justify-self: center;
            gap: 16px;
            width: auto;
            max-height: 27vh;
            max-width: calc(100% - 2 * var(--inset));
            padding: 6px 14px;
        }
        .plugin-workspace > .plugin-controls > button { min-height: 24px; flex-shrink: 0; }
        .plugin-workspace > .plugin-cards {
            position: relative;
            grid-row: 3;
            margin-inline: 0;
            max-height: 45vh;
        }
    }
`;
