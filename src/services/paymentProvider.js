const {
  Contract,
  Interface,
  JsonRpcProvider,
  formatEther,
  formatUnits,
  zeroPadValue
} = require('ethers');
const env = require('../config/env');
const { normaliseAddress } = require('./paymentMatching');

const ERC20_ABI = [
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'function balanceOf(address owner) view returns (uint256)'
];
const ERC20_INTERFACE = new Interface(ERC20_ABI);
const TRANSFER_TOPIC = ERC20_INTERFACE.getEvent('Transfer').topicHash;
const providers = new Map();

async function getPaymentProvider(settings) {
  if (!env.evmRpcUrl) {
    throw new Error('EVM_RPC_URL is missing from the environment configuration.');
  }
  const cacheKey = `${env.evmRpcUrl}:${settings.chainId}`;
  if (providers.has(cacheKey)) return providers.get(cacheKey);

  const provider = new JsonRpcProvider(env.evmRpcUrl);
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(settings.chainId)) {
    provider.destroy();
    throw new Error(`RPC chain mismatch. Expected ${settings.chainId}, received ${network.chainId}.`);
  }
  providers.set(cacheKey, provider);
  return provider;
}

function parseErc20Transfers(settings, receipt) {
  const tokenAddress = normaliseAddress(settings.tokenAddress);
  const walletAddress = normaliseAddress(settings.walletAddress);
  const transfers = [];

  for (const log of receipt.logs) {
    if (normaliseAddress(log.address) !== tokenAddress) continue;
    let parsed;
    try {
      parsed = ERC20_INTERFACE.parseLog(log);
    } catch {
      continue;
    }
    if (!parsed || parsed.name !== 'Transfer') continue;
    const from = normaliseAddress(parsed.args.from);
    const to = normaliseAddress(parsed.args.to);
    if (to !== walletAddress) continue;
    const amount = BigInt(parsed.args.value);
    transfers.push({
      assetType: 'ERC20',
      assetSymbol: settings.assetSymbol,
      tokenAddress,
      txHash: receipt.hash,
      logIndex: log.index,
      from,
      to,
      amountAtomic: amount.toString(),
      amountDisplay: formatUnits(amount, settings.assetDecimals),
      blockNumber: receipt.blockNumber,
      blockHash: receipt.blockHash,
      receiptStatus: receipt.status ?? 1
    });
  }
  return transfers;
}

function parseNativeTransfer(settings, transaction, receipt) {
  if (!transaction?.to) return [];
  const to = normaliseAddress(transaction.to);
  if (to !== normaliseAddress(settings.walletAddress)) return [];
  return [{
    assetType: 'NATIVE',
    assetSymbol: settings.assetSymbol,
    tokenAddress: null,
    txHash: transaction.hash,
    logIndex: -1,
    from: normaliseAddress(transaction.from),
    to,
    amountAtomic: transaction.value.toString(),
    amountDisplay: formatUnits(transaction.value, settings.assetDecimals),
    blockNumber: receipt.blockNumber,
    blockHash: receipt.blockHash,
    receiptStatus: receipt.status ?? 1
  }];
}

async function inspectTransaction(settings, txHash) {
  const provider = await getPaymentProvider(settings);
  const [transaction, receipt, currentBlock] = await Promise.all([
    provider.getTransaction(txHash),
    provider.getTransactionReceipt(txHash),
    provider.getBlockNumber()
  ]);
  if (!transaction) return { state: 'UNKNOWN', transfers: [], confirmations: 0 };
  if (!receipt) return { state: 'PENDING', transfers: [], confirmations: 0, transaction };
  const confirmations = Math.max(0, currentBlock - receipt.blockNumber + 1);
  const transfers = settings.assetType === 'ERC20'
    ? parseErc20Transfers(settings, receipt)
    : parseNativeTransfer(settings, transaction, receipt);
  return {
    state: receipt.status === 1 ? 'MINED' : 'REVERTED',
    transaction,
    receipt,
    transfers: transfers.map((transfer) => ({ ...transfer, confirmations })),
    confirmations
  };
}

async function scanIncomingTransfers(settings, fromBlock, toBlock) {
  const provider = await getPaymentProvider(settings);
  const transfers = [];

  if (settings.assetType === 'ERC20') {
    const logs = await provider.getLogs({
      address: settings.tokenAddress,
      fromBlock,
      toBlock,
      topics: [TRANSFER_TOPIC, null, zeroPadValue(settings.walletAddress, 32)]
    });
    const hashes = [...new Set(logs.map((log) => log.transactionHash))];
    for (const hash of hashes) {
      const receipt = await provider.getTransactionReceipt(hash);
      if (!receipt || receipt.status !== 1) continue;
      transfers.push(...parseErc20Transfers(settings, receipt));
    }
    return transfers;
  }

  for (let blockNumber = fromBlock; blockNumber <= toBlock; blockNumber += 1) {
    const block = await provider.getBlock(blockNumber, true);
    if (!block) continue;
    let transactions;
    try {
      transactions = block.prefetchedTransactions;
    } catch {
      transactions = (await Promise.all(block.transactions.map((hash) => provider.getTransaction(hash)))).filter(Boolean);
    }
    for (const transaction of transactions) {
      if (!transaction.to || normaliseAddress(transaction.to) !== normaliseAddress(settings.walletAddress)) continue;
      const receipt = await provider.getTransactionReceipt(transaction.hash);
      if (!receipt || receipt.status !== 1) continue;
      transfers.push(...parseNativeTransfer(settings, transaction, receipt));
    }
  }
  return transfers;
}

async function getWalletBalances(settings) {
  const provider = await getPaymentProvider(settings);
  const [blockNumber, nativeBalance] = await Promise.all([
    provider.getBlockNumber(),
    provider.getBalance(settings.walletAddress)
  ]);
  let trackedBalance = nativeBalance;
  if (settings.assetType === 'ERC20') {
    const contract = new Contract(settings.tokenAddress, ERC20_ABI, provider);
    trackedBalance = await contract.balanceOf(settings.walletAddress);
  }
  return {
    blockNumber,
    nativeBalanceAtomic: nativeBalance.toString(),
    nativeBalanceDisplay: formatEther(nativeBalance),
    trackedBalanceAtomic: trackedBalance.toString(),
    trackedBalanceDisplay: formatUnits(trackedBalance, settings.assetDecimals)
  };
}

module.exports = {
  ERC20_ABI,
  getPaymentProvider,
  getWalletBalances,
  inspectTransaction,
  parseErc20Transfers,
  parseNativeTransfer,
  scanIncomingTransfers
};
