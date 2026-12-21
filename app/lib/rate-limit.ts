type WindowRecord = { count: number; resetAt: number };

const windows = new Map<string, WindowRecord>();
let lastCleanup = 0;

const MAX_WINDOWS = 10_000;

function sweepWindows(now: number) {
  if (now - lastCleanup < 60_000) return;
  lastCleanup = now;
  for (const [key, record] of windows.entries()) {
    if (record.resetAt <= now) {
      windows.delete(key);
    }
  }
  if (windows.size > MAX_WINDOWS) {
    for (const [key, record] of windows.entries()) {
      if (record.resetAt <= now + 60_000) {
        windows.delete(key);
      }
    }
  }
}

export function checkRateLimit(
  identifier: string,
  options: { limit: number; windowMs: number }
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const { limit, windowMs } = options;
  const now = Date.now();

  sweepWindows(now);

  const existing = windows.get(identifier);
  const window: WindowRecord =
    existing && existing.resetAt > now
      ? existing
      : { count: 0, resetAt: now + windowMs };

  if (!existing || existing.resetAt <= now) {
    windows.set(identifier, window);
  }

  window.count += 1;

  const remaining = Math.max(0, limit - window.count);
  const retryAfterSeconds = Math.max(1, Math.ceil((window.resetAt - now) / 1000));

  return {
    allowed: window.count <= limit,
    remaining,
    retryAfterSeconds,
  };
}
