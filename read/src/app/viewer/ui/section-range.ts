import { Component, computed, input, model } from '@angular/core';
import { UiText } from '../settings/ui-text';

@Component({
    selector: 'section-range',
    templateUrl: './section-range.html',
    styleUrl: './section-range.scss',
})
export class SectionRangeComponent {
    readonly first = model(1);
    readonly last = model(1);
    readonly count = input.required<number>();
    readonly disabled = input(false);

    protected readonly ui = UiText;
    protected readonly start_percent = computed(() => (this.first() - 1) / Math.max(1, this.count() - 1) * 100);
    protected readonly end_percent = computed(() => (this.last() - 1) / Math.max(1, this.count() - 1) * 100);

    protected SetRangeStart(range_input: HTMLInputElement): void {
        const value = Math.min(range_input.valueAsNumber, this.last());
        range_input.valueAsNumber = value;
        this.first.set(value);
    }

    protected SetRangeEnd(range_input: HTMLInputElement): void {
        const value = Math.max(range_input.valueAsNumber, this.first());
        range_input.valueAsNumber = value;
        this.last.set(value);
    }
}
