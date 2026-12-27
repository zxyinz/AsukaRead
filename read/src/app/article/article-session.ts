import { computed, Injectable, signal, type OnDestroy } from '@angular/core';
import { ParseEpub } from './epub/parser';
import { ParsePdf } from './pdf/parser';
import { max_pdf_bytes } from './pdf/type';
import { BuildArticle } from './article-import';
import { PreprocessThreeKingdoms } from './three-kingdoms';
import { GenerateUUID } from '../common/uuid';
import type { Article, ArticleImage } from './article';
import { PluginName, type PluginData } from '../plugin/type';
import type { QuestionnaireData } from '../plugin/questionnaire/type';
import { ValidateQuestionnaireImages } from '../plugin/questionnaire/images';
import { ValidateQuestionnaireEvidence } from '../plugin/questionnaire/evidence';
import { ValidateMapData } from '../plugin/map/validation';
import type { MapData } from '../plugin/map/type';
import { ValidateTimelineData } from '../plugin/timeline/validation';
import type { TimelineData } from '../plugin/timeline/type';
import paper_recommendations from '../../../public/article/recommendation.json';
import type { ArticleAnnotation, ArticleRecommendation, ArticleTask } from '../annotation/type/annotation';
import { DocumentType } from '../annotation/type/document-type';
import { LocateReference } from '../annotation/facts';
import { CommonEntityType, entity_fields } from '../annotation/schema/common';
import { FactOperation, type Triple } from '../annotation/schema/schema';
import { Failure, Success, type Result } from '../common/result';
import { CreatePaperReadingTasks } from '../annotation/paper-reading-tasks';

const max_text_bytes = 10 * 1024 * 1024;
const max_text_characters = 5_000_000;
const max_epub_bytes = 50 * 1024 * 1024;
const empty_article: Article = { id: 'empty-library', name: '', format: 'text', sections: [] };
const builtin_articles = [
    { file_name: '三国演义.txt', document_type: DocumentType.NOVEL, annotation_file: '三国演义.triple.json', task_file: undefined },
    { file_name: 'Attention Is All You Need (NLP Transformer).pdf', document_type: DocumentType.PAPER, annotation_file: 'Attention Is All You Need (NLP Transformer).triple.json', task_file: 'Attention Is All You Need (NLP Transformer).task.json', recommendations: paper_recommendations },
    { file_name: '综合测试教材.pdf', document_type: DocumentType.TEXTBOOK, annotation_file: '综合测试教材.triple.json', task_file: '综合测试教材.task.json' },
];

export function ArticleFileFormat(file: { name: string; type: string }): Article['format'] | undefined {
    if (/\.epub$/iu.test(file.name)) { return 'epub'; }
    if (/\.pdf$/iu.test(file.name)) { return 'pdf'; }
    if (/\.(?:md|markdown|mdown|mkd)$/iu.test(file.name)) { return 'markdown'; }
    if (/\.(?:txt|text)$/iu.test(file.name)) { return 'text'; }
    if (file.type === 'application/epub+zip') { return 'epub'; }
    if (file.type === 'application/pdf') { return 'pdf'; }
    if (['text/markdown', 'text/x-markdown'].includes(file.type)) { return 'markdown'; }
    if (file.type === 'text/plain') { return 'text'; }
    return undefined;
}

/** Documents remain in this reader session's memory and are released on reload. */
@Injectable({ providedIn: 'root' })
export class ArticleSession implements OnDestroy {
    private readonly current_article = signal<Article>(empty_article);
    private readonly loaded_articles = signal<readonly Article[]>([]);
    private readonly stored_annotation_data = signal<ReadonlyMap<string, ArticleAnnotation>>(new Map());
    private readonly epub_urls = new Map<string, readonly string[]>();
    readonly loading_articles = signal<{ id: string; file_name: string; parsing: boolean }[]>([]);
    private readonly library_order = signal<string[]>([]);

