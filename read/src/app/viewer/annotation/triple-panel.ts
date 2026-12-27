import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import type { Article } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { FactPosition, LocateReference, ReadActiveFacts } from '../../annotation/facts';
import { FactOperation, type EntityType, type SourceReference, type Triple } from '../../annotation/schema/schema';
import { entity_fields } from '../../annotation/schema/common';
import { UiText } from '../settings/ui-text';
import { IconComponent } from '../ui/icon';
import { TripleGraphComponent } from './triple-graph';
import { SectionRangeComponent } from '../ui/section-range';

@Component({
    selector: 'triple-panel',
    imports: [IconComponent, TripleGraphComponent, SectionRangeComponent],
    templateUrl: './triple-panel.html',
    styleUrl: './triple-panel.scss',
    host: { '[class.embedded-graph]': 'embedded_graph()' },
})
export class TriplePanelComponent {
    private readonly articles = inject(ArticleSession);

    readonly article = input.required<Article>();
    readonly embedded_graph = input(false);
    readonly closed = output<void>();
    readonly reference_selected = output<SourceReference>();
    protected readonly ui = UiText;
    protected readonly first_section = signal(1);
    protected readonly is_graph_enabled = signal(false);
    protected readonly copy_notice = signal('');
    protected readonly selected_type = signal<EntityType | undefined>(undefined);
    protected readonly selected_end = signal<number | undefined>(undefined);
    protected readonly selected_subject = signal<string | undefined>(undefined);
    protected readonly operation_labels: Record<FactOperation, string> = {
        [FactOperation.ADD]: '新增',
        [FactOperation.REMOVE]: '移除',
    };
    protected readonly section_count = computed(() => this.article().sections.length);
    protected readonly last_section = computed(() => this.selected_end() ?? this.section_count());
    private readonly grouped_entities = computed(() => {
        const article = this.article();
        const data = this.articles.annotation_data().get(article.id);
        const first = this.first_section();
        const last = this.last_section();
        const endpoint = article.sections[last - 1];
        const triples = data && endpoint ? ReadActiveFacts(data.graph, article.sections,
            { section_id: endpoint.id, offset: endpoint.content.length }) : [];
        const entities = new Map<string, Map<string, Triple[]>>();
        const entity_types = new Map<string, string>();
        const entity_names = new Map<string, string>();
        for (let index = triples.length - 1; index >= 0; index--) {
            const triple = triples[index];
            const section_number = FactPosition(triple, article.sections).section_index + 1;
            if (triple.predicate === entity_fields.type) {
                entity_types.set(triple.subject, triple.object);
            }
            if (triple.predicate === entity_fields.name) {
                entity_names.set(triple.subject, triple.object);
            }
            const is_in_range = section_number >= first && section_number <= last;
            if (!is_in_range) { continue; }
            const properties = entities.get(triple.subject) ?? new Map<string, Triple[]>([[entity_fields.description, []]]);
            const is_identity = triple.predicate === entity_fields.type || triple.predicate === entity_fields.name;
            if (!is_identity) {
                const values = properties.get(triple.predicate) ?? [];
                values.push(triple);
                properties.set(triple.predicate, values);
            }
            entities.set(triple.subject, properties);
        }
        return [...entities].map(([subject, properties]) => ({
            subject, name: entity_names.get(subject) ?? subject, type: entity_types.get(subject) ?? '',
            properties: [...properties].filter(([, values]) => values.length > 0),
        }));
    });
    protected readonly type_options = computed(() => {
        const triples = this.articles.annotation_data().get(this.article().id)?.graph.triples ?? [];
        const types = new Set<EntityType>();
        for (const triple of triples) {
            const is_entity_type = triple.predicate === entity_fields.type && triple.metadata.op !== FactOperation.REMOVE;
            if (is_entity_type) { types.add(triple.object as EntityType); }
        }
        return [...types];
    });
    protected readonly entities = computed(() => {
        const entities = this.grouped_entities();
        const selected_type = this.selected_type();
        return selected_type ? entities.filter(entity => entity.type === selected_type) : entities;
    });
    protected readonly all_triples = computed(() =>
        this.articles.annotation_data().get(this.article().id)?.graph.triples ?? []);
    protected readonly selected_entity = computed(() => this.entities().find(entity => entity.subject === this.selected_subject()));
    protected readonly description_predicate = entity_fields.description;

    constructor() {
        effect(() => {
            this.article();
            this.first_section.set(1);
            this.selected_end.set(undefined);
            this.selected_type.set(undefined);
            this.selected_subject.set(undefined);
        });
    }

    protected FollowFact(triple: Triple): void {
        const reference = triple.metadata.ref.find(reference => LocateReference(reference, this.article().sections));
        if (reference) { this.reference_selected.emit(reference); }
    }

    protected async CopyTriples(): Promise<void> {
        this.copy_notice.set('');
        try {
            await navigator.clipboard.writeText(JSON.stringify(this.all_triples(), null, 2));
            this.copy_notice.set('三元组已复制。');
        } catch {
            this.copy_notice.set('无法复制三元组。');
        }
    }
}
