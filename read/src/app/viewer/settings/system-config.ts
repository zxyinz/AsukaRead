import { UiText } from './ui-text';
import {
  Component,
  computed,
  EventEmitter,
  inject,
  Input,
  Output,
  TemplateRef,
} from '@angular/core';
import { AgentType } from '../../generation/agent/agent-type';
import { LLMSettings } from '../../server/llm/llm-settings';
import { ModelConfigComponent } from '../ui/model-config';
import { ToolbarButtonComponent } from '../ui/toolbar';
import { output_language, SetOutputLanguage } from './language';
import { MapSettings } from '../../server/maps/map-settings';

@Component({
  selector: 'system-config-panel',
  imports: [ToolbarButtonComponent, ModelConfigComponent],
  templateUrl: './system-config.html',
  styleUrl: './system-config.scss',
})
export class SystemConfigPanelComponent {
  protected readonly ui = UiText;
  @Input() modelFields?: TemplateRef<unknown>;
  @Output() readonly closed = new EventEmitter<void>();
  protected readonly output_language = output_language;
  protected readonly SetOutputLanguage = SetOutputLanguage;
  protected readonly settings = inject(LLMSettings);
  protected readonly map_settings = inject(MapSettings);
  protected readonly models = computed(() => [
    { type: AgentType.COORDINATOR, label: '协调者', config: this.settings.coordinator() },
    { type: AgentType.WORKER, label: '工作者', config: this.settings.worker() },
  ]);

  protected SetDebugMode(enabled: boolean): void {
    this.settings.SetDebugMode(enabled);
  }
}
