import type { TimelineData } from './type';

/** 实体和事件使用稳定标识，允许多个事件发生在同一时间。 */
export function ValidateTimelineData(data: TimelineData): string[] {
    const errors: string[] = [];
    const entities = new Set<string>();
    for (const entity of data.entities) {
        if (entities.has(entity.id)) { errors.push(`时间线实体 ID 重复：${entity.id}`); }
        entities.add(entity.id);
        const events = new Set<string>();
        for (const event of entity.events) {
            if (events.has(event.id)) { errors.push(`时间线实体 ${entity.id} 的事件 ID 重复：${event.id}`); }
            events.add(event.id);
        }
    }
    return errors;
}