    readonly articles = this.loaded_articles.asReadonly();
    readonly annotation_data = this.stored_annotation_data.asReadonly();
    readonly library_entries = computed(() => this.library_order().map(id => ({
        id,
        article: this.articles().find(article => article.id === id),
        loading: this.loading_articles().find(item => item.id === id),
    })).filter(entry => entry.article || entry.loading));
    readonly article = computed(() => this.articles().find(article => article.id === this.current_article().id)
        ?? empty_article);
    readonly initialization = this.LoadBuiltinArticles();

    /** 加载内置书籍，并保留每本书的加载错误。 */
    private async LoadBuiltinArticles(): Promise<Result<void>> {
        this.library_order.set(builtin_articles.map(book => book.file_name));
        this.loading_articles.set(builtin_articles.map(book => ({ id: book.file_name, file_name: book.file_name, parsing: false })));
        const results = await Promise.all(builtin_articles.map(book =>
            this.LoadBuiltinArticle(book.file_name, book.document_type, book.annotation_file, book.task_file, book.recommendations)
                .finally(() => {
                    this.loading_articles.update(items => items.filter(item => item.id !== book.file_name));
                    this.library_order.update(ids => ids.filter(id => id !== book.file_name));
                })));
        const errors = results.flatMap(result => result.ok ? [] : [result.error]);
        return errors.length ? Failure(errors.join('\n')) : Success(undefined);
    }

    /** 将内置书籍加入书库，等待读者选择后打开。 */
    private async LoadBuiltinArticle(file_name: string, document_type: DocumentType,
        annotation_file?: string, task_file?: string, recommendations?: ArticleRecommendation[]): Promise<Result<Article>> {
        let response: Response;
        try {
            response = await fetch(new URL(`article/${file_name}`, document.baseURI));
        } catch {
            return Failure(`无法加载内置书籍“${file_name}”。`);
        }
        if (!response.ok) {
            return Failure(`无法加载内置书籍“${file_name}”（HTTP ${response.status}）。`);
        }
        let bytes: ArrayBuffer;
        try {
            bytes = await response.arrayBuffer();
        } catch {
            return Failure(`无法读取内置书籍“${file_name}”。`);
        }
        this.loading_articles.update(items => items.map(item => item.id === file_name ? { ...item, parsing: true } : item));
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const initial_annotations: ArticleAnnotation = { graph: { triples: [] }, tasks: {}, next_task_id: 1, document_type };
        if (file_name.endsWith('.txt')) {
            const built = await BuildArticle({ format: 'text', text: new TextDecoder().decode(bytes), file_name });
            if (!built.ok) { return built; }
            if (file_name === '三国演义.txt') { PreprocessThreeKingdoms(built.value); }
            if (annotation_file) {
                const annotations = await this.LoadBuiltinAnnotations(annotation_file, built.value, task_file);
                if (!annotations.ok) {
                    this.StoreArticle(built.value, undefined, false, initial_annotations, file_name);
                    return annotations;
                }
                return this.StoreArticle(built.value, undefined, false, {
                    ...annotations.value, is_pre_generated: true, document_type, recommendations,
                }, file_name);
            }
            return this.StoreArticle(built.value, undefined, false, initial_annotations, file_name);
        }
        if (file_name.endsWith('.pdf')) {
            const parsed = await ParsePdf(bytes);
            if (!parsed.ok) {
                return Failure(`${file_name}: ${parsed.error}`);
            }
            const built = await BuildArticle({ format: 'pdf', pdf: parsed.value, file_name, source: bytes });
            if (!built.ok) { return built; }
            const article = built.value;
            if (annotation_file) {
                const annotations = await this.LoadBuiltinAnnotations(annotation_file, article, task_file);
                if (!annotations.ok) {
                    this.StoreArticle(article, undefined, false, initial_annotations, file_name);
                    return annotations;
                }
                const stored = this.StoreArticle(article, undefined, false, {
                    ...annotations.value, is_pre_generated: true, document_type, recommendations,
                }, file_name);
                if (!stored.ok) { return stored; }
                if (document_type === DocumentType.PAPER && task_file) {
                    const linked = CreatePaperReadingTasks(article, this);
                    if (!linked.ok) { return linked; }
                }
                return stored;
            }
            return this.StoreArticle(article, undefined, false, initial_annotations, file_name);
        }
        const parsed = await ParseEpub(bytes, file_name);
        if (!parsed.ok) {
            return Failure(`${file_name}: ${parsed.error}`);
        }
        return this.StoreArticle(parsed.value.article, parsed.value.assets, false, initial_annotations, file_name);
    }

