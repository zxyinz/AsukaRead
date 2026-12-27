import { UiText } from '../settings/ui-text';
import { ChangeDetectorRef, Component, ElementRef, EventEmitter, inject, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { IconComponent } from './icon';
import { MenuItem } from './menu';

export type NavgationBarMode = 'lite' | 'full' | 'auto';

/** Vertical quick access with independent navigation and system action sections. */
@Component({
    selector: 'nav-bar',
    imports: [IconComponent],
    templateUrl: './navgation.html',
    styleUrl: './navgation.scss',
    host: {
        '[class.expanded]': 'expanded',
        '[class.mode-auto]': "mode === 'auto'",
        '(pointerenter)': 'OnPointerEnter()',
        '(pointerleave)': 'OnPointerLeave()',
        '(pointercancel)': 'OnPointerLeave()',
        '(pointerdown)': 'OnPointerDown()',
        '(focusin)': 'OnFocusIn()',
        '(focusout)': 'OnFocusOut($event)',
        '(keydown)': 'OnKeydown($event)',
    },
})
export class NavgationBarComponent implements OnChanges, OnDestroy {
    protected readonly ui = UiText;
    @Input() mode: NavgationBarMode = 'auto';
    @Input() top_items: readonly MenuItem[] = [];
    @Input() bottom_items: readonly MenuItem[] = [];
    @Input() active_item_id?: string;
    @Input() disabled = false;
    @Input() aria_label = 'Quick access';
    @Input() icon = '';
    @Input() title = '';
    @Output() readonly active_item_idChange = new EventEmitter<string>();
    @Output() readonly itemSelected = new EventEmitter<MenuItem>();

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly change_detector = inject(ChangeDetectorRef);
    private pointer_inside = false;
    private hovered = false;
    private hover_timer?: ReturnType<typeof setTimeout>;
    private keyboard_focus = false;
    private pointer_focus = false;

    get expanded(): boolean {
        return this.mode === 'full' || this.mode === 'auto' && (this.hovered || this.keyboard_focus);
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['mode']) {
            this.hovered = false;
            this.StartHoverDelay();
        }
    }

    ngOnDestroy(): void {
        this.ClearHoverDelay();
    }

    protected OnPointerEnter(): void {
        this.pointer_inside = true;
        this.StartHoverDelay();
    }

    protected OnPointerLeave(): void {
        this.pointer_inside = false;
        this.hovered = false;
        this.ClearHoverDelay();
    }

    private StartHoverDelay(): void {
        this.ClearHoverDelay();
        if (this.mode !== 'auto' || !this.pointer_inside) { return; }
        this.hover_timer = setTimeout(() => {
            this.hover_timer = undefined;
            if (this.mode !== 'auto' || !this.pointer_inside) { return; }
            this.hovered = true;
            this.change_detector.markForCheck();
        }, 500);
    }

    private ClearHoverDelay(): void {
        if (this.hover_timer !== undefined) { clearTimeout(this.hover_timer); }
        this.hover_timer = undefined;
    }

    protected OnPointerDown(): void {
        if (this.mode === 'auto' && this.pointer_inside && this.expanded) {
            this.ClearHoverDelay();
            this.hovered = true;
        }
        this.pointer_focus = true;
        this.keyboard_focus = false;
    }

    protected OnFocusIn(): void {
        if (!this.pointer_focus) { this.keyboard_focus = true; }
        this.pointer_focus = false;
    }

    protected OnFocusOut(event: FocusEvent): void {
        if (event.relatedTarget instanceof Node && this.element.nativeElement.contains(event.relatedTarget)) { return; }
        this.keyboard_focus = false;
        this.pointer_focus = false;
    }

    protected OnKeydown(event: KeyboardEvent): void {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) { return; }
        this.keyboard_focus = true;
        this.pointer_focus = false;
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) { return; }
        const items = Array.from(this.element.nativeElement.querySelectorAll<HTMLButtonElement>('button[data-nav-item-id]:not(:disabled)'));
        const index = items.indexOf(event.target as HTMLButtonElement);
        if (index < 0) { return; }
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
    }

    protected Activate(item: MenuItem): void {
        if (this.disabled || item.disabled) { return; }
        if (item.selectable !== false) {
            this.active_item_id = item.id;
            this.active_item_idChange.emit(item.id);
        }
        this.itemSelected.emit(item);
        item.callback();
    }

    protected Tooltip(item: MenuItem): string {
        return item.tooltip || [UiText(item.name), item.subtitle].filter(Boolean).join(' · ');
    }

    protected Description(item: MenuItem): string | null {
        return [item.subtitle, item.badge !== undefined && item.badge !== '' ? String(item.badge) : undefined]
            .filter(Boolean).join(' · ') || null;
    }
}
