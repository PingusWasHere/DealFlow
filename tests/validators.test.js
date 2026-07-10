const { createOrderSchema, parseDeadline, progressSchema } = require('../src/validators/orderValidators');

describe('order validators', () => {
  it('rejects a description that is too short', () => {
    const result = createOrderSchema.validate({ description: 'court', budget: '', deadline: '', references: '', additional: '' });
    expect(result.error).toBeTruthy();
  });

  it('accepts valid progress', () => {
    expect(progressSchema.validate('60').value).toBe(60);
  });

  it('rejects a past date', () => {
    expect(() => parseDeadline('2020-01-01')).toThrow();
  });
});
