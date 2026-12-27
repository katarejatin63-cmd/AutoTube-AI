export interface Env {
  AUTOTUBE_API_URL: string;
  SCHEDULER_SHARED_SECRET: string;
}

const DISPATCH_TIMEOUT_MS = 15_000;

/**
 * Lightweight Cloudflare Worker Cron Dispatcher (< 10ms CPU limit, 1 of 5 free triggers).
 * Never executes FFmpeg or heavy AI generation; solely triggers POST /api/v1/scheduler/tick.
 */
export default {
  async scheduled(controller: { scheduledTime?: number; cron?: string }, env: Env): Promise<void> {
    if (!env.AUTOTUBE_API_URL || !env.SCHEDULER_SHARED_SECRET) {
      throw new Error('AUTOTUBE_API_URL and SCHEDULER_SHARED_SECRET secrets must be configured');
    }

    let parsed: URL;
    try {
      parsed = new URL(env.AUTOTUBE_API_URL.trim());
    } catch {
      throw new Error('AUTOTUBE_API_URL must be a valid HTTPS URL');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new Error('AUTOTUBE_API_URL must use https:// without embedded credentials');
    }

    const endpoint = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') + '/api/v1/scheduler/tick';
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'X-Scheduler-Token': env.SCHEDULER_SHARED_SECRET
      },
      body: JSON.stringify({
        source: 'cloudflare_cron',
        cron: controller?.cron ?? '*/15 * * * *',
        scheduledTime: controller?.scheduledTime ?? Date.now()
      })
    });

    if (response.status === 429 || response.status === 423) {
      // Safe stop when zero-cost quota exhausted or AutoTube Shield Emergency Mode active
      console.log(JSON.stringify({ event: 'scheduler_tick_paused', status: response.status }));
      return;
    }

    if (!response.ok) {
      throw new Error(`Scheduler tick failed with HTTP ${response.status}`);
    }

    console.log(JSON.stringify({ event: 'scheduler_tick_ok', status: response.status }));
  }
};
