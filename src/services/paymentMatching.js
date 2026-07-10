const { formatUnits, getAddress, isHexString, parseUnits } = require('ethers');

function normaliseAddress(address) {
  return getAddress(address).toLowerCase();
}

function isTransactionHash(value) {
  return typeof value === 'string' && isHexString(value, 32);
}

function createPaymentFingerprint({ baseAmountDisplay, decimals, sequence, digits = 3, enabled = true }) {
  const baseAmountAtomic = parseUnits(String(baseAmountDisplay), decimals);
  if (baseAmountAtomic <= 0n) throw new Error('The payment amount must be greater than zero.');
  const safeDigits = Math.max(1, Math.min(5, Number(digits) || 3));
  const fingerprintRange = (10n ** BigInt(safeDigits)) - 1n;
  const fingerprintAtomic = enabled
    ? (BigInt(sequence) % fingerprintRange) + 1n
    : 0n;
  const expectedAmountAtomic = baseAmountAtomic + fingerprintAtomic;
  return {
    baseAmountAtomic: baseAmountAtomic.toString(),
    expectedAmountAtomic: expectedAmountAtomic.toString(),
    fingerprintAtomic: fingerprintAtomic.toString(),
    baseAmountDisplay: formatUnits(baseAmountAtomic, decimals),
    expectedAmountDisplay: formatUnits(expectedAmountAtomic, decimals)
  };
}

function minimumAcceptedAtomic(expectedAmountAtomic, toleranceBps = 0) {
  const expected = BigInt(expectedAmountAtomic);
  const tolerance = BigInt(Math.max(0, Math.min(500, Number(toleranceBps) || 0)));
  return (expected * (10_000n - tolerance)) / 10_000n;
}

function classifyPaymentAmount(detectedAmountAtomic, expectedAmountAtomic, toleranceBps = 0) {
  const detected = BigInt(detectedAmountAtomic);
  const expected = BigInt(expectedAmountAtomic);
  const minimum = minimumAcceptedAtomic(expectedAmountAtomic, toleranceBps);
  if (detected < minimum) return 'UNDERPAID';
  if (detected > expected) return 'OVERPAID';
  return 'EXACT';
}

function transferMatchesIntent(transfer, intent) {
  if (normaliseAddress(transfer.to) !== normaliseAddress(intent.receivingAddress)) return false;
  if (intent.expectedSenderAddress
    && normaliseAddress(transfer.from) !== normaliseAddress(intent.expectedSenderAddress)) return false;
  if (intent.assetType !== transfer.assetType) return false;
  if (intent.assetType === 'ERC20'
    && normaliseAddress(intent.tokenAddress) !== normaliseAddress(transfer.tokenAddress)) return false;
  return classifyPaymentAmount(
    transfer.amountAtomic,
    intent.expectedAmountAtomic,
    intent.toleranceBps
  ) === 'EXACT';
}

function selectUniqueIntentForTransfer(transfer, intents) {
  const matches = intents.filter((intent) => transferMatchesIntent(transfer, intent));
  return matches.length === 1 ? matches[0] : null;
}

module.exports = {
  classifyPaymentAmount,
  createPaymentFingerprint,
  isTransactionHash,
  minimumAcceptedAtomic,
  normaliseAddress,
  selectUniqueIntentForTransfer,
  transferMatchesIntent
};
