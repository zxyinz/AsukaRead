import type { Article } from '../article/article';
import type { ArticleSession } from '../article/article-session';
import { Failure, Success, type Result } from '../common/result';
import { PluginName } from '../plugin/type';
import { FactOperation } from './schema/schema';

const paper_guide_requirement = `在论文开头生成阅读前导览，使用 Markdown 文本块，title 为“阅读导览”。
面向尚未阅读论文的读者，提供判断研究质量与相关性所需的概览，不复述摘要，不给出是否值得阅读、推荐程度或总体价值的结论，不评分、不排名。
按以下六个标签分别写一个简短段落：写作质量、数据与证据、应用范围、类似研究、创新与研究依赖、独立验证。每段使用“**标签**：说明”格式，段落之间空一行，不加总标题，不使用项目符号或编号，不添加总结段。
写作质量说明组织、表达与可读性；数据与证据概括数据来源、比较与验证方式、可核查性及证据缺口，不把公开数据或代码等同于结果已被证实。
应用范围区分潜在用途与论文实际验证的领域，说明范围较宽还是较窄；类似研究概括文中提到的相近工作；创新与研究依赖说明新意及沿用了哪些已有成果；独立验证区分作者团队实验与外部独立复现，不把文中未说明写成不存在。
每项依据论文事实给出简短说明，区分作者主张、正文证据与材料不足，不把创新主张写成已确认的领域突破。不要展开方法、公式、实验数字、表格编号、页码或具体矛盾细节；如发现结果表述不一致，只概括说明，具体依据留给文末分析。`;

const paper_review_requirement = `在论文末尾生成详细分析与评论，使用 Markdown 文本块，title 为“分析与评论”，正文可按内容分节。
围绕研究问题及其意义、作者提出的新概念与贡献、相对文中已有工作的具体差异、作者的突破性主张、方法设计、主张对应的实验或理论证据、比较条件、统计信息、可复现材料及尚未验证或未说明的事项组织内容。
明确区分作者声称、正文证据支持和提供材料不足。创新性比较只依据文中实际介绍的工作，不声称已确认领域首创。保留关键数字、适用条件和必要的页码依据，不把材料未说明写成作者没有做。
结合具体依据评论论文的贡献、证据强弱、局限及结论的适用范围，不评分、不排名，不用笼统评价代替分析。内容面向已经读完论文的读者，不重复开头的简短导览。`;

/** 在开头登记简短导览，在文末登记详细分析与评论。 */
export function CreatePaperReadingTasks(article: Article, articles: ArticleSession): Result<void> {
    const first = article.sections[0];
    const last = article.sections.at(-1);
    if (!first || !last) { return Failure('文章没有可关联的页面。'); }
    const tasks = [
        { requirement: paper_guide_requirement, position: { section_id: first.id, offset: 0 } },
        { requirement: paper_review_requirement, position: { section_id: last.id, offset: last.content.length } },
    ];
    for (const task of tasks) {
        const data = articles.annotation_data().get(article.id)!;
        const existing = Object.values(data.tasks).find(item => item.plugin_name === PluginName.TEXT_BLOCK && item.requirement === task.requirement);
        const created = existing ? Success(existing.id)
            : articles.CreateTask(article.id, PluginName.TEXT_BLOCK, task.requirement);
        if (!created.ok) { return created; }
        const current = articles.annotation_data().get(article.id)!;
        const object = String(created.value);
        const linked = current.graph.triples.some(triple => triple.subject === 'article' && triple.predicate === '插件' && triple.object === object);
        if (linked) { continue; }
        const result = articles.UpdateAnnotationData(article.id, { ...current, graph: { triples: [...current.graph.triples, {
            subject: 'article', predicate: '插件', object,
            metadata: { op: FactOperation.ADD, ref: [], position: task.position },
        }] } });
        if (!result.ok) { return result; }
    }
    return Success(undefined);
}
