import { createHash, randomBytes } from 'node:crypto';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function hashChatToken(token: unknown): string | null {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return null;
  return createHash('sha256').update(token).digest('hex');
}

export function createChatToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}

export function chatLanguage(locale: unknown): 'es' | 'en' {
  return locale === 'en-AE' ? 'en' : 'es';
}
