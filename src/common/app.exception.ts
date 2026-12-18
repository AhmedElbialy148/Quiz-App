import { HttpException, HttpStatus } from '@nestjs/common';

/** HttpException carrying a stable machine-readable error code for the error envelope. */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export const notFound = (what = 'Resource') => new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found`);
export const validationFailed = (message: string, details?: unknown) =>
  new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', message, details);
