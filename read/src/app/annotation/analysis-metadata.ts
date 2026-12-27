import type { DocumentType } from './type/document-type';

export enum ArticleAnalysisStatus {
    NOT_STARTED = 'not_started',
    CLASSIFYING = 'classifying',
    ANALYZING = 'analyzing',
    PAUSED = 'paused',
    COMPLETED = 'completed',
    FAILED = 'failed',
}

export interface AnnotationProcessMetadata {
    name: string;
    progress: number;
    updating: boolean;
    error: string;
}

export interface ArticleAnalysisMetadata {
    status: ArticleAnalysisStatus;
    is_running: boolean;
    document_type?: DocumentType;
    progress: number;
    completed_processes: number;
    has_content: boolean;
    error: string;
    processes: AnnotationProcessMetadata[];
}
