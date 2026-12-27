import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { MapComponent } from '../map/map';
import { text_block_markdown } from './markdown';
import type { TextBlockData } from './type';

@Component({
    selector: 'plugin-text-block',
    imports: [NgTemplateOutlet, MapComponent],
    templateUrl: './text-block.html',
    styleUrl: './text-block.scss',
})
export class TextBlockComponent {
    readonly data = input.required<TextBlockData>();
    protected readonly tokens = computed(() => text_block_markdown.lexer(this.data().text));
}
