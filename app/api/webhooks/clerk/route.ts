import { randomUUID } from 'node:crypto';
import { verifyWebhook } from '@clerk/nextjs/webhooks';
import { handleClerkWebhook } from '@/lib/webhooks/clerk-webhook-handler';

/**
 * Clerk Webhook Endpoint
 *
 * Handles Clerk webhook events for automatic user synchronization with Supabase.
 *
 * Supported events:
 * - user.created: Idempotent identity stub (group assigned during onboarding)
 * - user.updated: Updates user data in Supabase
 * - user.deleted: Removes user from Supabase
 */
export async function POST(req: Request) {
  const signingSecret = process.env.CLERK_WEBHOOK_SECRET;

  if (!signingSecret) {
    throw new Error('Missing CLERK_WEBHOOK_SECRET environment variable');
  }

  let evt;
  try {
    evt = await verifyWebhook(req as Parameters<typeof verifyWebhook>[0], { signingSecret });
  } catch {
    console.warn(JSON.stringify({ event: 'clerk.webhook.invalid_signature' }));
    return new Response('Invalid signature', { status: 400 });
  }

  try {
    await handleClerkWebhook(evt);
    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    const correlationId = randomUUID();
    console.error(
      JSON.stringify({
        event: 'clerk.webhook.processing_failed',
        correlationId,
        eventType: evt.type,
      })
    );
    return Response.json(
      {
        code: 'CLERK_WEBHOOK_PROCESSING_FAILED',
        message: 'Webhook processing failed',
        correlationId,
      },
      { status: 500 }
    );
  }
}
