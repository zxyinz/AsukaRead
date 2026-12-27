import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, input, output, ViewChild, type AfterViewChecked, type OnDestroy, type OutputRef, type OutputRefSubscription } from '@angular/core';
import { ArticleSession } from '../article/article-session';
import { PluginRegistry } from './registry';
import { PluginName } from './type';
import type { QuestionEvaluation } from '../question/type';
import type { SourceReference } from '../annotation/schema/schema';

interface PluginView {
    submitted?: OutputRef<unknown>;
    reference_selected?: OutputRef<SourceReference>;
}

@Component({
    selector: 'plugin-renderer',
    imports: [NgComponentOutlet],
    template: `@if (view(); as block) {
        <ng-container *ngComponentOutlet="block.component; inputs: block.inputs" />
    }`,
})
export class PluginRendererComponent implements AfterViewChecked, OnDestroy {
    private readonly registry = inject(PluginRegistry);
    private readonly articles = inject(ArticleSession);
    @ViewChild(NgComponentOutlet) private outlet?: NgComponentOutlet<PluginView>;
    private active_component?: PluginView | null;
    private submission_subscription?: OutputRefSubscription;
    private reference_subscription?: OutputRefSubscription;
    readonly task_id = input.required<number>();
    readonly article_id = input<string>();
    readonly form_id = input<string>();
    readonly evaluation = input<QuestionEvaluation>();
    readonly show_feedback = input(false);
    readonly submitted = output<unknown>();
    readonly reference_selected = output<SourceReference>();

    protected readonly view = computed(() => {
        const article_id = this.article_id() ?? this.articles.article().id;
        const task = this.articles.annotation_data().get(article_id)?.tasks[this.task_id()];
        const data = task?.data;
        const component = task && this.registry.plugins().get(task.plugin_name)?.component;
        const can_render = component && data !== undefined;
        const form_id = this.form_id();
        return can_render ? { component, inputs: {
            data, ...(form_id ? { form_id } : {}),
            ...(task.plugin_name === PluginName.QUESTIONNAIRE ? {
                article: this.articles.articles().find(article => article.id === article_id),
                initial_answers: task.answers, evaluation: this.evaluation(), show_feedback: this.show_feedback(),
            } : {}),
        } } : undefined;
    });

    ngAfterViewChecked(): void {
        const component = this.outlet?.componentInstance;
        if (component === this.active_component) { return; }
        this.submission_subscription?.unsubscribe();
        this.reference_subscription?.unsubscribe();
        this.active_component = component;
        this.submission_subscription = component?.submitted?.subscribe(value => this.submitted.emit(value));
        this.reference_subscription = component?.reference_selected?.subscribe(reference => this.reference_selected.emit(reference));
    }

    ngOnDestroy(): void {
        this.submission_subscription?.unsubscribe();
        this.reference_subscription?.unsubscribe();
    }
}
