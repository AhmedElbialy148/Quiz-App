import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Role } from './roles.decorator';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

/** The authenticated user, derived only from the verified JWT (never from the request body). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
