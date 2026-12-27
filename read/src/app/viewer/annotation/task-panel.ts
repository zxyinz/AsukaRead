import { Component, computed, inject, input, output, signal } from '@angular/core';
import type { Article } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { PluginRendererComponent } from '../../plugin/plugin-renderer';
import { PluginRegistry } from '../../plugin/registry';
import { UiText } from '../settings/ui-text';
import { IconComponent } from '../ui/icon';

@Component({
    selector: 'task-panel',
    imports: [IconComponent, PluginRendererComponent],
    templateUrl: './task-panel.html',
    styleUrl: './task-panel.scss',
})
export class TaskPanelComponent {
    private readonly articles = inject(ArticleSession);
    protected readonly registry = inject(PluginRegistry);
    protected readonly ui = UiText;
    protected readonly copy_notice = signal('');
    private readonly selection = signal<{ article_id: string; task_id: number } | undefined>(undefined);
    private readonly annotation = computed(() => this.articles.annotation_data().get(this.article().id));
    protected readonly tasks = computed(() => Object.values(this.annotation()?.tasks ?? {})
        .sort((left, right) => left.id - right.id));
    protected readonly selected_task = computed(() => {
        const selection = this.selection();
        const tasks = this.tasks();
        if (selection?.article_id === this.article().id) {
            return tasks.find(task => task.id === selection.task_id) ?? tasks[0];
        }
        return tasks[0];
    });

    readonly article = input.required<Article>();
    readonly closed = output<void>();

    protected SelectTask(task_id: number, button: HTMLButtonElement): void {
        this.selection.set({ article_id: this.article().id, task_id });
        button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    protected async CopyTasks(): Promise<void> {
        const annotation = this.annotation();
        this.copy_notice.set('');
        try {
            await navigator.clipboard.writeText(JSON.stringify({
                tasks: annotation?.tasks ?? {}, next_task_id: annotation?.next_task_id ?? 1,
            }, null, 2));
            this.copy_notice.set('任务已复制。');
        } catch {
            this.copy_notice.set('无法复制任务。');
        }
    }
}