    private async LoadBuiltinAnnotations(file_name: string, article: Article, task_file?: string): Promise<Result<ArticleAnnotation>> {
        try {
            const response = await fetch(new URL(`article/${file_name}`, document.baseURI));
            if (!response.ok) {
                return Failure(`无法加载内置批注“${file_name}”（HTTP ${response.status}）。`);
            }
            const data: Triple[] = await response.json();
            // A stale reference must not prevent the remaining built-in annotations from loading.
            const triples: Triple[] = (Array.isArray(data) ? data : []).flatMap(triple => {
                if (!triple || typeof triple.subject !== 'string' || typeof triple.predicate !== 'string'
                    || typeof triple.object !== 'string' || !triple.metadata
                    || !Object.values(FactOperation).includes(triple.metadata.op)
                    || !Array.isArray(triple.metadata.ref)) { return []; }
                const ref = triple.metadata.ref.filter(reference => reference
                    && typeof reference.page_id === 'string'
                    && LocateReference(reference, article.sections));
                const position = triple.metadata.position;
                const has_position = position && article.sections.some(section => section.id === position.section_id
                    && position.offset >= 0 && position.offset <= section.content.length);
                return ref.length || has_position ? [{ ...triple, metadata: { ...triple.metadata, ref } }] : [];
            });
            let tasks: Record<number, ArticleTask> = {};
            let next_task_id = 1;
            if (task_file) {
                try {
                    const task_response = await fetch(new URL(`article/${task_file}`, document.baseURI));
                    if (!task_response.ok) {
                        return Failure(`无法加载内置任务“${task_file}”（HTTP ${task_response.status}）。`);
                    }
                    const task_data: { tasks: Record<number, ArticleTask>; next_task_id: number } = await task_response.json();
                    tasks = task_data.tasks;
                    next_task_id = task_data.next_task_id;
                } catch {
                    return Failure(`无法读取内置任务“${task_file}”。`);
                }
            }
            return Success({ graph: { triples }, tasks, next_task_id });
        } catch {
            return Failure(`无法读取内置批注“${file_name}”。`);
        }
    }

    OpenArticle(article_id: string): boolean {
        const article = this.articles().find(article => article.id === article_id);
        if (!article) { return false; }
        this.current_article.set(article);
        return true;
    }

    DeleteArticle(article_id: string): boolean {
        if (!this.loaded_articles().some(article => article.id === article_id)) { return false; }
        const active = this.article().id === article_id;
        this.loaded_articles.update(articles => articles.filter(article => article.id !== article_id));
        this.library_order.update(ids => ids.filter(id => id !== article_id));
        this.stored_annotation_data.update(data => {
            const next = new Map(data);
            next.delete(article_id);
            return next;
        });
        if (active) { this.current_article.set(this.articles().at(-1) ?? empty_article); }
        for (const url of this.epub_urls.get(article_id) ?? []) { URL.revokeObjectURL(url); }
        this.epub_urls.delete(article_id);
        return true;
    }

    /** 保存指定书籍的分析数据。 */
    UpdateAnnotationData(article_id: string, data: ArticleAnnotation): Result<void> {
        if (!this.stored_annotation_data().has(article_id)) {
            return Failure('The article does not belong to the library.');
        }
        this.stored_annotation_data.update(current => new Map(current).set(article_id, data));
        return Success(undefined);
    }

