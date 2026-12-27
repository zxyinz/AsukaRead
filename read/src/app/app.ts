import { DOCUMENT } from '@angular/common';
import { Component, effect, inject } from '@angular/core';
import { ReaderComponent } from './viewer/reader/reader';
import { output_language } from './viewer/settings/language';

@Component({
  selector: 'app-root',
  imports: [ReaderComponent],
  template: `
    @defer (on immediate) {
      <article-reader />
    }
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
  `,
})
export class AppComponent {
  constructor() {
    const document = inject(DOCUMENT);
    effect(() => {
      document.documentElement.lang = output_language();
    });
  }
}
