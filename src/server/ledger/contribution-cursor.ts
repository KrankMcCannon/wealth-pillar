import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { decodeTransactionCursor, encodeTransactionCursor } from '@/lib/utils/transaction-cursor';
import type { TransactionCursorAfter } from '@/server/repositories/transactions.repository';

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TOKEN = 320;

export function hasContributionCursorShape(token: string): boolean {
  return token.length > 39 && token.length <= MAX_TOKEN && /^[A-Za-z0-9_-]+$/.test(token);
}

function cursorKey(): Buffer {
  const credential = process.env.CLERK_SECRET_KEY;
  if (!credential) throw new Error('Contribution cursor configuration unavailable');
  // Domain-separate an app-owned encryption key without shipping the provider
  // credential or requiring a second secret. Rotation invalidates old cursors.
  return Buffer.from(hkdfSync('sha256', credential, 'wealth-pillar', 'contribution-cursor/v1', 32));
}

function scopeData(scope: readonly string[]): Buffer {
  return Buffer.from(JSON.stringify(['contribution-cursor/v1', ...scope]), 'utf8');
}

export function writeContributionCursor(
  row: { date: string | Date; created_at: string | Date | null; id: string },
  scope: readonly string[]
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', cursorKey(), iv);
  cipher.setAAD(scopeData(scope));
  const content = Buffer.concat([
    cipher.update(encodeTransactionCursor(row), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), content]).toString(
    'base64url'
  );
}

export function readContributionCursor(
  token: string,
  scope: readonly string[]
): TransactionCursorAfter | undefined {
  if (!hasContributionCursorShape(token)) return undefined;
  const bytes = Buffer.from(token, 'base64url');
  if (bytes[0] !== VERSION || bytes.toString('base64url') !== token) return undefined;
  try {
    const cipher = createDecipheriv('aes-256-gcm', cursorKey(), bytes.subarray(1, 1 + IV_BYTES));
    cipher.setAAD(scopeData(scope));
    cipher.setAuthTag(bytes.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES));
    const contents = Buffer.concat([
      cipher.update(bytes.subarray(1 + IV_BYTES + TAG_BYTES)),
      cipher.final(),
    ]);
    return decodeTransactionCursor(contents.toString('utf8'));
  } catch {
    return undefined;
  }
}
