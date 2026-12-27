import { Component, computed, input } from '@angular/core';
import { UiText } from '../../viewer/settings/ui-text';
import type { TimelineData } from './type';

const branch_colors = ['#2563ff', '#ff7417', '#00b78a', '#9545ff', '#f02d72', '#009edb', '#e5a000', '#65ac12'];

@Component({
    selector: 'plugin-timeline',
    templateUrl: './timeline.html',
    styleUrl: './timeline.scss',
})
export class TimelineComponent {
    readonly data = input.required<TimelineData>();
    protected readonly ui = UiText;

    protected readonly rows = computed(() => {
        const entities = this.data().entities.filter(entity => entity.events.length);
        const branches = entities.filter(entity => entity.branch_from);
        const lanes = entities.map((entity, index) => {
            const side = branches.indexOf(entity);
            const distance = 22 * (Math.floor(side / 2) + 1) / Math.max(1, Math.ceil(branches.length / 2));
            const x = side < 0 ? 30 : 30 + (side % 2 === 0 ? -distance : distance);
            return { entity, x, color: branch_colors[index % branch_colors.length] };
        });
        const events = lanes.flatMap(lane => lane.entity.events.map(event => ({
            ...lane, event, key: JSON.stringify([lane.entity.id, event.id]),
        }))).sort((a, b) => a.event.time - b.event.time);

        const owners = events.map(item => item.entity.id);
        const tracks = lanes.filter(lane => lane.entity.branch_from).map(lane => {
            const from = lanes.find(item => item.entity.id === lane.entity.branch_from);
            const into = lanes.find(item => item.entity.id === lane.entity.merge_into);
            const first = owners.indexOf(lane.entity.id);
            return {
                ...lane, from: from?.x, into: into?.x,
                first: from ? Math.min(first, owners.lastIndexOf(from.entity.id) + 1) : first,
                last: owners.lastIndexOf(lane.entity.id),
            };
        });

        // 主线按事件延续，分支只在首末节点转弯。
        let main = events.find(item => item.x === 30);
        let right = true;
        return events.map((item, index) => {
            if (item.x === 30) {
                main = item;
                right = !right;
            }
            const lines = tracks.filter(track => track.first <= index && index <= track.last).map(track => {
                const { x, from, into } = track;
                let path = `M${x} 0 V40`;
                if (index === track.first) {
                    path = from === undefined ? `M${x} 40` : `M${from} 0 C${from} 22 ${x} 18 ${x} 40`;
                }
                if (index !== track.last) { path += ' V100'; }
                else if (into !== undefined) { path += ` C${x} 72 ${into} 68 ${into} 100`; }
                return { id: track.entity.id, color: track.color, path };
            });
            return { ...item, lines, main_color: main?.color, right: item.x === 30 ? right : item.x > 30 };
        });
    });
}
