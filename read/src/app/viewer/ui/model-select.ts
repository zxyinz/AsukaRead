import { UiText } from '../settings/ui-text';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  signal,
} from '@angular/core';
import { ResolveEndpoint } from '../../server/llm/http';
import { ListModels } from '../../server/llm/provider/model-operations';
import { LLMProvider } from '../../server/llm/provider';
import type { LLMConfig } from '../../generation/interface/provider';
import type { LLMModel } from '../../generation/interface/usage';

@Component({
  selector: 'model-select',
  template: `
    <div class="model-field">
      <select
        #model
        [id]="id + '-select'"
        [title]="config.model"
        [attr.aria-label]="ui('模型')"
        [attr.aria-describedby]="error() ? id + '-error' : null"
        [attr.aria-busy]="is_loading()"
        [required]="required"
        [disabled]="disabled"
        [value]="config.model"
        (change)="SetModel(model.value)"
        (focus)="LoadModels()"
      >
        @if (!config.model) {
          <option value="" selected>{{ ui('选择模型') }}</option>
        } @else if (!has_current_model) {
          <option [value]="config.model" selected>{{ config.model }}</option>
        }
        @for (item of models(); track item.id) {
          <option [value]="item.id" [selected]="config.model === item.id">
            {{ item.id }}
          </option>
        }
      </select>
      <button
        type="button"
        [disabled]="disabled || !is_source_ready || is_loading()"
        [attr.aria-label]="error() ? ui('重新加载模型') : ui('刷新模型')"
        [title]="error() ? ui('重新加载模型') : ui('刷新模型')"
        (click)="LoadModels(true)"
      >
        <span aria-hidden="true">↻</span>
      </button>
    </div>
    @if (is_loading()) {
      <p class="model-status" role="status">{{ ui('正在加载模型…') }}</p>
    }
    @if (error()) {
      <p class="model-error" [id]="id + '-error'" role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      font: inherit;
    }
    * {
      box-sizing: border-box;
    }
    .model-field {
      display: flex;
      align-items: center;
      min-width: 0;
      gap: 6px;
      padding: 4px;
    }
    select,
    button {
      min-height: 37px;
      padding: 7px 9px;
      border: var(--tool-border, 1px solid #dedede);
      border-radius: var(--tool-radius, 5px);
      background: #fff;
      color: #222;
      font: inherit;
      line-height: 1.5;
    }
    select {
      flex: 1;
      background-color: var(--tool-field, #fff);
      width: 100%;
      min-width: 0;
      padding-right: 28px;
      appearance: none;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%23777' stroke-width='1.5'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E");
      background-position: right 9px center;
      background-repeat: no-repeat;
      text-overflow: ellipsis;
    }
    button {
      flex: none;
      box-shadow: var(--tool-control-shadow, none);
      cursor: pointer;
    }
    button:hover:not(:disabled) {
      background: #f2f2f2;
    }
    button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    select:disabled {
      color: #777;
      background: var(--tool-field, #fafafa);
    }
    select:focus-visible,
    button:focus-visible {
      outline: 2px solid #555;
      outline-offset: 2px;
    }
    .model-status,
    .model-error {
      margin: 2px 4px 0;
      font-size: 12px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
    .model-status {
      color: #707070;
    }
    .model-error {
      color: #9e2828;
    }
  `,
})
export class ModelSelectComponent implements OnChanges, OnDestroy {
  protected readonly ui = UiText;
  @Input({ required: true }) config!: LLMConfig;
  @Input() id = 'model';
  @Input() disabled = false;
  @Input() required = false;

  @Output() readonly configChange = new EventEmitter<LLMConfig>();
  protected readonly models = signal<LLMModel[]>([]);
  protected readonly is_loading = signal(false);
  protected readonly error = signal('');

  protected is_source_ready = false;
  private source_key = '';
  private has_loaded = false;
  private has_attempted = false;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;

  protected get has_current_model(): boolean {
    return this.models().some((model) => model.id === this.config.model);
  }

  private Cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.controller?.abort();
    this.controller = undefined;
    this.is_loading.set(false);
  }

  protected SetModel(value: string): void {
    if (!this.disabled) {
      this.configChange.emit({ ...this.config, model: value });
    }
  }

  protected async LoadModels(force = false): Promise<void> {
    const can_load =
      !this.disabled && this.is_source_ready && !this.is_loading() && (!this.has_loaded || force);
    if (!can_load) {
      return;
    }

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const controller = new AbortController();
    this.controller = controller;
    this.has_attempted = true;
    this.is_loading.set(true);
    this.error.set('');

    const endpoint = ResolveEndpoint(this.config);
    const result = endpoint.ok ? await ListModels(endpoint.value, controller.signal) : endpoint;
    if (this.controller !== controller) {
      return;
    }
    this.controller = undefined;
    this.is_loading.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    const model = this.config.model.trim() ? this.config.model : result.value[0]?.id ?? '';
    this.models.set(result.value.sort((left, right) => left.id.localeCompare(right.id)));
    this.has_loaded = true;
    if (endpoint.ok && this.config.provider === LLMProvider.LOCAL) {
      const base_url = endpoint.value.base_url;
      this.source_key = JSON.stringify([endpoint.value.provider, base_url]);
      if (base_url !== this.config.base_url || model !== this.config.model) {
        this.configChange.emit({ ...this.config, base_url, model });
      }
    }
  }

  ngOnChanges(): void {
    const endpoint = ResolveEndpoint(this.config);
    const source_key = endpoint.ok
      ? JSON.stringify([endpoint.value.provider, endpoint.value.base_url])
      : JSON.stringify([this.config.provider, this.config.base_url, endpoint.error]);
    if (source_key !== this.source_key) {
      this.Cancel();
      this.source_key = source_key;
      this.is_source_ready = endpoint.ok;
      this.has_loaded = false;
      this.has_attempted = false;
      this.models.set([]);
      this.error.set(endpoint.ok ? '' : endpoint.error);
    }

    const should_load =
      !this.disabled && this.is_source_ready && !this.has_attempted && !this.timer;
    if (should_load) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.LoadModels();
      }, 350);
    }
  }

  ngOnDestroy(): void {
    this.Cancel();
  }
}
