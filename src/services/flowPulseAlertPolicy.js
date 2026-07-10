const MINIMUM_ALERT_INTERVAL_MS = 6 * 3_600_000;
const REPEAT_ALERT_INTERVAL_MS = 12 * 3_600_000;

function shouldAlert(order, previousScore, pulse, now = new Date()) {
  if (pulse.score < 70) return false;
  const lastAlertAt = order.flowPulse?.lastAlertAt;
  const sinceLastAlert = lastAlertAt ? now.getTime() - new Date(lastAlertAt).getTime() : Infinity;
  if (sinceLastAlert < MINIMUM_ALERT_INTERVAL_MS) return false;
  return previousScore < 70 || pulse.delta >= 10 || sinceLastAlert >= REPEAT_ALERT_INTERVAL_MS;
}

module.exports = {
  MINIMUM_ALERT_INTERVAL_MS,
  REPEAT_ALERT_INTERVAL_MS,
  shouldAlert
};

