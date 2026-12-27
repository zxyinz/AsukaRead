import { Component, Input } from "@angular/core";

@Component({
    selector: 'icon',
    standalone: true,
    imports: [],
    template: `
        @if (name === 'newsstand') {
            <svg viewBox="0 0 24 24" [attr.width]="size" [attr.height]="size" fill="currentColor"
                [style.color]="color" [style.display]="enable_align ? 'block' : 'inline-block'"
                [class.icon-animation]="enable_animation" aria-hidden="true" focusable="false">
                <path d="M5 3h14v2H5V3ZM3 7h18v14H3V7Zm2 2v10h14V9H5Zm2 2h4v6H7v-6Zm6 0h4v2h-4v-2Zm0 4h4v2h-4v-2Z" />
            </svg>
        } @else {
            <span class="material-symbols-outlined" [class.icon-animation]="enable_animation" [style]="GetStyle()" [style.font-size.px]="size" [style.color]="color"><ng-content></ng-content></span>
        }
    `,
    styles: `
        @font-face {
            font-family: 'Asuka Material Icons';
            font-style: normal;
            font-weight: 400;
            font-display: block;
            src: url('/fonts/material-icons-outlined.woff2') format('woff2');
        }

        .material-symbols-outlined {
            font-family: 'Material Symbols Outlined', 'Asuka Material Icons';
            font-weight: normal;
            font-style: normal;
            font-feature-settings: 'liga';
            letter-spacing: normal;
            text-transform: none;
            white-space: nowrap;
            line-height: 1;
            width: 1em;
            height: 1em;
            overflow: hidden;
        }

        .icon-animation {
            display: inline-block;
            transform-origin: center;
            animation: icon-spin 2s linear infinite;
        }

        @keyframes icon-spin {
            to { transform: rotate(360deg); }
        }

        @media (prefers-reduced-motion: reduce) {
            .icon-animation { animation: none; }
        }
    `
})

export class IconComponent {
    @Input() name: string = '';
    @Input() size: number = 24;
    @Input() color: string = "black";
    @Input() enable_align: boolean = true;
    @Input() enable_animation: boolean = false;

    constructor() { }

    GetStyle() {
        return this.enable_align ? `display: block; align-items: center;` : "";
    }
}
