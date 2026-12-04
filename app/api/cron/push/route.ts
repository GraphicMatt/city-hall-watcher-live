import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getActiveSession, acquireLease, releaseLease } from '@/lib/kv';
import { fetchThreadPosts } from '@/lib/bluesky';
import { getPushConfiguration } from '@/lib/push/config';
import { deliverThreadUpdates } from '@/lib/push/delivery';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Write every run's outcome to the runtime logs. Vercel's logs show requests,
// not response bodies, so without this a healthy idle poll leaves no trace.
function logRun(status: number, details: Record<string, unknown>) {
  const summary = Object.entries(details).map(([key, value]) => `${key}=${value}`).join(' ');
  (status >= 400 ? console.error : console.log)(`[push-cron] ${status} ${summary}`);
}

function respond(body: Record<string, unknown>, status = 200, details: Record<string, unknown> = body) {
  logRun(status, details);
  return NextResponse.json(body, { status });
}

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return respond({ error: 'Unauthorized' }, 401, { action: 'unauthorized' });
  }
  if (!getPushConfiguration()) return respond({ action: 'disabled' });
  const token = randomUUID();
  const key = 'push:poll-lock';
  if (!await acquireLease(key, token, 90)) return respond({ action: 'already-running' });
  try {
    const session = await getActiveSession();
    if (session?.status !== 'live') return respond({ action: 'not-live' });
    const deadline = Date.now() + 45_000;
    const posts = await fetchThreadPosts(session.rootUri, session.authorDid, { signal: AbortSignal.timeout(20_000) });
    const result = await deliverThreadUpdates(session, posts, deadline);
    return respond(result, result.failed || !result.complete ? 503 : 200, { action: 'polled', posts: posts.length, ...result });
  } catch (error) {
    // The cause is logged for diagnosis but not returned to the caller.
    return respond({ error: 'Push poll failed; retry on the next scheduled run' }, 503, {
      action: 'failed',
      cause: JSON.stringify(error instanceof Error ? error.message.slice(0, 200) : String(error)),
    });
  } finally {
    await releaseLease(key, token);
  }
}
