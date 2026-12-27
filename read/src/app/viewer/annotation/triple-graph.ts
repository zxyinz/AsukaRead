import { Component, computed, effect, input, output, signal } from '@angular/core';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force';
import type { Triple } from '../../annotation/schema/schema';
import { TripleKey } from '../../annotation/facts';
import { UiText } from '../settings/ui-text';

interface TripleGraphEntity {
    subject: string;
    name: string;
    type: string;
    properties: [string, Triple[]][];
}

interface GraphNode extends SimulationNodeDatum {
    key: string;
    subject: string;
    name: string;
    type: string;
    is_entity: boolean;
    width: number;
    height: number;
    x: number;
    y: number;
}

interface GraphEdge {
    key: string;
    source: GraphNode;
    target: GraphNode;
    predicate: string;
    path: string;
    label_x: number;
    label_y: number;
}

interface GraphBounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface GraphData extends GraphBounds {
    nodes: GraphNode[];
    edges: GraphEdge[];
}

/** 默认布局预先计算位置，物理布局持续运行同一组力。 */
function CreateSimulation(nodes: GraphNode[], edges: GraphEdge[]): Simulation<GraphNode, GraphEdge> {
    return forceSimulation(nodes)
        .force('link', forceLink<GraphNode, GraphEdge>(edges).distance(edge => 190 + (edge.source.height + edge.target.height) / 2))
        .force('charge', forceManyBody().strength(-380))
        .force('collide', forceCollide<GraphNode>(node => Math.hypot(node.width, node.height) / 2 + 24))
        .force('x', forceX(0).strength(0.025))
        .force('y', forceY(0).strength(0.025))
        .stop();
}

/** 节点移动后同步更新连线、标签和画布范围。 */
function ReadGraphGeometry(values: GraphNode[], edges: GraphEdge[]): GraphData {
    const pairs = new Map<string, GraphEdge[]>();
    for (const edge of edges) {
        const key = JSON.stringify([edge.source.key, edge.target.key].sort());
        const group = pairs.get(key) ?? [];
        group.push(edge);
        pairs.set(key, group);
    }
    for (const group of pairs.values()) {
        for (let index = 0; index < group.length; index++) {
            const edge = group[index];
            const { source, target } = edge;
            if (source === target) {
                const loop = 60 + index * 32;
                edge.path = `M ${source.x - 10} ${source.y - 10} C ${source.x - loop * 3} ${source.y - loop * 2}, ${source.x + loop * 3} ${source.y - loop * 2}, ${source.x + 10} ${source.y - 10}`;
                edge.label_x = source.x;
                edge.label_y = source.y - loop * 1.5;
                continue;
            }
            const dx = target.x - source.x;
            const dy = target.y - source.y;
            const distance = Math.hypot(dx, dy);
            const direction = source.key < target.key ? 1 : -1;
            const bend = (index - (group.length - 1) / 2) * 44 * direction;
            const control_x = (source.x + target.x) / 2 - dy / distance * bend;
            const control_y = (source.y + target.y) / 2 + dx / distance * bend;
            const start = NodeBoundary(source, control_x, control_y);
            const end = NodeBoundary(target, control_x, control_y);
            edge.path = `M ${start.x} ${start.y} Q ${control_x} ${control_y}, ${end.x} ${end.y}`;
            edge.label_x = (source.x + target.x) / 2 - dy / distance * bend / 2;
            edge.label_y = (source.y + target.y) / 2 + dx / distance * bend / 2;
        }
    }
    const left = Math.min(0, ...values.map(node => node.x - node.width / 2)) - 120;
    const right = Math.max(0, ...values.map(node => node.x + node.width / 2)) + 120;
    const top = Math.min(0, ...values.map(node => node.y - node.height / 2)) - 180;
    const bottom = Math.max(0, ...values.map(node => node.y + node.height)) + 80;
    return { nodes: values, edges, x: (left + right) / 2, y: (top + bottom) / 2,
        width: right - left, height: bottom - top };
}

