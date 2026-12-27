import { NgTemplateOutlet } from '@angular/common';
import { Component, Input, OnChanges, type SimpleChanges } from '@angular/core';
import { ParseLatex, type LatexNode } from './latex';
import type { MarkdownElement } from './markdown';
import { MarkdownTheme } from './markdown-theme';

@Component({
  selector: 'markdown-renderer',
  imports: [NgTemplateOutlet],
  templateUrl: './markdown-renderer.html',
  styleUrl: './markdown-renderer.scss',
})
export class MarkdownRendererComponent implements OnChanges {
  @Input() elements: readonly MarkdownElement[] = [];
  @Input() theme = new MarkdownTheme();

  private readonly math_nodes = new Map<MarkdownElement, LatexNode[]>();

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['elements']) { return; }
    this.math_nodes.clear();
    this.PrepareMath(this.elements);
  }

  protected GetMathNodes(element: MarkdownElement): LatexNode[] {
    return this.math_nodes.get(element) ?? [];
  }

  private PrepareMath(elements: readonly MarkdownElement[]): void {
    for (const element of elements) {
      if (element.type === 'inline_math' || element.type === 'math_block') {
        this.math_nodes.set(element, ParseLatex(element.content).children);
      }
      this.PrepareMath(element.childs);
    }
  }
}
