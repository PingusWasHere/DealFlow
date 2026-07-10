const { scoreCandidate, specialtyMatches } = require('../src/services/assignmentScoring');

function staff(overrides = {}) {
  return {
    specialties: ['Roblox Graphics'],
    maxActiveOrders: 5,
    manualPriority: 0,
    stats: { totalRating: 24, ratingCount: 5 },
    ...overrides
  };
}

describe('smart assignment', () => {
  it('detects a matching specialty', () => {
    expect(specialtyMatches(staff(), { name: 'Roblox Graphics Pack', category: 'Design' })).toBe(true);
  });

  it('prefers matching specialty and low workload', () => {
    const productSnapshot = { name: 'Roblox Graphics Pack', category: 'Design' };
    const preferred = scoreCandidate({ staff: staff(), activeCount: 1, productSnapshot });
    const overloaded = scoreCandidate({ staff: staff({ specialties: ['Coding'] }), activeCount: 4, productSnapshot });
    expect(preferred).toBeGreaterThan(overloaded);
  });
});
