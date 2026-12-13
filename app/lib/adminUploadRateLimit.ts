type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfter: number }
  | { allowed: false; unavailable: true };

const limit = 10;
const windowSeconds = 60 * 60;
const maxSafeCounterValue = 1_000_000;
const rateLimitScript = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return {count, redis.call("TTL", KEYS[1])}
`;

export async function checkAdminUploadRateLimit(
  userId: number
): Promise<RateLimitResult> {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return { allowed: false, unavailable: true };
  }

  const endpoint = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!endpoint || !token) {
    return { allowed: false, unavailable: true };
  }

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { allowed: false, unavailable: true };
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return { allowed: false, unavailable: true };
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        rateLimitScript,
        "1",
        `shopease:admin-product-image:${userId}`,
        String(windowSeconds),
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });

    if (!response.ok) {
      return { allowed: false, unavailable: true };
    }

    const result: unknown = await response.json();
    if (
      typeof result !== "object" ||
      result === null ||
      !("result" in result) ||
      !Array.isArray(result.result) ||
      typeof result.result[0] !== "number" ||
      typeof result.result[1] !== "number"
    ) {
      return { allowed: false, unavailable: true };
    }

    const [count, ttl] = result.result;
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > maxSafeCounterValue ||
      !Number.isSafeInteger(ttl) ||
      ttl < 1 ||
      ttl > windowSeconds
    ) {
      return { allowed: false, unavailable: true };
    }

    if (count > limit) {
      return {
        allowed: false,
        retryAfter: Math.max(1, ttl),
      };
    }

    return { allowed: true };
  } catch {
    return { allowed: false, unavailable: true };
  }
}
