import { SEED_QUIZZES } from '../../src/seed/seed-data';

const FORBIDDEN_KEY = /^(isCorrect|explanation|correct.*)$/i;
const SEEDED_EXPLANATIONS = new Set(SEED_QUIZZES.flatMap((q) => q.questions.map((x) => x.explanation)));

/** Walks a JSON body at every depth and returns paths that would leak the answer key (R-07). */
export function findAnswerKeyLeaks(body: unknown, extraSecrets: string[] = [], path = '$'): string[] {
  const leaks: string[] = [];
  if (Array.isArray(body)) {
    body.forEach((v, i) => leaks.push(...findAnswerKeyLeaks(v, extraSecrets, `${path}[${i}]`)));
  } else if (body && typeof body === 'object') {
    for (const [k, v] of Object.entries(body)) {
      if (FORBIDDEN_KEY.test(k)) leaks.push(`${path}.${k}`);
      leaks.push(...findAnswerKeyLeaks(v, extraSecrets, `${path}.${k}`));
    }
  } else if (typeof body === 'string' && (SEEDED_EXPLANATIONS.has(body) || extraSecrets.includes(body))) {
    leaks.push(`${path} (explanation text)`);
  }
  return leaks;
}
