import type { PluginData, PluginName } from '../../plugin/type';
import type { QuestionnaireAnswers } from '../../plugin/questionnaire/type';
import type { QuestionEvaluation } from '../../question/type';
import type { AnnotationGraph } from '../schema/schema';
import type { DocumentType } from './document-type';

export interface ArticleTask {
    id: number;
    plugin_name: PluginName;
    requirement: string;
    data?: PluginData[PluginName];
    answers?: QuestionnaireAnswers;
    evaluation?: QuestionEvaluation;
}

export interface ArticleRecommendation {
    name: string;
    description: string;
    url: string;
    source_url?: string;
    title?: string;
    byline?: string;
    detail?: string;
}

export interface ArticleAnnotation {
    recommendations?: ArticleRecommendation[];
    graph: AnnotationGraph;
    tasks: Record<number, ArticleTask>;
    next_task_id: number;
    is_pre_generated?: boolean;
    document_type?: DocumentType;
}