/** 计算完整文字换行所需的节点高度。 */
function NodeHeight(text: string): number {
    let lines = 1;
    let width = 0;
    for (const character of text) {
        if (character === '\n') {
            lines++;
            width = 0;
            continue;
        }
        width += character.codePointAt(0)! > 255 ? 12 : 7.3;
        if (width > 174) {
            lines++;
            width = character.codePointAt(0)! > 255 ? 12 : 7.3;
        }
    }
    return lines * 18 + 20;
}

/** 让连线停在节点边缘，保留箭头空间。 */
function NodeBoundary(node: GraphNode, x: number, y: number) {
    const dx = x - node.x;
    const dy = y - node.y;
    const factor = ((node.is_entity ? 12 : 7) + 3) / Math.hypot(dx, dy);
    return { x: node.x + dx * factor, y: node.y + dy * factor };
}

@Component({
    selector: 'triple-graph',
    templateUrl: './triple-graph.html',
    styleUrl: './triple-graph.scss',
})
export class TripleGraphComponent {
    readonly entities = input.required<readonly TripleGraphEntity[]>();
    readonly selectable = input(false);
    readonly entity_selected = output<string>();

    protected readonly is_physics_enabled = signal(false);
    private readonly physics_graph = signal<GraphData | undefined>(undefined);
    private readonly fitted_bounds = signal<GraphBounds | undefined>(undefined);
    private simulation?: Simulation<GraphNode, GraphEdge>;
    private node_drag?: { pointer_id: number; node: GraphNode };
    private pointer_node?: { pointer_id: number; subject: string; x: number; y: number; has_moved: boolean };
    private readonly scale = signal(1);
    private readonly center = signal({ x: 0, y: 0 });
    private drag?: { pointer_id: number; x: number; y: number; center_x: number; center_y: number; ratio_x: number; ratio_y: number };

    protected readonly ui = UiText;
    private readonly default_graph = computed(() => {
        const nodes = new Map<string, GraphNode>();
        const names = new Map<string, GraphNode>();
        for (const entity of this.entities()) {
            const node: GraphNode = { key: JSON.stringify(['entity', entity.subject]), subject: entity.subject, name: entity.name,
                type: entity.type, is_entity: true, width: 200, height: NodeHeight(entity.name) + 24 + (entity.type ? 18 : 0), x: 0, y: 0 };
            nodes.set(node.key, node);
            names.set(entity.subject, node);
            names.set(entity.name, node);
        }
        const edges: GraphEdge[] = [];
        for (const entity of this.entities()) {
            const source = names.get(entity.subject)!;
            for (const [predicate, triples] of entity.properties) {
                for (const triple of triples) {
                    const key = TripleKey(triple);
                    let target = names.get(triple.object);
                    if (!target) {
                        target = { key, subject: entity.subject, name: triple.object, type: '', is_entity: false,
                            width: 200, height: NodeHeight(triple.object) + 24, x: 0, y: 0 };
                        nodes.set(key, target);
                    }
                    edges.push({ key, source, target, predicate, path: '', label_x: 0, label_y: 0 });
                }
            }
        }
        const values = [...nodes.values()];
        const simulation = CreateSimulation(values, edges);
        simulation.tick(160);
        return ReadGraphGeometry(values, edges);
    });
    protected readonly graph = computed(() => this.is_physics_enabled()
        ? this.physics_graph() ?? this.default_graph() : this.default_graph());
    protected readonly view_box = computed(() => {
        const graph = this.fitted_bounds() ?? this.default_graph();
        const center = this.center();
        const width = graph.width / this.scale();
        const height = graph.height / this.scale();
        return `${graph.x + center.x - width / 2} ${graph.y + center.y - height / 2} ${width} ${height}`;
    });

