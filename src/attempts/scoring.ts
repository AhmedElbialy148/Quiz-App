/** Pure scoring logic: no I/O, so it is unit-tested exhaustively (R-06). */

export interface GradableQuestion {
  id: string;
  correctOptionId: string;
}

export interface QuestionGrade {
  questionId: string;
  selectedOptionId: string | null;
  correctOptionId: string;
  isCorrect: boolean;
}

export interface ScoreResult {
  correct: number;
  total: number;
  percentage: number;
  grades: QuestionGrade[];
}

/** Grades every question; an unanswered question (missing or null) counts as wrong. */
export function calculateScore(questions: GradableQuestion[], answers: Map<string, string | null>): ScoreResult {
  const grades = questions.map((q) => {
    const selectedOptionId = answers.get(q.id) ?? null;
    return { questionId: q.id, selectedOptionId, correctOptionId: q.correctOptionId, isCorrect: selectedOptionId === q.correctOptionId };
  });
  const correct = grades.filter((g) => g.isCorrect).length;
  const total = questions.length;
  const percentage = total === 0 ? 0 : Math.round((correct / total) * 10000) / 100;
  return { correct, total, percentage, grades };
}

/** Bands (D-14). The message is stored with the result, so changing bands never rewrites history. */
export const PERFORMANCE_BANDS: { min: number; message: string }[] = [
  { min: 100, message: 'Perfect score! Outstanding mastery of this topic.' },
  { min: 80, message: 'Excellent work! You have a strong grasp of this topic.' },
  { min: 60, message: 'Good job! Review the explanations to fill the remaining gaps.' },
  { min: 40, message: 'Not bad, keep practicing! The explanations below will help.' },
  { min: 0, message: 'Keep learning! Study the explanations and try again.' },
];

export function getPerformanceMessage(percentage: number): string {
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    throw new RangeError(`percentage must be between 0 and 100, got ${percentage}`);
  }
  return PERFORMANCE_BANDS.find((b) => percentage >= b.min)!.message;
}
