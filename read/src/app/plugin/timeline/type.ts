export interface TimelineChange {
    property: string;
    value: string;
}

export interface TimelineEvent {
    id: string;
    /** 用于排序；公元前年份可使用负数。 */
    time: number;
    time_label: string;
    title: string;
    description?: string;
    changes?: TimelineChange[];
}

export interface TimelineEntity {
    id: string;
    name: string;
    type?: string;
    description?: string;
    branch_from?: string;
    merge_into?: string;
    events: TimelineEvent[];
}

export interface TimelineData {
    title: string;
    description?: string;
    time_unit?: string;
    entities: TimelineEntity[];
}
