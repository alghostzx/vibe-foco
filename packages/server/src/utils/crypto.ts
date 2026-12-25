import crypto from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@vibe-foco/shared';

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateId(prefix = ''): string {
  const raw = crypto.randomBytes(8).toString('hex');
  return prefix ? `${prefix}_${raw}` : raw;
}

export function generateRoomCode(existingCodes: ReadonlySet<string>): string {
  const alphabetLen = ROOM_CODE_ALPHABET.length;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i]! % alphabetLen];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate unique room code after 1000 attempts');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
