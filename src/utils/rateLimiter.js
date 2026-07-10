const buckets = new Map();

function consume(key, limit = 6, windowMs = 10_000) {
  const now = Date.now();
  const bucket = buckets.get(key) || [];
  const active = bucket.filter((timestamp) => now - timestamp < windowMs);
  if (active.length >= limit) return false;
  active.push(now);
  buckets.set(key, active);
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of buckets.entries()) {
    if (!timestamps.some((timestamp) => now - timestamp < 60_000)) buckets.delete(key);
  }
}, 60_000).unref();

module.exports = { consume };

