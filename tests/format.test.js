const { progressBar, safeChannelName } = require('../src/utils/format');

describe('format helpers', () => {
  it('normalizes a Discord channel name', () => {
    expect(safeChannelName('Order DF-2048 — Nathan!')).toBe('order-df-2048-nathan');
  });

  it('clamps the progress bar', () => {
    expect(progressBar(150)).toContain('100%');
    expect(progressBar(-10)).toContain('0%');
  });
});
