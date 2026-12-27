export class ColorCluster {
    theme: string = "";
    base: string = "";
    light: string = "";
    dark: string = "";
}

export const color_cluster: Record<string, ColorCluster> = {
    red: {
        theme: "red",
        base: "#E74C3C",
        light: "#FDEDEC",
        dark: "#B03A2E",
    },
    green: {
        theme: "green",
        base: "#229954",
        light: "#E9F7EF",
        dark: "#145A32",
    },
    blue: {
        theme: "blue",
        base: "#2471A3",
        light: "#EAF2F8",
        dark: "#154360",
    },
    purple: {
        theme: "purple",
        base: "#8E44AD",
        light: "#F5EEF8",
        dark: "#5B2C6F",
    },
    yellow: {
        theme: "yellow",
        base: "#F1C40F",
        light: "#FEF9E7",
        dark: "#F39C12",
    },
    "red-light": {
        theme: "red-light",
        base: "#F1948A",
        light: "#FEF5F4",
        dark: "#CD6155",
    },
    "green-light": {
        theme: "green-light",
        base: "#52BE80",
        light: "#F4FBF6",
        dark: "#1D8348",
    },
    "blue-light": {
        theme: "blue-light",
        base: "#5DADE2",
        light: "#F4F9FD",
        dark: "#2E86C1",
    },
    "purple-light": {
        theme: "purple-light",
        base: "#C39BD3",
        light: "#FAF5FB",
        dark: "#8E44AD",
    },
    "yellow-light": {
        theme: "yellow-light",
        base: "#F7DC6F",
        light: "#FFFBEF",
        dark: "#D4AC0D",
    },
    "gray-light": {
        theme: "gray-light",
        base: "rgb(200,200,200)",
        light: "white",
        dark: "rgb(150,150,150)",
    },
    "gray-dark": {
        theme: "gray-dark",
        base: "rgb(60,60,60)",
        light: "#cccccc",
        dark: "rgb(40,40,40)"
    },
    "gray-dark-2": {
        theme: "gray-dark-2",
        base: "rgb(60,60,60)",
        light: "rgb(128,128,128)",
        dark: "rgb(40,40,40)"
    },
    gray: {
        theme: "gray",
        base: "#62748E",
        light: "#EAECEE",
        dark: "#212F3D",
    },
    default: {
        theme: "default",
        base: "black",
        light: "transparent",
        dark: "black",
    },
};

export type ColorTheme = 'default'
    | 'gray' | 'gray-light' | 'gray-dark' | 'gray-dark-2'
    | 'red' | 'red-light'
    | 'green' | 'green-light'
    | 'blue' | 'blue-light'
    | 'yellow' | 'yellow-light'
    | 'purple' | 'purple-light';

export function GetColorTable(theme: ColorTheme): ColorCluster {
    return color_cluster[theme] ?? color_cluster["default"];
}
