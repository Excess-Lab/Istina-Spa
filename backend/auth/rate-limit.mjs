/*
  Ограничитель частоты запросов (sliding window) для входа и чувствительных маршрутов.
*/
export function createRateLimiter({ maxAttempts = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();

  function prune(nowMs) {
    for (const [key, timestamps] of buckets) {
      const fresh = timestamps.filter((ts) => ts > nowMs - windowMs);
      if (fresh.length) {
        buckets.set(key, fresh);
      } else {
        buckets.delete(key);
      }
    }
  }

  function consume(key, nowMs = Date.now()) {
    prune(nowMs);
    const list = buckets.get(key) || [];
    if (list.length >= maxAttempts) {
      const oldest = list[0];
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, oldest + windowMs - nowMs),
      };
    }
    list.push(nowMs);
    buckets.set(key, list);
    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - list.length),
      retryAfterMs: 0,
    };
  }

  function reset(key) {
    if (key === undefined) {
      buckets.clear();
    } else {
      buckets.delete(key);
    }
  }

  return Object.freeze({ consume, reset });
}
