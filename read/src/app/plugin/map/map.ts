import { AfterViewInit, Component, computed, effect, ElementRef, inject, input, OnDestroy, Renderer2, signal, ViewChild } from '@angular/core';
import { UiText } from '../../viewer/settings/ui-text';
import { MapSettings } from '../../server/maps/map-settings';
import { plugin_card_styles } from '../card-styles';
import { IconComponent } from '../../viewer/ui/icon';
import { GoogleMapType, google_maps_error, LoadGoogleMaps, type GoogleEventListener, type GoogleMap, type GoogleMarker, type GooglePolyline, type MapLibraries } from './maps-api';
import type { MapData, MapLocation } from './type';

@Component({
    selector: 'plugin-map',
    imports: [IconComponent],
    templateUrl: './map.html',
    styles: [plugin_card_styles],
    styleUrl: './map.scss',
})
export class MapComponent implements AfterViewInit, OnDestroy {
    readonly data = input.required<MapData>();
    @ViewChild('canvas', { static: true }) private canvas!: ElementRef<HTMLElement>;
    private readonly settings = inject(MapSettings);
    private readonly renderer = inject(Renderer2);
    private readonly ready = signal(false);
    private readonly local_error = signal('');
    private map?: GoogleMap;
    private libraries?: MapLibraries;
    private markers: GoogleMarker[] = [];
    private paths: GooglePolyline[] = [];
    private listeners: GoogleEventListener[] = [];
    private map_key = '';
    private generation = 0;
    private destroyed = false;

    protected readonly ui = UiText;
    protected readonly selected_id = signal<string | undefined>(undefined);
    protected readonly loading = signal(false);
    protected readonly layer_menu_open = signal(false);
    protected readonly map_type = signal(GoogleMapType.ROADMAP);
    protected readonly layers = [
        { id: GoogleMapType.ROADMAP, label: '标准地图', icon: 'map' },
        { id: GoogleMapType.SATELLITE, label: '卫星地图', icon: 'satellite_alt' },
        { id: GoogleMapType.TERRAIN, label: '地形地图', icon: 'terrain' },
    ];
    protected readonly error = computed(() => this.local_error() || google_maps_error());
    protected readonly selected_location = computed(() => this.data().locations.find(location => location.id === this.selected_id()));

    constructor() {
        effect(() => {
            const data = this.data();
            const api_key = this.settings.api_key();
            if (this.ready()) { void this.Render(data, api_key); }
        });
    }

    ngAfterViewInit(): void { this.ready.set(true); }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.generation++;
        this.ClearOverlays();
        this.map = undefined;
    }

    private ClearOverlays(): void {
        for (const listener of this.listeners) { listener.remove(); }
        for (const marker of this.markers) { marker.map = null; }
        for (const path of this.paths) { path.setMap(null); }
        this.listeners = [];
        this.markers = [];
        this.paths = [];
    }

    private CreateMarkerContent(location: MapLocation): HTMLElement {
        const content: HTMLElement = this.renderer.createElement('div');
        this.renderer.addClass(content, 'map-marker');
        const icon = this.renderer.createElement('span');
        this.renderer.addClass(icon, 'map-marker-icon');
        this.renderer.setAttribute(icon, 'aria-hidden', 'true');
        const icon_name = location.icon ?? 'location_on';
        if (icon_name === 'location_on') { this.renderer.addClass(icon, 'map-marker-pin'); }
        this.renderer.appendChild(icon, this.renderer.createText(icon_name));
        this.renderer.appendChild(content, icon);
        const label = this.renderer.createElement('span');
        this.renderer.addClass(label, 'map-marker-label');
        this.renderer.appendChild(label, this.renderer.createText(location.label));
        this.renderer.appendChild(content, label);
        return content;
    }

    private UpdateMap(data: MapData): void {
        this.ClearOverlays();
        this.map!.setCenter(data.center);
        this.map!.setZoom(data.zoom);
        for (const location of data.locations) {
            const marker = new this.libraries!.AdvancedMarkerElement({ map: this.map!,
                position: location.position, title: location.label, content: this.CreateMarkerContent(location) });
            this.markers.push(marker);
            this.listeners.push(marker.addListener('click', () => this.selected_id.set(location.id)));
        }
        for (const path of data.paths ?? []) {
            this.paths.push(new this.libraries!.Polyline({ map: this.map!, path: path.points,
                strokeColor: path.color ?? '#3972b8', strokeOpacity: 0.85, strokeWeight: 3 }));
        }
    }

    private async Render(data: MapData, api_key: string): Promise<void> {
        const generation = ++this.generation;
        this.local_error.set('');
        if (!api_key) {
            this.ClearOverlays();
            this.map = undefined;
            this.canvas.nativeElement.replaceChildren();
            this.loading.set(false);
            this.local_error.set('请在系统设置中配置 Google Maps API 密钥。');
            return;
        }
        if (this.map && this.map_key === api_key) {
            this.UpdateMap(data);
            return;
        }
        this.ClearOverlays();
        this.map = undefined;
        this.canvas.nativeElement.replaceChildren();
        this.loading.set(true);
        const result = await LoadGoogleMaps(api_key);
        if (this.destroyed || generation !== this.generation) { return; }
        this.loading.set(false);
        if (!result.ok) { this.local_error.set(result.error); return; }
        try {
            this.libraries = result.value;
            this.map = new this.libraries.Map(this.canvas.nativeElement, { center: data.center, zoom: data.zoom,
                mapId: 'DEMO_MAP_ID', gestureHandling: 'cooperative', disableDefaultUI: true,
                mapTypeId: this.map_type() });
            this.map_key = api_key;
            this.UpdateMap(data);
        } catch {
            this.local_error.set('无法显示地图，请检查地图 API 配置；刷新页面后需重新输入密钥。');
        }
    }

    protected Zoom(change: number): void {
        if (!this.map) { return; }
        const zoom = this.map.getZoom() ?? this.data().zoom;
        this.map.setZoom(Math.max(0, Math.min(22, zoom + change)));
    }

    protected ResetView(): void {
        this.map?.setCenter(this.data().center);
        this.map?.setZoom(this.data().zoom);
        this.selected_id.set(undefined);
        this.layer_menu_open.set(false);
    }

    protected SelectLayer(map_type: GoogleMapType): void {
        this.map_type.set(map_type);
        this.map?.setMapTypeId(map_type);
        this.layer_menu_open.set(false);
    }

    protected Retry(): void { void this.Render(this.data(), this.settings.api_key()); }
}
