import { JsonPipe } from '@angular/common';
import { UiText } from '../settings/ui-text';
import { afterNextRender, Component, Directive, ElementRef, EventEmitter, inject, Injector, Input, Output, type AfterRenderRef, type OnChanges, type OnDestroy, type SimpleChanges } from '@angular/core';
import { IconComponent } from '../ui/icon';
import { AnnotationSession } from '../../annotation/annotation-session';
import { annotation_configs } from '../../annotation/annotation-config';
import { CommonEntityType, entity_fields } from '../../annotation/schema/common';
import { GeneralEntityType } from '../../annotation/schema/general';
import { NovelEntityType } from '../../annotation/schema/novel';
import { PaperEntityType } from '../../annotation/schema/paper';
import { TextbookEntityType } from '../../annotation/schema/textbook';
import type { EntityType } from '../../annotation/schema/schema';
import { type AnnotationLocation, type TextPosition } from '../../annotation/type/types';

export const annotation_icons: Record<EntityType, string> = {
    [CommonEntityType.ARTICLE]: 'article',
    [CommonEntityType.CONCEPT]: 'lightbulb',
    [CommonEntityType.METHOD]: 'account_tree',
    [CommonEntityType.ENTITY]: 'category',
    [CommonEntityType.PERSON]: 'person',
    [CommonEntityType.GROUP]: 'groups',
    [CommonEntityType.ORGANIZATION]: 'business',
    [CommonEntityType.PLACE]: 'place',
    [CommonEntityType.EVENT]: 'event',
    [CommonEntityType.ITEM]: 'inventory_2',
    [CommonEntityType.SKILL]: 'auto_awesome',
    [GeneralEntityType.KNOWLEDGE]: 'school',
    [GeneralEntityType.INSIGHT]: 'fact_check',
    [NovelEntityType.SCENE]: 'landscape',
    [NovelEntityType.RULE]: 'public',
    [PaperEntityType.RESEARCH_WORK]: 'article',
    [PaperEntityType.RESEARCH_PROBLEM]: 'help_outline',
    [PaperEntityType.EVALUATION]: 'science',
    [PaperEntityType.RESEARCH_CONCLUSION]: 'fact_check',
    [TextbookEntityType.MATERIAL]: 'description',
    [TextbookEntityType.EXAMPLE]: 'menu_book',
    [TextbookEntityType.EXERCISE]: 'edit_note',
};

/** 在已有批注上播放更新动画，保留原来的来源按钮。 */
@Directive({ selector: '[annotationMotion]' })
export class AnnotationMotionDirective implements OnChanges, OnDestroy {
    @Input({ required: true }) annotationMotion = '';
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private render?: AfterRenderRef;
    private readonly animations = new Set<Animation>();

    private Play(element: HTMLElement, frames: Keyframe[]): void {
        const animation = element.animate(frames, { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
        this.animations.add(animation);
        animation.onfinish = () => this.animations.delete(animation);
    }

    private Cancel(): void {
        this.render?.destroy();
        this.render = undefined;
        for (const animation of this.animations) { animation.cancel(); }
        this.animations.clear();
    }

    ngOnChanges(changes: SimpleChanges): void {
        const change = changes['annotationMotion'];
        if (!change || change.firstChange) { return; }
        const card = this.element.nativeElement;
        const previous_height = card.getBoundingClientRect().height;
        this.Cancel();
        this.render = afterNextRender(() => {
            this.render = undefined;
            if (!card.animate || card.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { return; }
            const height = card.getBoundingClientRect().height;
            if (!height) { return; }
            const body = card.querySelector<HTMLElement>('.annotation-card-body');
            if (body?.animate) {
                this.Play(body, [{ opacity: 0.35, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }]);
            }
            if (previous_height && Math.abs(previous_height - height) > 0.5) {
                this.Play(card, [{ height: `${previous_height}px`, overflow: 'hidden' }, { height: `${height}px`, overflow: 'hidden' }]);
            }
        }, { injector: this.injector });
    }

    ngOnDestroy(): void { this.Cancel(); }
}

@Component({
    selector: 'annotation-panel',
    imports: [IconComponent, AnnotationMotionDirective, JsonPipe],
    templateUrl: './annotation-panel.html',
    styleUrl: './annotation-panel.scss',
})
export class AnnotationPanelComponent {
    protected readonly ui = UiText;
    protected readonly PropertyEntries = Object.entries;
    protected readonly description_predicate = entity_fields.description;
    @Input() entityType: EntityType = CommonEntityType.PERSON;
    @Input() readingPosition?: TextPosition;
    @Input() chapterId?: string;
    @Output() readonly locationSelected = new EventEmitter<AnnotationLocation>();
    @Output() readonly closed = new EventEmitter<void>();

    protected readonly annotations = inject(AnnotationSession);
    protected get annotation_label(): string { return UiText(this.entityType); }
    protected get panel_state() {
        return this.annotations.Status(this.entityType);
    }
    protected get document_label(): string {
        const type = this.annotations.document_type();
        return type ? UiText(annotation_configs[type].label) : '';
    }
    protected get visible_annotations() {
        return this.annotations.Visible(this.entityType, this.readingPosition, this.chapterId);
    }
}
