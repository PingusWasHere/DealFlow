const { ORDER_STATUS, PAYMENT_STATUS } = require('../src/config/constants');
const { calculateFlowPulse } = require('../src/services/flowPulseService');
const { shouldAlert } = require('../src/services/flowPulseAlertPolicy');

function makeOrder(overrides = {}) {
  const now = new Date('2026-07-10T12:00:00.000Z');
  return {
    status: ORDER_STATUS.IN_PRODUCTION,
    payment: { status: PAYMENT_STATUS.PAYMENT_CONFIRMED },
    assignedStaffId: 'staff-1',
    progress: 70,
    createdAt: new Date('2026-07-08T12:00:00.000Z'),
    updatedAt: new Date('2026-07-10T10:00:00.000Z'),
    deadline: new Date('2026-07-12T12:00:00.000Z'),
    statusHistory: [],
    deadlineHistory: [],
    deliveries: [],
    flowPulse: { score: 10, lastAlertAt: null },
    ...overrides,
    now
  };
}

describe('FlowPulse', () => {
  it('keeps a healthy order in the stable zone', () => {
    const order = makeOrder();
    const pulse = calculateFlowPulse({
      order,
      auditLogs: [{ createdAt: new Date('2026-07-10T10:00:00.000Z') }],
      staff: { available: true, assignmentsPaused: false, maxActiveOrders: 5 },
      activeStaffOrders: 2,
      now: order.now
    });
    expect(pulse.score).toBeLessThan(30);
    expect(pulse.level).toBe('STABLE');
  });

  it('explains an overdue, unassigned, and unpaid order', () => {
    const order = makeOrder({
      assignedStaffId: null,
      progress: 20,
      payment: { status: PAYMENT_STATUS.WAITING_FOR_PAYMENT },
      deadline: new Date('2026-07-09T12:00:00.000Z'),
      flowPulse: { score: 20, lastAlertAt: null }
    });
    const pulse = calculateFlowPulse({ order, auditLogs: [], now: order.now });
    const codes = pulse.factors.map((factor) => factor.code);
    expect(pulse.score).toBeGreaterThanOrEqual(60);
    expect(codes).toContain('OVERDUE');
    expect(codes).toContain('UNASSIGNED');
    expect(codes).toContain('PAYMENT_UNCONFIRMED');
    expect(pulse.recommendations.length).toBeGreaterThan(0);
  });

  it('becomes critical for a dispute with repeated revisions', () => {
    const revisions = Array.from({ length: 3 }, () => ({ to: ORDER_STATUS.REVISION_REQUESTED }));
    const order = makeOrder({
      status: ORDER_STATUS.DISPUTED,
      statusHistory: revisions,
      assignedStaffId: null,
      deadline: null,
      flowPulse: { score: 15, lastAlertAt: null }
    });
    const pulse = calculateFlowPulse({ order, auditLogs: [], now: order.now });
    expect(pulse.score).toBeGreaterThanOrEqual(80);
    expect(pulse.level).toBe('CRITICAL');
    expect(pulse.trend).toBe('RISING');
  });

  it('prevents repeated alerts during the anti-spam window', () => {
    const now = new Date('2026-07-10T12:00:00.000Z');
    const order = makeOrder({ flowPulse: { score: 85, lastAlertAt: new Date('2026-07-10T10:00:00.000Z') } });
    expect(shouldAlert(order, 75, { score: 85, delta: 10 }, now)).toBe(false);
  });
});
