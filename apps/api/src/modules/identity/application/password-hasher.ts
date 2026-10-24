import { Injectable } from '@nestjs/common';
import { argon2id, hash, verify } from 'argon2';
import { AppError } from '../../../shared/errors/app-error';
import { newToken } from '../domain/session-tokens';

const PASSWORD_OPTIONS = {
  type: argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
const MAX_PASSWORD_OPERATIONS = 4;
@Injectable()
export class PasswordHasher {
  private active = 0;
  private dummy: Promise<string> | undefined;
  hash(password: string): Promise<string> {
    return this.bounded(() => hash(password, PASSWORD_OPTIONS));
  }
  async verify(encoded: string | undefined, password: string): Promise<boolean> {
    if (!encoded) {
      this.dummy ??= hash(newToken(), PASSWORD_OPTIONS);
      await this.bounded(async () => verify(await this.dummyHash(), password));
      return false;
    }
    return this.bounded(() => verify(encoded, password));
  }
  private dummyHash(): Promise<string> {
    if (!this.dummy) throw new Error('Dummy password hash is unavailable');
    return this.dummy;
  }
  private async bounded<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_PASSWORD_OPERATIONS) throw new AppError(429, 'RATE_LIMITED');
    this.active += 1;
    try {
      return await operation();
    } finally {
      this.active -= 1;
    }
  }
}
