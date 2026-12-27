import { UiText } from '../settings/ui-text';
import { Component, ElementRef, EventEmitter, inject, Input, OnChanges, OnDestroy, Output } from '@angular/core';

/** Article progress is independent of the currently mounted reading content. */
@Component({
    selector: 'reading-progress',
    imports: [],
    templateUrl: './reading-progress.html',
    styleUrl: './reading-progress.scss',
    host: {
        'role': 'slider',
        'aria-orientation': 'vertical',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        '[attr.tabindex]': 'disabled ? -1 : 0',
        '[attr.aria-label]': 'ui(label)',
        '[attr.aria-controls]': 'controls || null',
        '[attr.aria-disabled]': "disabled ? 'true' : null",
        '[attr.aria-valuenow]': 'percent',
        '[attr.aria-valuetext]': 'value_text',
        '[attr.title]': 'value_text',
        '[class.disabled]': 'disabled',
        '[class.dragging]': 'dragging',
        '(pointerdown)': 'OnPointerDown($event)',
        '(pointermove)': 'OnPointerMove($event)',
        '(pointerup)': 'OnPointerUp($event)',
        '(pointercancel)': 'OnPointerCancel($event)',
        '(lostpointercapture)': 'OnPointerCancel($event)',
        '(keydown)': 'OnKeydown($event)',
    },
})
export class ReadingProgressComponent implements OnChanges, OnDestroy {
    protected readonly ui = UiText;
    @Input() progress = 0;
    @Input() disabled = false;
    @Input() controls = '';
    @Input() label = '阅读位置';
    @Output() readonly progressChange = new EventEmitter<number>();

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private pointer_id?: number;

    protected get fraction(): number { return Clamp(this.progress); }
    protected get percent(): number { return Math.round(this.fraction * 100); }
    protected get value_text(): string { return `${UiText('阅读进度')} ${this.percent}%`; }
    protected get dragging(): boolean { return this.pointer_id !== undefined; }

    ngOnChanges(): void {
        if (this.disabled) { this.StopDragging(); }
    }

    ngOnDestroy(): void { this.StopDragging(); }

    protected OnPointerDown(event: PointerEvent): void {
        if (this.disabled || event.button !== 0 || event.isPrimary === false || this.dragging) { return; }
        event.preventDefault();
        this.element.nativeElement.focus({ preventScroll: true });
        this.pointer_id = event.pointerId;
        try { this.element.nativeElement.setPointerCapture(event.pointerId); }
        catch { /* A cancelled pointer may already have lost capture. */ }
        this.SeekPointer(event.clientY);
    }

    protected OnPointerMove(event: PointerEvent): void {
        if (this.disabled || this.pointer_id === undefined || event.pointerId !== this.pointer_id) { return; }
        event.preventDefault();
        this.SeekPointer(event.clientY);
    }

    protected OnPointerUp(event: PointerEvent): void {
        if (this.pointer_id === undefined || event.pointerId !== this.pointer_id) { return; }
        if (!this.disabled) { this.SeekPointer(event.clientY); }
        this.StopDragging();
    }

    protected OnPointerCancel(event: PointerEvent): void {
        if (event.pointerId === this.pointer_id) { this.StopDragging(); }
    }

    protected OnKeydown(event: KeyboardEvent): void {
        if (this.disabled || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) { return; }
        const changes: Record<string, number> = {
            ArrowUp: -0.01, ArrowLeft: -0.01, ArrowDown: 0.01, ArrowRight: 0.01, PageUp: -0.1, PageDown: 0.1,
        };
        const delta = changes[event.key];
        if (event.key !== 'Home' && event.key !== 'End' && delta === undefined) { return; }
        event.preventDefault();
        this.Seek(event.key === 'Home' ? 0 : event.key === 'End' ? 1 : this.fraction + delta);
    }

    private SeekPointer(client_y: number): void {
        const rect = this.element.nativeElement.getBoundingClientRect();
        const inset = Math.min(14, rect.height / 2);
        const travel = rect.height - inset * 2;
        if (travel <= 0 || !Number.isFinite(client_y)) { return; }
        this.Seek((client_y - rect.top - inset) / travel);
    }

    private Seek(value: number): void {
        this.progress = Clamp(value);
        this.progressChange.emit(this.progress);
    }

    private StopDragging(): void {
        const pointer_id = this.pointer_id;
        this.pointer_id = undefined;
        if (pointer_id === undefined) { return; }
        try {
            if (this.element.nativeElement.hasPointerCapture(pointer_id)) {
                this.element.nativeElement.releasePointerCapture(pointer_id);
            }
        } catch { /* Capture is already released when the element leaves the document. */ }
    }
}

function Clamp(value: number): number { return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0; }
