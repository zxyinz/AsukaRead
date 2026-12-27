import { QuestionnaireQuestionType } from '../plugin/questionnaire/type';

/** 按题型比例分配整数题数，使分配结果之和等于总题数。 */
export function AllocateQuestionCounts(total: number, ratios: Record<QuestionnaireQuestionType, number>): Record<QuestionnaireQuestionType, number> {
    const types = Object.values(QuestionnaireQuestionType);
    const ratio_total = types.reduce((sum, type) => sum + ratios[type], 0);
    const allocations = types.map(type => {
        const exact = ratio_total ? total * ratios[type] / ratio_total : 0;
        const count = Math.floor(exact);
        return { type, count, remainder: exact - count };
    });
    if (ratio_total) {
        const remaining = total - allocations.reduce((sum, allocation) => sum + allocation.count, 0);
        const priority = [...allocations].sort((left, right) => right.remainder - left.remainder);
        for (let index = 0; index < remaining; index++) { priority[index].count++; }
    }
    return Object.fromEntries(allocations.map(allocation => [allocation.type, allocation.count])) as Record<QuestionnaireQuestionType, number>;
}
