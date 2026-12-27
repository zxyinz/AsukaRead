import type { MapData } from './type';

/** 地点和路径各自使用唯一标识。 */
export function ValidateMapData(data: MapData): string[] {
    const errors: string[] = [];
    const locations = new Set<string>();
    const paths = new Set<string>();
    for (const location of data.locations) {
        if (locations.has(location.id)) { errors.push(`地图地点 ID 重复：${location.id}`); }
        locations.add(location.id);
    }
    for (const path of data.paths ?? []) {
        if (paths.has(path.id)) { errors.push(`地图路径 ID 重复：${path.id}`); }
        paths.add(path.id);
    }
    return errors;
}