    /** 为文章分配递增的任务及插件标识，不预先生成数据。 */
    CreateTask(article_id: string, plugin_name: PluginName, requirement: string): Result<number> {
        const annotation = this.annotation_data().get(article_id);
        if (!annotation) { return Failure('文章不在书库中。'); }
        const article = this.articles().find(article => article.id === article_id)!;
        const first = article.sections[0];
        if (!first) { return Failure('文章没有可生成插件的内容。'); }
        const id = annotation.next_task_id;
        const task: ArticleTask = { id, plugin_name, requirement };
        const position = { section_id: first.id, offset: 0 };
        const has_article = annotation.graph.triples.some(triple => triple.subject === 'article' && triple.predicate === entity_fields.type);
        const identity: Triple[] = has_article ? [] : [
            [entity_fields.type, CommonEntityType.ARTICLE],
            [entity_fields.name, article.name],
            [entity_fields.description, '当前阅读文章。'],
        ].map(([predicate, object]) => ({ subject: 'article', predicate, object,
            metadata: { op: FactOperation.ADD, ref: [], position } }));
        const result = this.UpdateAnnotationData(article_id, {
            ...annotation, graph: { triples: [...annotation.graph.triples, ...identity] },
            next_task_id: id + 1, tasks: { ...annotation.tasks, [id]: task },
        });
        return result.ok ? Success(id) : result;
    }

    /** 删除任务及其插件展示关联，保留任务编号的递增顺序。 */
    DeleteTask(article_id: string, id: number): Result<void> {
        const annotation = this.annotation_data().get(article_id);
        if (!annotation?.tasks[id]) { return Failure('任务不存在。'); }
        const tasks = { ...annotation.tasks };
        delete tasks[id];
        const object = String(id);
        const triples = annotation.graph.triples.filter(triple => triple.subject !== 'article'
            || triple.predicate !== entity_fields.plugin || triple.object !== object);
        return this.UpdateAnnotationData(article_id, { ...annotation, tasks, graph: { triples } });
    }

    /** 将插件数据保存到文章内的已有任务。 */
    UpdatePluginInstance(article_id: string, id: number, data: PluginData[PluginName]): Result<number> {
        const annotation = this.annotation_data().get(article_id);
        const task = annotation?.tasks[id];
        if (!annotation || !task) { return Failure('任务不存在。'); }
        if (task.plugin_name === PluginName.QUESTIONNAIRE) {
            const article = this.articles().find(article => article.id === article_id)!;
            const questionnaire = data as QuestionnaireData;
            const errors = [
                ...ValidateQuestionnaireImages(questionnaire, article.sections),
                ...ValidateQuestionnaireEvidence(questionnaire, annotation.graph, article.sections),
            ];
            if (errors.length) { return Failure(errors.join('\n')); }
        }
        if (task.plugin_name === PluginName.MAP) {
            const errors = ValidateMapData(data as MapData);
            if (errors.length) { return Failure(errors.join('\n')); }
        }
        if (task.plugin_name === PluginName.TIMELINE) {
            const errors = ValidateTimelineData(data as TimelineData);
            if (errors.length) { return Failure(errors.join('\n')); }
        }
        const result = this.UpdateAnnotationData(article_id, {
            ...annotation, tasks: { ...annotation.tasks, [id]: { ...task, data } },
        });
        return result.ok ? Success(id) : result;
    }

    async ImportFile(file: File, recommendation?: ArticleRecommendation): Promise<Result<Article>> {
        const id = GenerateUUID('import');
        this.library_order.update(ids => [...ids, id]);
        this.loading_articles.update(items => [...items, { id, file_name: file.name, parsing: false }]);
        try {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            const format = ArticleFileFormat(file);
            if (!format) { return Failure('Choose a text (.txt), Markdown (.md), PDF, or EPUB file.'); }
            const parsing = (): void => this.loading_articles.update(items => items.map(item => item.id === id ? { ...item, parsing: true } : item));
            if (format === 'pdf') { return await this.ImportPdf(file, parsing, id, recommendation); }
            if (format === 'epub') { return await this.ImportEpub(file, parsing, id); }
            if (!file.size) { return Failure('This text file is empty.'); }
            if (file.size > max_text_bytes) { return Failure('Text and Markdown files must be 10 MB or smaller.'); }
            let text: string;
            try {
                text = await file.text();
            } catch {
                return Failure('The text file could not be read. Please try again.');
            }
            parsing();
            return await this.ImportText(text, format, file.name, id);
        } finally {
            this.loading_articles.update(items => items.filter(item => item.id !== id));
            this.library_order.update(ids => ids.filter(slot => slot !== id));
        }
    }

