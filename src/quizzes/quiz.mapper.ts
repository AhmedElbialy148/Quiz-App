import { Option, Question, Quiz } from '@prisma/client';

type QuizWithQuestions = Quiz & { questions: (Question & { options: Option[] })[] };

/**
 * Public (learner) projection. Built by copying an explicit allowlist of fields, never by deleting
 * fields from the stored object, so a new sensitive column can never leak by accident (R-07).
 */
export interface PublicOption {
  id: string;
  text: string;
}
export interface PublicQuestion {
  id: string;
  position: number;
  text: string;
  options: PublicOption[];
}

export const toPublicQuestion = (q: Question & { options: Option[] }): PublicQuestion => ({
  id: q.id,
  position: q.position,
  text: q.text,
  options: [...q.options].sort((a, b) => a.position - b.position).map((o) => ({ id: o.id, text: o.text })),
});

export const sortQuestions = <T extends { position: number }>(questions: T[]): T[] =>
  [...questions].sort((a, b) => a.position - b.position);

export const toPublicQuiz = (quiz: QuizWithQuestions) => ({
  id: quiz.id,
  title: quiz.title,
  description: quiz.description,
  createdAt: quiz.createdAt,
  questionCount: quiz.questions.length,
  questions: sortQuestions(quiz.questions).map(toPublicQuestion),
});

/** Admin projection, only returned to the admin who created the quiz. Includes the answer key. */
export const toAdminQuiz = (quiz: QuizWithQuestions) => ({
  id: quiz.id,
  title: quiz.title,
  description: quiz.description,
  createdAt: quiz.createdAt,
  questions: sortQuestions(quiz.questions).map((q) => ({
    id: q.id,
    position: q.position,
    text: q.text,
    explanation: q.explanation,
    options: sortQuestions(q.options).map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
  })),
});
