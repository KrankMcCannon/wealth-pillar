import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyWebhook } from '@clerk/nextjs/webhooks';
import { handleClerkWebhook } from '@/lib/webhooks/clerk-webhook-handler';
import { POST } from './route';

vi.mock('@clerk/nextjs/webhooks', () => ({ verifyWebhook: vi.fn() }));
vi.mock('@/lib/webhooks/clerk-webhook-handler', () => ({ handleClerkWebhook: vi.fn() }));

describe('Clerk webhook boundary', () => {
  beforeEach(() => {
    vi.stubEnv('CLERK_WEBHOOK_SECRET', 'test-secret');
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('rejects invalid signatures without exposing the verifier error', async () => {
    vi.mocked(verifyWebhook).mockRejectedValue(new Error('sensitive'));
    const response = await POST(new Request('https://example.test'));
    expect(response.status).toBe(400);
    expect(handleClerkWebhook).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('sensitive');
  });

  it('returns a correlated generic 500 without logging sensitive errors', async () => {
    vi.mocked(verifyWebhook).mockResolvedValue({ type: 'user.updated' } as never);
    vi.mocked(handleClerkWebhook).mockRejectedValue(new Error('private@example.test'));
    const response = await POST(new Request('https://example.test'));
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body.code).toBe('CLERK_WEBHOOK_PROCESSING_FAILED');
    expect(body.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain(body.correlationId);
    expect(JSON.stringify([body, vi.mocked(console.error).mock.calls])).not.toContain(
      'private@example.test'
    );
  });
});
