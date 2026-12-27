import type { ArticleImport } from './article-import';
import { PdfToArticle } from './pdf/pdf-article';
import { MarkdownToArticle, TextToArticle } from './text-article';
import { Failure, Success } from '../common/result';

addEventListener('message', (event: MessageEvent<ArticleImport>) => {
    try {
        const input = event.data;
        const article = input.format === 'pdf' ? PdfToArticle(input.pdf, input.file_name, input.source)
            : input.format === 'markdown' ? MarkdownToArticle(input.text, input.file_name)
            : TextToArticle(input.text, input.file_name);
        postMessage(Success(article), article.pdf ? [article.pdf] : []);
    } catch {
        postMessage(Failure('无法导入文章，请重试。'));
    }
});
