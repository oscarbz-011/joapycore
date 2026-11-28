import { randomBytes } from 'node:crypto';

export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

export function generateTempPassword(): string {
  return randomBytes(8).toString('base64url').slice(0, 10);
}

export function buildTempPasswordExpiry(): Date {
  return new Date(Date.now() + TEMP_PASSWORD_TTL_MS);
}
