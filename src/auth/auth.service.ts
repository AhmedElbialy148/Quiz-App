import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AppException } from '../common/app.exception';
import { APP_CONFIG, AppConfig } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { SignInDto, SignUpDto } from './dto/auth.dto';

export const BCRYPT_COST = 10;
// Compared against when the email is unknown, so both failure paths take similar time.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-password', BCRYPT_COST);

export interface UserView {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
}

export const toUserView = (u: User): UserView => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async signUp(dto: SignUpDto) {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    try {
      // Role is never taken from input: sign-up always creates a USER (D-08).
      const user = await this.prisma.user.create({ data: { name: dto.name, email: dto.email, passwordHash, role: 'USER' } });
      return { user: toUserView(user), ...this.issueToken(user) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new AppException(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw e;
    }
  }

  async signIn(dto: SignInDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const ok = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    return { user: toUserView(user), ...this.issueToken(user) };
  }

  async me(userId: string): Promise<UserView> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'User no longer exists');
    return toUserView(user);
  }

  private issueToken(user: User) {
    const accessToken = this.jwt.sign(
      { sub: user.id, email: user.email, name: user.name, role: user.role },
      { secret: this.config.jwtSecret, expiresIn: this.config.jwtExpiresInSeconds, algorithm: 'HS256' },
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: this.config.jwtExpiresInSeconds };
  }
}
