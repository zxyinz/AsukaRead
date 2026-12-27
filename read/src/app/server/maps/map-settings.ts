import { computed, inject, Injectable, signal } from '@angular/core';
import { APIKeyType, GetKey } from '../../../key';
import { LLMSettings } from '../llm/llm-settings';

/** 地图密钥仅保留在当前会话内存中，不进入文章插件数据。 */
@Injectable({ providedIn: 'root' })
export class MapSettings {
    private readonly llm_settings = inject(LLMSettings);
    private readonly configured_key = signal('');
    readonly user_api_key = this.configured_key.asReadonly();
    readonly debug_mode = this.llm_settings.debug_mode;
    readonly api_key = computed(() => this.debug_mode() ? GetKey(APIKeyType.GOOGLE_MAP).trim() : this.configured_key());

    SetApiKey(value: string): void {
        this.configured_key.set(value.trim());
    }
}
