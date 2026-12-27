import { Component, computed, inject, input, output } from '@angular/core';
import type { Article, ArticleSection } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { LocateReference } from '../../annotation/facts';
import type { AnnotationGraph, SourceReference } from '../../annotation/schema/schema';
import { ReadPredicateEvidence } from '../../plugin/questionnaire/evidence';
import { QuestionnaireEvidenceType, type QuestionnaireEvidence, type QuestionnaireQuestion } from '../../plugin/questionnaire/type';
import { UiText } from '../settings/ui-text';

interface EvidenceItem {
    subject?: string;
    predicate?: string;
    object?: string;
    reference?: SourceReference;
}

function ReadEvidenceItems(evidence: QuestionnaireEvidence, graph: AnnotationGraph,
    sections: readonly ArticleSection[]): EvidenceItem[] {
    if (evidence.type === QuestionnaireEvidenceType.SOURCE) {
        return [{ reference: evidence.ref.find(reference => LocateReference(reference, sections)) }];
    }
    const facts = ReadPredicateEvidence(evidence, graph);
    if (!facts.length) {
        return [{ subject: evidence.subject, predicate: evidence.predicate, object: evidence.object }];
    }
    return facts.map(fact => {
        return { subject: fact.subject, predicate: fact.predicate, object: fact.object,
            reference: fact.metadata.ref.find(reference => LocateReference(reference, sections)) };
    });
}

@Component({
    selector: 'question-evidence-card',
    templateUrl: './question-evidence-card.html',
    styleUrl: './question-evidence-card.scss',
})
export class QuestionEvidenceCardComponent {
    private readonly articles = inject(ArticleSession);
    readonly article = input.required<Article>();
    readonly question = input.required<QuestionnaireQuestion>();
    readonly reference_selected = output<SourceReference>();

    protected readonly ui = UiText;
    protected readonly items = computed(() => {
        const graph = this.articles.annotation_data().get(this.article().id)?.graph ?? { triples: [] };
        return this.question().evidence.flatMap(evidence => ReadEvidenceItems(evidence, graph, this.article().sections));
    });
}
