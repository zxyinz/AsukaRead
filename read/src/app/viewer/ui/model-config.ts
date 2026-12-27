import { UiText } from '../settings/ui-text';
import { NgTemplateOutlet } from '@angular/common';
import { Component, EventEmitter, inject, Input, Output, TemplateRef } from '@angular/core';
import { ValidateGenerationConfig } from '../../server/llm/api';
import { LLMProvider, LLMProviderFor, llm_providers } from '../../server/llm/provider';
import { LLMSettings } from '../../server/llm/llm-settings';
import { InternalLLMKey } from '../../server/llm/credentials';
import { LLMReasoning } from '../../generation/interface/request-option';
import type { LLMConfig } from '../../generation/interface/provider';
import { ModelSelectComponent } from './model-select';

@Component({
  selector: 'model-config',
  imports: [ModelSelectComponent, NgTemplateOutlet],
  template: `
    <fieldset [disabled]="disabled">
      <div class="model-fields">
        <label
          >{{ ui('服务商') }}
          <select #provider [value]="current_provider.id" (change)="SetProvider(provider.value)">
            @for (item of providers; track item.id) {
              <option [value]="item.id" [selected]="current_provider.id === item.id">
                {{ item.name }}
              </option>
            }
          </select>
        </label>
        <fieldset class="reasoning-field">
          <legend>{{ ui('思考') }}</legend>
          <div class="reasoning-options">
            @for (level of reasoning_levels; track level.value) {
              <label class="reasoning-option">
                <input
                  type="radio"
                  [name]="id + '-reasoning'"
                  [value]="level.value"
                  [checked]="(config.reasoning ?? default_reasoning) === level.value"
                  (change)="SetReasoning(level.value)"
                />
                <span>{{ ui(level.label) }}</span>
              </label>
            }
          </div>
        </fieldset>
        <div class="model-id">
          @if (modelFields) {
            <ng-container [ngTemplateOutlet]="modelFields" />
          } @else {
            <label [for]="id + '-select'">{{ ui('模型') }}</label>
            <model-select
              [id]="id"
              [config]="model_list_config"
              [disabled]="disabled"
              [required]="!is_local"
              (configChange)="SetModelConfig($event)"
            />
          }
        </div>
      </div>
      @if (is_local) {
        <div class="server-address">
          <label
            >{{ ui('API 根地址') }}
            <input
              #api_root
              type="url"
              autocomplete="off"
              spellcheck="false"
              [placeholder]="current_provider.base_url"
              [value]="config.base_url || current_provider.base_url"
              (input)="SetField('base_url', api_root.value)"
            />
          </label>
        </div>
      }
    </fieldset>
    @if (validation_error) {
      <p class="config-error" role="status">{{ validation_error }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    * {
      box-sizing: border-box;
    }
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 4px;
      border: 0;
    }
    .model-fields {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
    }
    label {
      display: flex;
      flex-direction: column;
      min-width: 0;
      gap: 6px;
      color: #707070;
      font-size: 12px;
    }
    .model-id {
      display: flex;
      flex-direction: column;
      gap: 6px;
      grid-column: 1 / -1;
    }
    .reasoning-field {
      padding: 0;
    }
    .reasoning-field legend {
      margin-bottom: 6px;
      padding: 0;
      color: #707070;
      font-size: 12px;
    }
    .reasoning-options {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 4px;
      padding: 4px;
      border-radius: 12px;
      background: var(--viewer-surface-subtle);
    }
    .reasoning-option {
      position: relative;
      display: block;
      cursor: pointer;
    }
    .reasoning-option input {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      border: 0;
      clip-path: inset(50%);
    }
    .reasoning-option span {
      display: block;
      padding: 7px 4px;
      border-radius: 8px;
      color: var(--viewer-text-secondary);
      font-size: 12px;
      text-align: center;
      white-space: nowrap;
    }
    .reasoning-option input:checked + span {
      color: var(--viewer-text);
      background: var(--viewer-surface);
      box-shadow: 0 1px 4px #0002;
    }
    .reasoning-option input:focus-visible + span {
      outline: 2px solid var(--viewer-focus);
      outline-offset: 1px;
    }
    .reasoning-option input:disabled + span {
      opacity: 0.5;
      cursor: default;
    }
    input,
    select {
      width: 100%;
      min-width: 0;
      padding: 8px 10px;
      border: var(--tool-border, 1px solid #dedede);
      border-radius: var(--tool-radius, 5px);
      background-color: var(--tool-field, #fff);
      color: #222;
      font: inherit;
      font-size: 14px;
    }
    input:focus-visible,
    select:focus-visible {
      outline: 2px solid #666;
      outline-offset: 2px;
    }
    input:disabled,
    select:disabled {
      color: #777;
      background-color: var(--tool-field, #fafafa);
    }
    input::placeholder {
      color: #888;
    }
    select {
      padding-right: 26px;
      appearance: none;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%23777' stroke-width='1.5'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E");
      background-position: right 9px center;
      background-repeat: no-repeat;
    }
    .server-address {
      margin-top: 12px;
    }
    .config-error {
      margin: 8px 0 0;
      color: #9e2828;
      font-size: 12px;
      line-height: 1.6;
      overflow-wrap: anywhere;
    }
  `,
})
export class ModelConfigComponent {
  protected readonly ui = UiText;
  @Input({ required: true }) config!: LLMConfig;
  @Input() modelFields?: TemplateRef<unknown>;
  @Input() disabled = false;
  @Input() id = 'model';
  @Output() readonly configChange = new EventEmitter<LLMConfig>();
  protected readonly providers = llm_providers;
  protected readonly default_reasoning = LLMReasoning.DEFAULT;
  protected readonly reasoning_levels: readonly { value: LLMReasoning; label: string }[] = [
    { value: LLMReasoning.DEFAULT, label: '默认' },
    { value: LLMReasoning.NONE, label: '无' },
    { value: LLMReasoning.LOW, label: '低' },
    { value: LLMReasoning.MEDIUM, label: '中' },
    { value: LLMReasoning.HIGH, label: '高' },
  ];
  private readonly settings = inject(LLMSettings);
  private readonly saved_providers = new Map<string, LLMConfig>();

