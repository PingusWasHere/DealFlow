function formatMoney(amount, currency = 'EUR') {
  if (amount === null || amount === undefined) return 'Not defined';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}

function discordTimestamp(date, style = 'F') {
  if (!date) return 'Not defined';
  return `<t:${Math.floor(new Date(date).getTime() / 1000)}:${style}>`;
}

function progressBar(value, size = 10) {
  const safe = Math.max(0, Math.min(100, Number(value) || 0));
  const filled = Math.round((safe / 100) * size);
  return `${'▰'.repeat(filled)}${'▱'.repeat(size - filled)} ${safe}%`;
}

function safeChannelName(input) {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

module.exports = { formatMoney, discordTimestamp, progressBar, safeChannelName };
