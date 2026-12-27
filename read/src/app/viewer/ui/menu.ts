export enum MenuItemType {
    BUTTON = "BUTTON",
    DIVIDER = "DIVIDER",
}

export interface MenuItemAvatar {
    name: string;
    source?: string;
    color?: string;
    text_color?: string;
}

export class MenuItem {
    id: string = "";
    type: MenuItemType = MenuItemType.BUTTON

    icon: string = "";
    avatar?: MenuItemAvatar;

    name: string = "";
    subtitle: string = "";
    badge?: string | number;
    tooltip?: string;
    disabled?: boolean;
    /** Actions such as Refresh should not replace the current navigation selection. */
    selectable?: boolean;

    sub_items: MenuItem[] = [];

    callback = () => { }
}
