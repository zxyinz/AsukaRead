import type { Article } from '../article/article';
import { ArticleReadSession, type ArticleChapterContent, type ArticleSummaryResult } from '../article/article-tools';
import { ErrorStatusBuilder, StatusCode, type Status } from '../common/status';

/** 区分已经保存的阅读进度和本次通过工具读取的章节。 */
export class MusicReadingSession extends ArticleReadSession {
    readonly read_in_run = new Set<number>();
    private has_summary = false;

    constructor(article: Article, private readonly previous: ReadonlySet<number>) {
        super(article);
    }

    get has_progress(): boolean {
        return [...this.read_in_run].some(chapter => !this.previous.has(chapter));
    }

    HasRead(chapter_id: number): boolean {
        return this.previous.has(chapter_id) || this.read_in_run.has(chapter_id);
    }

    override ArticleSummary(): ArticleSummaryResult {
        this.has_summary = true;
        return super.ArticleSummary();
    }

    override ReadContent(chapter_id: number): Status<ArticleChapterContent> {
        if (!this.has_summary) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Call ArticleSummary before reading chapters with ReadContent.');
        }
        const content = super.ReadContent(chapter_id);
        if (content.code === StatusCode.SUCCESS) { this.read_in_run.add(chapter_id); }
        return content;
    }
}