    constructor() {
        effect(on_cleanup => {
            const graph = this.default_graph();
            const is_enabled = this.is_physics_enabled();
            this.pointer_node = undefined;
            this.drag = undefined;
            this.fitted_bounds.set(undefined);
            this.physics_graph.set(undefined);
            if (!is_enabled || !graph.nodes.length) { return; }
            const nodes = graph.nodes.map(node => ({ ...node, vx: 0, vy: 0 }));
            const node_map = new Map(nodes.map(node => [node.key, node]));
            const edges = graph.edges.map(edge => ({ ...edge,
                source: node_map.get(edge.source.key)!, target: node_map.get(edge.target.key)! }));
            const simulation = CreateSimulation(nodes, edges);
            this.simulation = simulation;
            this.physics_graph.set(ReadGraphGeometry(nodes, edges));
            simulation.alpha(0.8).on('tick', () => this.physics_graph.set(ReadGraphGeometry(nodes, edges))).restart();
            on_cleanup(() => {
                simulation.stop();
                this.simulation = undefined;
                this.node_drag = undefined;
            });
        });
    }

    protected TogglePhysics(): void {
        this.is_physics_enabled.update(is_enabled => !is_enabled);
        this.scale.set(1);
        this.center.set({ x: 0, y: 0 });
    }

    protected Zoom(factor: number): void {
        this.scale.update(scale => Math.max(0.25, scale * factor));
    }

    protected Fit(): void {
        const graph = this.graph();
        this.fitted_bounds.set({ x: graph.x, y: graph.y, width: graph.width, height: graph.height });
        this.scale.set(1);
        this.center.set({ x: 0, y: 0 });
    }

    protected Wheel(event: WheelEvent): void {
        event.preventDefault();
        this.Zoom(Math.exp(-event.deltaY * 0.002));
    }

    protected BeginDrag(event: PointerEvent): void {
        if (event.button !== 0) { return; }
        const canvas = event.currentTarget as SVGSVGElement;
        const transform = canvas.getScreenCTM()!;
        const center = this.center();
        canvas.setPointerCapture(event.pointerId);
        this.drag = { pointer_id: event.pointerId, x: event.clientX, y: event.clientY,
            center_x: center.x, center_y: center.y, ratio_x: 1 / transform.a, ratio_y: 1 / transform.d };
    }

    protected SelectNode(node: GraphNode): void {
        if (this.selectable()) { this.entity_selected.emit(node.subject); }
    }

    protected BeginNodeInteraction(event: PointerEvent, node: GraphNode): void {
        if (event.button !== 0) { return; }
        if (this.selectable()) {
            this.pointer_node = { pointer_id: event.pointerId, subject: node.subject,
                x: event.clientX, y: event.clientY, has_moved: false };
        }
        if (!this.is_physics_enabled()) { return; }
        event.preventDefault();
        event.stopPropagation();
        const canvas = (event.currentTarget as SVGGElement).ownerSVGElement!;
        canvas.setPointerCapture(event.pointerId);
        node.fx = node.x;
        node.fy = node.y;
        this.node_drag = { pointer_id: event.pointerId, node };
        this.simulation?.alphaTarget(0.25).restart();
    }

    protected Drag(event: PointerEvent): void {
        if (this.pointer_node?.pointer_id === event.pointerId
            && Math.hypot(event.clientX - this.pointer_node.x, event.clientY - this.pointer_node.y) > 4) {
            this.pointer_node.has_moved = true;
        }
        if (this.node_drag?.pointer_id === event.pointerId) {
            const canvas = event.currentTarget as SVGSVGElement;
            const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(canvas.getScreenCTM()!.inverse());
            this.node_drag.node.fx = point.x;
            this.node_drag.node.fy = point.y;
            return;
        }
        const drag = this.drag;
        if (drag?.pointer_id !== event.pointerId) { return; }
        this.center.set({ x: drag.center_x - (event.clientX - drag.x) * drag.ratio_x,
            y: drag.center_y - (event.clientY - drag.y) * drag.ratio_y });
    }

    protected EndDrag(event: PointerEvent): void {
        if (this.pointer_node?.pointer_id === event.pointerId) {
            if (event.type === 'pointerup' && !this.pointer_node.has_moved) {
                this.entity_selected.emit(this.pointer_node.subject);
            }
            this.pointer_node = undefined;
        }
        if (this.node_drag?.pointer_id === event.pointerId) {
            this.node_drag.node.fx = null;
            this.node_drag.node.fy = null;
            this.node_drag = undefined;
            this.simulation?.alphaTarget(0);
        }
        if (this.drag?.pointer_id === event.pointerId) { this.drag = undefined; }
    }
}