  protected get current_provider() {
    return LLMProviderFor(this.config);
  }
  protected get is_local(): boolean {
    return this.current_provider.id === LLMProvider.LOCAL;
  }
  protected get validation_error(): string {
    const result = ValidateGenerationConfig(this.config);
    return result.ok ? '' : result.error;
  }

  protected get model_list_config(): LLMConfig {
    const provider = this.current_provider.id;
    return {
      provider,
      api_key: InternalLLMKey(provider),
      base_url: this.config.base_url || this.current_provider.base_url,
      model: this.config.model,
    };
  }

  protected SetProvider(value: string): void {
    if (this.disabled || value === this.current_provider.id) {
      return;
    }
    const provider = this.providers.find((item) => item.id === value);
    if (!provider) {
      return;
    }
    this.saved_providers.set(this.current_provider.id, { ...this.config });
    const previous = this.saved_providers.get(value);
    const shared = this.settings.worker();
    const shared_provider = shared.provider ?? LLMProvider.LOCAL;
    const matches_shared = provider.id === shared_provider;
    const next: LLMConfig = previous
      ? { ...previous }
      : {
          ...this.config,
          provider: provider.id,
          model: matches_shared ? shared.model : provider.model,
          base_url: (matches_shared ? shared.base_url : undefined) ?? provider.base_url,
          api_key: InternalLLMKey(provider.id),
          reasoning: LLMReasoning.DEFAULT,
        };
    this.configChange.emit({
      ...next,
      api_key: InternalLLMKey(provider.id),
    });
  }

  protected SetField(field: 'model' | 'base_url', value: string): void {
    if (!this.disabled) {
      this.configChange.emit({ ...this.config, [field]: value });
    }
  }

  protected SetModelConfig(config: LLMConfig): void {
    if (!this.disabled) {
      this.configChange.emit({ ...this.config, base_url: config.base_url ?? this.config.base_url, model: config.model });
    }
  }

  protected SetReasoning(value: string): void {
    if (!this.disabled && this.reasoning_levels.some((level) => level.value === value)) {
      this.configChange.emit({ ...this.config, reasoning: value as LLMReasoning });
    }
  }
}
