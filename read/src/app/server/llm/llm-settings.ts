import { computed, Injectable, signal, type OnDestroy } from '@angular/core';
import { AgentType } from '../../generation/agent/agent-type';
import type { LLMConfig } from '../../generation/interface/provider';
import { InternalLLMKey } from './credentials';
import { LLMProvider, LLMProviderFor } from './provider';
import { resolved_local_addresses } from './api';

const default_config: LLMConfig = {
  provider: LLMProvider.LOCAL,
  api_key: InternalLLMKey(LLMProvider.LOCAL),
  model: '',
  debug_mode: true,
};

@Injectable({ providedIn: 'root' })
export class LLMSettings implements OnDestroy {
  private readonly current_configs = signal<Record<AgentType, LLMConfig>>({
    [AgentType.COORDINATOR]: default_config,
    [AgentType.WORKER]: default_config,
  });
  private readonly recording = signal(true);
  private readonly address_subscription = resolved_local_addresses.subscribe(this.UpdateResolvedAddress.bind(this));

  readonly coordinator = computed(() => this.current_configs()[AgentType.COORDINATOR]);
  readonly worker = computed(() => this.current_configs()[AgentType.WORKER]);
  readonly debug_mode = this.recording.asReadonly();

  /** 更新仍指向原地址的本地配置，保留各角色的模型和其他设置。 */
  private UpdateResolvedAddress(address: { previous_url: string | undefined; base_url: string }): void {
    const configs = this.current_configs();
    const next = { ...configs };
    let has_changes = false;
    for (const type of Object.values(AgentType)) {
      const config = configs[type];
      const matches_address = config.provider === LLMProvider.LOCAL && config.base_url === address.previous_url;
      if (matches_address) {
        next[type] = { ...config, base_url: address.base_url };
        has_changes = true;
      }
    }
    if (has_changes) {
      this.current_configs.set(next);
    }
  }

  /** 更新指定角色的服务商、模型及推理配置。 */
  Configure(type: AgentType, config: LLMConfig): void {
    const provider = LLMProviderFor(config);
    const next = { ...config, api_key: InternalLLMKey(provider.id), debug_mode: this.recording() };
    this.current_configs.update(configs => ({ ...configs, [type]: next }));
  }

  /** 同时控制协调者和工作者的调试记录。 */
  SetDebugMode(enabled: boolean): void {
    this.recording.set(enabled);
    this.current_configs.update(configs => ({
      [AgentType.COORDINATOR]: { ...configs[AgentType.COORDINATOR], debug_mode: enabled },
      [AgentType.WORKER]: { ...configs[AgentType.WORKER], debug_mode: enabled },
    }));
  }

  ngOnDestroy(): void {
    this.address_subscription.unsubscribe();
  }
}
