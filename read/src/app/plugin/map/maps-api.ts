import { signal } from '@angular/core';
import { Failure, Success, type Result } from '../../common/result';
import type { MapCoordinate } from './type';

export interface GoogleEventListener {
    remove(): void;
}

export enum GoogleMapType {
    ROADMAP = 'roadmap',
    SATELLITE = 'satellite',
    TERRAIN = 'terrain',
}

export interface GoogleMap {
    setCenter(center: MapCoordinate): void;
    getZoom(): number | undefined;
    setZoom(zoom: number): void;
    setMapTypeId(map_type: GoogleMapType): void;
}

export interface GoogleMarker {
    map: GoogleMap | null;
    addListener(event: string, callback: () => void): GoogleEventListener;
}

export interface GooglePolyline {
    setMap(map: GoogleMap | null): void;
}

export interface MapLibraries {
    Map: new (element: HTMLElement, options: {
        center: MapCoordinate; zoom: number; mapId: string; gestureHandling: string;
        disableDefaultUI: boolean; mapTypeId: GoogleMapType
    }) => GoogleMap;
    Polyline: new (options: { map: GoogleMap; path: MapCoordinate[]; strokeColor: string; strokeOpacity: number; strokeWeight: number }) => GooglePolyline;
    AdvancedMarkerElement: new (options: { map: GoogleMap; position: MapCoordinate; title: string; content: HTMLElement }) => GoogleMarker;
}

interface GoogleMapsWindow extends Window {
    google?: { maps: { importLibrary(name: string): Promise<Record<string, unknown>> } };
    __asuka_read_google_maps_loaded?: () => void;
    gm_authFailure?: () => void;
}

const maps_window = window as GoogleMapsWindow;
const auth_failure = '地图验证失败，请检查密钥、网页来源限制和 Google Cloud API 配置；刷新页面后需重新输入密钥。';
let requested_key: string | undefined;
let loaded_libraries: Promise<Result<MapLibraries>> | undefined;
let pending_failure: ((result: Result<void>) => void) | undefined;
export const google_maps_error = signal('');

function AuthFailed(): void {
    google_maps_error.set(auth_failure);
    pending_failure?.(Failure(auth_failure));
}

/** 一个页面只加载一份 SDK，多个地图实例共用库和鉴权状态。 */
export function LoadGoogleMaps(api_key: string): Promise<Result<MapLibraries>> {
    if (requested_key && requested_key !== api_key) {
        return Promise.resolve(Failure('地图密钥已变更，请刷新页面后重新输入密钥。'));
    }
    if (google_maps_error()) { return Promise.resolve(Failure(google_maps_error())); }
    if (loaded_libraries) { return loaded_libraries; }
    requested_key = api_key;
    google_maps_error.set('');
    maps_window.gm_authFailure = AuthFailed;
    loaded_libraries = LoadLibraries(api_key);
    return loaded_libraries;
}

async function LoadLibraries(api_key: string): Promise<Result<MapLibraries>> {
    const script_result = await LoadScript(api_key);
    if (!script_result.ok) { return script_result; }
    try {
        const [maps, marker] = await Promise.all([
            maps_window.google!.maps.importLibrary('maps'),
            maps_window.google!.maps.importLibrary('marker'),
        ]);
        if (google_maps_error()) { return Failure(google_maps_error()); }
        return Success({
            Map: maps['Map'], Polyline: maps['Polyline'],
            AdvancedMarkerElement: marker['AdvancedMarkerElement']
        } as MapLibraries);
    } catch {
        loaded_libraries = undefined;
        return Failure('无法初始化 Google Maps，请检查网络及地图 API 配置后重试。');
    }
}

function LoadScript(api_key: string): Promise<Result<void>> {
    if (maps_window.google?.maps.importLibrary) { return Promise.resolve(Success(undefined)); }
    return new Promise(resolve => {
        const script = document.createElement('script');
        const timer = window.setTimeout(() => CompleteScript(script, timer, resolve,
            Failure('地图加载超时，请检查网络后重试。')), 30_000);
        pending_failure = result => CompleteScript(script, timer, resolve, result);
        maps_window.__asuka_read_google_maps_loaded = () => CompleteScript(script, timer, resolve, Success(undefined));
        script.onerror = () => CompleteScript(script, timer, resolve, Failure('无法加载 Google Maps，请检查网络后重试。'));
        const query = new URLSearchParams({ key: api_key, v: 'weekly', loading: 'async', callback: '__asuka_read_google_maps_loaded' });
        script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
        script.async = true;
        document.head.append(script);
    });
}

function CompleteScript(script: HTMLScriptElement, timer: number, resolve: (result: Result<void>) => void,
    result: Result<void>): void {
    window.clearTimeout(timer);
    script.onerror = null;
    pending_failure = undefined;
    delete maps_window.__asuka_read_google_maps_loaded;
    if (!result.ok) {
        script.remove();
        if (!maps_window.google?.maps.importLibrary) { requested_key = undefined; }
        loaded_libraries = undefined;
    }
    resolve(result);
}
