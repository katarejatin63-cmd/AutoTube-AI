export interface Env {
  AUTOTUBE_API_URL: string;
  SCHEDULER_SHARED_SECRET: string;
}

/**
 * Lightweight Cloudflare Worker Cron Dispatcher (< 10ms CPU limit).
 * Never executes FFmpeg or heavy AI generation; solely triggers /api/v1/scheduler/tick.
 */
export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    if (!env.AUTOTUBE_API_URL || !env.SCHEDULER_SHARED_SECRET) {
      throw new Error('AUTOTUBE_API_URL and SCHEDULER_SHARED_SECRET secrets must be configured');
    }

    const endpoint = `${env.AUTOTUBE_API_URL.replace(/\/$/, '')}/api/v1/scheduler/tick`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Scheduler-Token': env.SCHEDULER_SHARED_SECRET
      },
      body: JSON.stringify({ source: 'cloudflare_cron' })
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Scheduler tick failed (${response.status}): ${body.slice(0, 300)}`);
    }
  }
};
