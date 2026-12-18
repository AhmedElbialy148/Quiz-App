export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Port for outgoing email. The brief asks for a mock; a real provider would be another implementation. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/** Email content frozen at completion time (R-08). */
export interface CompletionEmailPayload {
  attemptId: string;
  userName: string;
  userEmail: string;
  quizTitle: string;
  correct: number;
  total: number;
  percentage: number;
  performanceMessage: string;
  completedAt: string;
}

export function buildCompletionEmail(p: CompletionEmailPayload): EmailMessage {
  return {
    to: p.userEmail,
    subject: `Your results for "${p.quizTitle}": ${p.correct}/${p.total} (${p.percentage}%)`,
    text: [
      `Hi ${p.userName} (${p.userEmail}),`,
      '',
      `You completed the quiz "${p.quizTitle}".`,
      `Score: ${p.correct}/${p.total} (${p.percentage}%)`,
      `${p.performanceMessage}`,
      `Completed at: ${p.completedAt}`,
    ].join('\n'),
  };
}
