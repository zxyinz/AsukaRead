import { afterRenderEffect, Component, effect, ElementRef, input, signal, ViewChild, type AfterViewInit, type OnDestroy } from '@angular/core';
import { UiText } from '../../viewer/settings/ui-text';
import { IconComponent } from '../../viewer/ui/icon';
import { BuildScriptUiDocument, ScriptUiMessageType, type ScriptUiMessage, type ScriptUiThreeModules, type ScriptUiToolbarOption } from './sandbox';
import type { ScriptUiData } from './type';

@Component({
    selector: 'plugin-script-ui',
    imports: [IconComponent],
    templateUrl: './script-ui.html',
    styleUrl: './script-ui.scss',
})
export class ScriptUiComponent implements AfterViewInit, OnDestroy {
    readonly data = input.required<ScriptUiData>();
    @ViewChild('frame_host', { static: true }) private frame_host!: ElementRef<HTMLElement>;
    @ViewChild('options') private options?: ElementRef<HTMLElement>;

    protected readonly ui = UiText;
    protected readonly is_loading = signal(true);
    protected readonly is_running = signal(true);
    protected readonly error = signal('');
    protected readonly toolbar_options = signal<ScriptUiToolbarOption[]>([]);
    private readonly revision = signal(0);
    private readonly is_view_ready = signal(false);
    private readonly on_message = (event: MessageEvent) => this.ReceiveMessage(event);
    private readonly panel_resize = new ResizeObserver(() => this.PositionPanel());
    private panel_id?: number;
    private frame?: HTMLIFrameElement;
    private has_loaded = false;
    private channel = '';
    private generation = 0;

    constructor() {
        window.addEventListener('message', this.on_message);
        let previous: ScriptUiToolbarOption[] = [];
        afterRenderEffect(() => {
            const options = this.toolbar_options();
            const index = options.findIndex(item => item.pressed && !previous.some(old => old.id === item.id && old.pressed));
            if (previous.length && index >= 0 && options[index].has_panel) { this.panel_id = options[index].id; }
            previous = options;
            const strip = this.options?.nativeElement;
            const button = strip?.querySelectorAll('button')[index];
            if (strip && button) {
                // 只滚动工具栏，避免阅读页跟随场景中的选中项跳动。
                const left = button.offsetLeft;
                const right = left + button.offsetWidth;
                if (left < strip.scrollLeft) { strip.scrollLeft = left; }
                else if (right > strip.scrollLeft + strip.clientWidth) { strip.scrollLeft = right - strip.clientWidth; }
            }
            this.PositionPanel();
        });
        effect(on_cleanup => {
            if (!this.is_view_ready()) { return; }
            const data = this.data();
            this.revision();
            const generation = ++this.generation;
            void this.LoadFrame(data, generation);
            on_cleanup(() => {
                this.StopFrame();
                this.generation++;
            });
        });
    }

    private async LoadFrame(data: ScriptUiData, generation: number): Promise<void> {
        this.channel = crypto.randomUUID();
        this.error.set('');
        this.is_loading.set(true);
        this.is_running.set(true);
        let three_modules: ScriptUiThreeModules | undefined;
        if (data.use_three) {
            try {
                const three = await import('./three-sources');
                three_modules = three.ReadThreeModules();
            } catch {
                if (generation === this.generation) {
                    this.error.set(this.ui('无法加载 Three.js。'));
                    this.is_loading.set(false);
                }
                return;
            }
        }
        if (generation !== this.generation) { return; }
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.title = data.title;
        frame.referrerPolicy = 'no-referrer';
        frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'";
        frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
        // 插入页面前设置 srcdoc，避免先加载空白页而产生额外的 load 事件。
        frame.srcdoc = BuildScriptUiDocument(data, this.channel, three_modules);
        frame.addEventListener('load', () => this.FrameLoaded(frame, generation));
        this.has_loaded = false;
        this.frame = frame;
        this.frame_host.nativeElement.replaceChildren(frame);
    }

    private FrameLoaded(frame: HTMLIFrameElement, generation: number): void {
        if (frame !== this.frame || generation !== this.generation) { return; }
        if (!this.has_loaded) {
            this.has_loaded = true;
            return;
        }
        this.StopFrame();
        this.error.set(this.ui('应用页面发生跳转，已停止运行。'));
        this.is_loading.set(false);
        this.is_running.set(false);
    }

    private StopFrame(): void {
        this.Send(ScriptUiMessageType.DISPOSE);
        this.frame?.remove();
        this.frame = undefined;
        this.panel_id = undefined;
        this.toolbar_options.set([]);
    }

    private ReceiveMessage(event: MessageEvent<ScriptUiMessage>): void {
        if (event.source !== this.frame?.contentWindow || event.data?.channel !== this.channel) { return; }
        if (event.data.type === ScriptUiMessageType.READY) {
            this.is_loading.set(false);
        } else if (event.data.type === ScriptUiMessageType.TOOLBAR && Array.isArray(event.data.options)) {
            this.toolbar_options.set(event.data.options);
        } else if (event.data.type === ScriptUiMessageType.ERROR) {
            this.error.set(typeof event.data.message === 'string' ? event.data.message : this.ui('应用运行失败。'));
            this.is_loading.set(false);
            this.is_running.set(false);
            this.Send(ScriptUiMessageType.PAUSE);
        }
    }

    private Send(type: ScriptUiMessageType, id?: number): void {
        this.frame?.contentWindow?.postMessage({ channel: this.channel, type, id }, '*');
    }

    protected SelectOption(item: ScriptUiToolbarOption): void {
        if (item.has_panel && item.pressed) {
            this.panel_id = this.panel_id === item.id ? undefined : item.id;
            this.PositionPanel();
            return;
        }
        this.Send(ScriptUiMessageType.SELECT, item.id);
    }

    protected PositionPanel(): void {
        const strip = this.options?.nativeElement;
        if (!strip || !this.frame) { return; }
        const index = this.toolbar_options().findIndex(item => item.pressed && item.id === this.panel_id);
        const button = strip.querySelectorAll('button')[index];
        const center = button && button.offsetLeft + button.offsetWidth / 2 - strip.scrollLeft;
        if (!button || center < 0 || center > strip.clientWidth) {
            this.Send(ScriptUiMessageType.POSITION_PANEL);
            return;
        }
        const frame = this.frame.getBoundingClientRect();
        const bounds = strip.getBoundingClientRect();
        this.frame.contentWindow?.postMessage({
            channel: this.channel, type: ScriptUiMessageType.POSITION_PANEL, id: this.panel_id,
            left: bounds.left - frame.left + center, top: Math.max(8, bounds.bottom - frame.top + 12),
        }, '*');
    }

    protected ScrollOptions(event: WheelEvent): void {
        const strip = event.currentTarget as HTMLElement;
        if (event.ctrlKey || event.deltaX || strip.scrollWidth <= strip.clientWidth) { return; }
        event.preventDefault();
        strip.scrollLeft += event.deltaY;
    }

    protected TogglePlayback(): void {
        if (this.is_loading() || this.error()) { return; }
        const is_running = !this.is_running();
        this.Send(is_running ? ScriptUiMessageType.PLAY : ScriptUiMessageType.PAUSE);
        this.is_running.set(is_running);
    }

    protected Restart(): void {
        this.revision.update(value => value + 1);
    }

    ngAfterViewInit(): void {
        this.panel_resize.observe(this.frame_host.nativeElement);
        this.is_view_ready.set(true);
    }

    ngOnDestroy(): void {
        this.generation++;
        this.panel_resize.disconnect();
        window.removeEventListener('message', this.on_message);
    }
}
