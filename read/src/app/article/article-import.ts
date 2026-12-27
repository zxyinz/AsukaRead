import type { Article } from './article';
import type { ParsedPdf } from './pdf/type';
import { GenerateUUID } from '../common/uuid';
import { Failure, type Result } from '../common/result';

export type ArticleImport = { file_name: string } & (
    { format: 'text' | 'markdown'; text: string }
    | { format: 'pdf'; pdf: ParsedPdf; source: ArrayBuffer }
);

/** Build article content away from the reader's main thread. */
export function BuildArticle(input: ArticleImport): Promise<Result<Article>> {
    return new Promise(resolve => {
        const worker = new Worker(new URL('./article-import.worker', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<Result<Article>>) => {
            worker.terminate();
            const result = event.data;
            if (result.ok) { result.value.id = GenerateUUID('article'); }
            resolve(result);
        };
        worker.onerror = () => {
            worker.terminate();
            resolve(Failure('无法导入文章，请重试。'));
        };
        worker.postMessage(input, input.format === 'pdf' ? [input.source] : []);
    });
}
