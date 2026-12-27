import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { IconComponent } from './icon';
import { ColorCluster, type ColorTheme, GetColorTable } from '../../common/color';

@Component({
    selector: 'toolbar-button',
    host: { '[class.full-width]': 'full_width' },
    imports: [
        IconComponent,
    ],
    template: `
        <button [type]="type" [class]="GetStyleClass()" [attr.aria-label]="tooltip || null"
            [attr.title]="tooltip || null"
            [attr.aria-expanded]="expanded" [attr.aria-controls]="controls || null"
            [attr.aria-pressed]="selected ? 'true' : null"
            [attr.draggable]="draggable ? 'true' : null"
            [disabled]="disabled"
            [style.font-size.px]="font_size" 
            [style.color]="GetColor()"
            [style.background-color]="GetBackgroundColor()"
            >
            @if (icon) {
                <icon [size]="size" [color]="GetColor()" aria-hidden="true">{{icon}}</icon>
            }
            <ng-content></ng-content>
        </button>`,
    styleUrls: ['./toolbar.css', './base.css']
})

export class ToolbarButtonComponent implements OnChanges {
    @Input() type: 'button' | 'submit' | 'reset' = 'button';
    @Input() icon: string = "";
    @Input() tooltip: string = "";
    @Input() expanded: boolean | undefined = undefined;
    @Input() controls: string = "";

    @Input() size: number = 24;
    @Input() font_size: number = 13;
    @Input() color: string | undefined = undefined;
    @Input() multiline: boolean = false;
    @Input() full_width: boolean = false;
    @Input() outlined: boolean = false;

    @Input() theme: ColorTheme = "default";
    @Input() theme_mode: "light" | "dark" = "light";

    @Input() selected: boolean = false;
    @Input() disabled: boolean = false;
    @Input() draggable: boolean = false;

    colors: ColorCluster = new ColorCluster();

    constructor() { this.colors = GetColorTable(this.theme); }

    ngOnChanges(changes: SimpleChanges): void {
        this.colors = GetColorTable(this.theme);
    }

    GetStyleClass() {
        return `toolbar-item ui-layout-row${this.selected ? ' selected' : ''}${this.multiline ? ' multiline' : ''}${this.full_width ? ' full-width' : ''}${this.outlined ? ' outlined' : ''}`;
    }

    GetColor() {
        return this.color ?? (this.theme_mode === "light" ? this.colors.base : this.colors.light);
    }

    GetBackgroundColor() {
        if (this.selected && this.theme === 'default') {
            return 'var(--toolbar-button-selected-background, rgba(0, 0, 0, 0.12))';
        }

        return this.theme_mode === "light" ? this.colors.light : ``;
    }
}
