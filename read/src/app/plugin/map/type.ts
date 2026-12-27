export interface MapCoordinate {
    lat: number;
    lng: number;
}

export interface MapLocation {
    id: string;
    label: string;
    icon?: string;
    position: MapCoordinate;
    description?: string;
}

export interface MapPath {
    id: string;
    label?: string;
    points: MapCoordinate[];
    color?: string;
}

export interface MapData {
    title: string;
    center: MapCoordinate;
    zoom: number;
    locations: MapLocation[];
    paths?: MapPath[];
}