    private async ImportText(text: string, format: 'text' | 'markdown', name: string, slot_id: string): Promise<Result<Article>> {
        if (text.length > max_text_characters) { return Failure('Text files must contain 5 million characters or fewer.'); }
        const article = await BuildArticle({ format, text, file_name: name });
        return article.ok ? this.StoreArticle(article.value, undefined, true, undefined, slot_id) : article;
    }

    private async ImportPdf(file: File, parsing: () => void, slot_id: string, recommendation?: ArticleRecommendation): Promise<Result<Article>> {
        if (!file.size) { return Failure('This PDF file is empty.'); }
        if (file.size > max_pdf_bytes) { return Failure('PDF files must be 50 MB or smaller.'); }
        let bytes: ArrayBuffer;
        try {
            bytes = await file.arrayBuffer();
        } catch {
            return Failure('The PDF file could not be read. Please try again.');
        }
        parsing();
        const parsed = await ParsePdf(bytes);
        if (!parsed.ok) { return parsed; }
        const article = await BuildArticle({ format: 'pdf', pdf: parsed.value, file_name: file.name, source: bytes });
        if (!article.ok) { return article; }
        if (recommendation) { article.value.name = recommendation.name; }
        return this.StoreArticle(article.value, undefined, !recommendation, undefined, slot_id);
    }

    private async ImportEpub(file: File, parsing: () => void, slot_id: string): Promise<Result<Article>> {
        if (!file.size) { return Failure('This EPUB file is empty.'); }
        if (file.size > max_epub_bytes) { return Failure('EPUB files must be 50 MB or smaller.'); }
        let bytes: ArrayBuffer;
        try {
            bytes = await file.arrayBuffer();
        } catch {
            return Failure('The EPUB file could not be read. Please try again.');
        }
        parsing();
        const parsed = await ParseEpub(bytes, file.name);
        if (!parsed.ok) { return parsed; }
        return this.StoreArticle(parsed.value.article, parsed.value.assets, true, undefined, slot_id);
    }

    /** Prepare new resources before adding the document, so failures leave the library unchanged. */
    private StoreArticle(article: Article, assets = new Map<string, Blob>(), is_selected = true,
        annotations: ArticleAnnotation = { graph: { triples: [] }, tasks: {}, next_task_id: 1 }, slot_id?: string): Result<Article> {
        const urls = new Map<string, string>();
        try {
            const prepare_image = (image: ArticleImage): void => {
                const asset = image.asset && assets.get(image.asset.id);
                if (!asset || !image.asset) { return; }
                let url = urls.get(image.asset.id);
                if (!url) {
                    url = URL.createObjectURL(asset);
                    urls.set(image.asset.id, url);
                }
                image.url = url;
            };
            if (article.cover) { prepare_image(article.cover); }
            for (const section of article.sections) {
                for (const image of section.images) {
                    prepare_image(image);
                }
            }
        } catch {
            for (const url of urls.values()) { URL.revokeObjectURL(url); }
            return Failure('Article images could not be prepared. Please try again.');
        }
        this.stored_annotation_data.update(data => new Map(data).set(article.id, annotations));
        this.loaded_articles.update(articles => [...articles, article]);
        if (slot_id) { this.library_order.update(ids => ids.map(id => id === slot_id ? article.id : id)); }
        if (is_selected) {
            this.current_article.set(article);
        }
        this.epub_urls.set(article.id, [...urls.values()]);
        return Success(article);
    }

    ngOnDestroy(): void {
        for (const urls of this.epub_urls.values()) {
            for (const url of urls) { URL.revokeObjectURL(url); }
        }
        this.epub_urls.clear();
    }

}
