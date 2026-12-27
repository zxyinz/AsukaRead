import { UiText } from '../settings/ui-text';
import {
  AfterViewInit,
  Component,
  contentChild,
  TemplateRef,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { SystemConfigPanelComponent } from '../settings/system-config';

@Component({
  selector: 'tool-settings',
  imports: [SystemConfigPanelComponent],
  template: `
    <dialog
      #panel
      [id]="dialog_id"
      [attr.aria-label]="ui('系统设置')"
      (close)="closed.emit()"
      (keydown.escape)="$event.stopPropagation()"
      (keydown.enter)="PreventSubmit($event)"
      (click)="CloseOutside($event)"
    >
      <system-config-panel [modelFields]="model_fields()" (closed)="panel.close()" />
    </dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    dialog {
      position: fixed;
      inset: 0;
      box-sizing: border-box;
      width: 640px;
      max-height: calc(100dvh - 48px);
      margin: auto;
      padding: 0;
      overflow: hidden;
      border: 1px solid var(--viewer-border-subtle);
      border-radius: 24px;
      color: var(--viewer-text);
      background: var(--viewer-surface);
      box-shadow: 0 24px 80px #0003, 0 4px 16px #0001;
      font: 14px/1.6 system-ui, sans-serif;
      text-align: left;
      --tool-field: var(--viewer-surface-subtle);
      --tool-border: 1px solid transparent;
      --tool-radius: 10px;
    }
    dialog::backdrop {
      background: #171a204d;
      backdrop-filter: blur(4px);
    }
  `,
})
export class ToolSettingsComponent implements AfterViewInit, OnDestroy {
  @ViewChild('panel', { static: true }) private panel!: ElementRef<HTMLDialogElement>;
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private previous_focus?: HTMLElement;
  private is_destroyed = false;

  protected readonly ui = UiText;
  protected readonly model_fields = contentChild(TemplateRef);
  @Input() dialog_id = 'system-settings';
  @Output() readonly closed = new EventEmitter<void>();

  protected PreventSubmit(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      event.preventDefault();
    }
  }

  protected CloseOutside(event: MouseEvent): void {
    const panel = this.panel.nativeElement;
    if (event.target !== panel) {
      return;
    }
    const bounds = panel.getBoundingClientRect();
    const is_outside = event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom;
    if (is_outside) {
      panel.close();
    }
  }

  ngAfterViewInit(): void {
    const active = this.element.nativeElement.ownerDocument.activeElement;
    this.previous_focus = active instanceof HTMLElement ? active : undefined;
    queueMicrotask(() => {
      if (!this.is_destroyed) {
        this.panel.nativeElement.showModal();
      }
    });
  }

  ngOnDestroy(): void {
    this.is_destroyed = true;
    this.panel.nativeElement.close();
    if (this.previous_focus?.isConnected) {
      this.previous_focus.focus({ preventScroll: true });
    }
  }
}
