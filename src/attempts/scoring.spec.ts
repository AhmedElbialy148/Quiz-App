import { calculateScore, getPerformanceMessage, PERFORMANCE_BANDS } from './scoring';

const questions = [
  { id: 'q1', correctOptionId: 'a' },
  { id: 'q2', correctOptionId: 'b' },
  { id: 'q3', correctOptionId: 'c' },
  { id: 'q4', correctOptionId: 'd' },
  { id: 'q5', correctOptionId: 'e' },
];

describe('calculateScore', () => {
  it('scores all correct answers as 100%', () => {
    const r = calculateScore(questions, new Map(questions.map((q) => [q.id, q.correctOptionId])));
    expect(r).toMatchObject({ correct: 5, total: 5, percentage: 100 });
    expect(r.grades.every((g) => g.isCorrect)).toBe(true);
  });

  it('scores 4 of 5 as 80% with per-question correctness', () => {
    const answers = new Map<string, string | null>([['q1', 'a'], ['q2', 'b'], ['q3', 'c'], ['q4', 'd'], ['q5', 'x']]);
    const r = calculateScore(questions, answers);
    expect(r).toMatchObject({ correct: 4, total: 5, percentage: 80 });
    expect(r.grades[4]).toEqual({ questionId: 'q5', selectedOptionId: 'x', correctOptionId: 'e', isCorrect: false });
  });

  it('treats unanswered (missing or null) questions as wrong', () => {
    const r = calculateScore(questions, new Map([['q1', 'a'], ['q2', null]]));
    expect(r).toMatchObject({ correct: 1, total: 5, percentage: 20 });
    expect(r.grades[1]).toMatchObject({ selectedOptionId: null, isCorrect: false });
    expect(r.grades[2]).toMatchObject({ selectedOptionId: null, isCorrect: false });
  });

  it('scores no answers as 0%', () => {
    expect(calculateScore(questions, new Map())).toMatchObject({ correct: 0, total: 5, percentage: 0 });
  });

  it('rounds the percentage to two decimals (2/3 = 66.67)', () => {
    const three = questions.slice(0, 3);
    expect(calculateScore(three, new Map([['q1', 'a'], ['q2', 'b']])).percentage).toBe(66.67);
  });

  it('returns 0% for an empty quiz instead of NaN', () => {
    expect(calculateScore([], new Map())).toMatchObject({ correct: 0, total: 0, percentage: 0 });
  });

  it('keeps question order in the breakdown', () => {
    expect(calculateScore(questions, new Map()).grades.map((g) => g.questionId)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
  });
});

describe('getPerformanceMessage', () => {
  const msg = (min: number) => PERFORMANCE_BANDS.find((b) => b.min === min)!.message;

  it.each([
    [100, 100],
    [99.99, 80],
    [80, 80],
    [79.99, 60],
    [60, 60],
    [59.99, 40],
    [40, 40],
    [39.99, 0],
    [0, 0],
  ])('%p%% maps to the %p band', (percentage, band) => {
    expect(getPerformanceMessage(percentage)).toBe(msg(band));
  });

  it('gives different messages for different score levels', () => {
    expect(new Set([100, 80, 60, 40, 0].map(getPerformanceMessage)).size).toBe(5);
  });

  it.each([-1, 101, NaN])('rejects out-of-range input %p', (p) => {
    expect(() => getPerformanceMessage(p)).toThrow(RangeError);
  });
});
