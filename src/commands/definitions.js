const { ChannelType, SlashCommandBuilder } = require('discord.js');
const { ORDER_STATUS, STATUS_LABELS } = require('../config/constants');

const statusChoices = Object.values(ORDER_STATUS).map((value) => ({
  name: STATUS_LABELS[value],
  value
}));

const commands = [
  new SlashCommandBuilder()
    .setName('shop')
    .setDescription('Configure the DealFlow shop')
    .addSubcommand((subcommand) => subcommand
      .setName('setup')
      .setDescription('Create or update the main shop configuration')
      .addStringOption((option) => option.setName('name').setDescription('Shop name').setRequired(true).setMaxLength(80))
      .addRoleOption((option) => option.setName('staff_role').setDescription('Staff role'))
      .addRoleOption((option) => option.setName('manager_role').setDescription('Manager role'))
      .addRoleOption((option) => option.setName('moderator_role').setDescription('Dispute moderator role'))
      .addChannelOption((option) => option.setName('order_category').setDescription('Existing order category').addChannelTypes(ChannelType.GuildCategory))
      .addChannelOption((option) => option.setName('dispute_category').setDescription('Existing dispute category').addChannelTypes(ChannelType.GuildCategory))
      .addChannelOption((option) => option.setName('management_channel').setDescription('Private management channel').addChannelTypes(ChannelType.GuildText))
      .addChannelOption((option) => option.setName('review_channel').setDescription('Verified review channel').addChannelTypes(ChannelType.GuildText))
      .addStringOption((option) => option.setName('terms').setDescription('Shop terms').setMaxLength(4000))),

  new SlashCommandBuilder()
    .setName('product')
    .setDescription('Manage products and services')
    .addSubcommand((subcommand) => subcommand
      .setName('create')
      .setDescription('Create a product or service')
      .addStringOption((option) => option.setName('name').setDescription('Product name').setRequired(true).setMaxLength(80))
      .addStringOption((option) => option.setName('description').setDescription('Product description').setRequired(true).setMaxLength(1000))
      .addNumberOption((option) => option.setName('price').setDescription('Base price').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('currency').setDescription('Currency code').setMaxLength(5))
      .addStringOption((option) => option.setName('category').setDescription('Product category').setMaxLength(50))
      .addStringOption((option) => option.setName('product_type').setDescription('Product type').addChoices(
        { name: 'Service', value: 'SERVICE' },
        { name: 'Digital product', value: 'DIGITAL' },
        { name: 'Commission', value: 'COMMISSION' },
        { name: 'Subscription', value: 'SUBSCRIPTION' }
      ))
      .addIntegerOption((option) => option.setName('subscription_days').setDescription('Subscription interval in days').setMinValue(1).setMaxValue(3660)))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List active products'))
    .addSubcommand((subcommand) => subcommand.setName('edit').setDescription('Edit a product')
      .addStringOption((option) => option.setName('product_id').setDescription('Product database ID').setRequired(true))
      .addStringOption((option) => option.setName('name').setDescription('New name').setMaxLength(80))
      .addStringOption((option) => option.setName('description').setDescription('New description').setMaxLength(1000))
      .addNumberOption((option) => option.setName('price').setDescription('New base price').setMinValue(0))
      .addStringOption((option) => option.setName('category').setDescription('New category').setMaxLength(50))
      .addBooleanOption((option) => option.setName('active').setDescription('Product availability'))),

  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('Publish the customer order panel')
    .addSubcommand((subcommand) => subcommand
      .setName('publish')
      .setDescription('Publish the panel in a Discord channel')
      .addChannelOption((option) => option.setName('channel').setDescription('Destination channel').setRequired(true).addChannelTypes(ChannelType.GuildText))),

  new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Manage DealFlow staff')
    .addSubcommand((subcommand) => subcommand
      .setName('add')
      .setDescription('Add or update a staff member')
      .addUserOption((option) => option.setName('member').setDescription('Staff member').setRequired(true))
      .addStringOption((option) => option.setName('specialties').setDescription('Comma-separated specialties'))
      .addIntegerOption((option) => option.setName('max_active').setDescription('Maximum active orders').setMinValue(1).setMaxValue(100)))
    .addSubcommand((subcommand) => subcommand.setName('availability').setDescription('Update staff availability and assignment rules')
      .addUserOption((option) => option.setName('member').setDescription('Staff member').setRequired(true))
      .addBooleanOption((option) => option.setName('available').setDescription('Currently available').setRequired(true))
      .addBooleanOption((option) => option.setName('paused').setDescription('Pause automatic assignments').setRequired(true))
      .addIntegerOption((option) => option.setName('priority').setDescription('Manual assignment priority').setMinValue(-100).setMaxValue(100))
      .addStringOption((option) => option.setName('languages').setDescription('Comma-separated languages').setMaxLength(300)))
    .addSubcommand((subcommand) => subcommand.setName('profile').setDescription('View a staff performance profile')
      .addUserOption((option) => option.setName('member').setDescription('Staff member').setRequired(true))),

  new SlashCommandBuilder()
    .setName('order')
    .setDescription('Manage an order')
    .addSubcommand((subcommand) => subcommand
      .setName('view').setDescription('View an order')
      .addStringOption((option) => option.setName('id').setDescription('Example: DF-0001').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('assign').setDescription('Assign a staff member')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addUserOption((option) => option.setName('member').setDescription('Staff member').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('autoassign').setDescription('Automatically select the best available staff member')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('pulse').setDescription('Analyze operational risk and recommended actions')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('status').setDescription('Change the order status')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('status').setDescription('New status').setRequired(true).addChoices(...statusChoices))
      .addStringOption((option) => option.setName('reason').setDescription('Reason for the change').setMaxLength(500)))
    .addSubcommand((subcommand) => subcommand
      .setName('progress').setDescription('Update order progress')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addIntegerOption((option) => option.setName('value').setDescription('Progress from 0 to 100').setRequired(true).setMinValue(0).setMaxValue(100)))
    .addSubcommand((subcommand) => subcommand
      .setName('deadline').setDescription('Set or extend the deadline')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('date').setDescription('ISO date, for example 2026-07-15 18:00').setRequired(true))
      .addStringOption((option) => option.setName('reason').setDescription('Required explanation').setRequired(true).setMaxLength(500)))
    .addSubcommand((subcommand) => subcommand
      .setName('complete').setDescription('Complete the order and generate its Deal Passport')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('cancel').setDescription('Cancel an order and release reserved inventory')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('reason').setDescription('Required cancellation reason').setRequired(true).setMaxLength(500))),

  new SlashCommandBuilder()
    .setName('payment')
    .setDescription('Configure and track payments')
    .addSubcommand((subcommand) => subcommand
      .setName('setup')
      .setDescription('Configure automatic EVM wallet tracking')
      .addStringOption((option) => option.setName('network').setDescription('Network name').setRequired(true).setMaxLength(50))
      .addIntegerOption((option) => option.setName('chain_id').setDescription('EVM chain ID').setRequired(true).setMinValue(1))
      .addStringOption((option) => option.setName('wallet').setDescription('Receiving wallet address').setRequired(true).setMaxLength(42))
      .addStringOption((option) => option.setName('asset_type').setDescription('Tracked asset type').setRequired(true).addChoices(
        { name: 'Native currency', value: 'NATIVE' },
        { name: 'ERC-20 token', value: 'ERC20' }
      ))
      .addStringOption((option) => option.setName('symbol').setDescription('Asset symbol, for example ETH or USDC').setRequired(true).setMaxLength(12))
      .addIntegerOption((option) => option.setName('decimals').setDescription('Asset decimal places').setRequired(true).setMinValue(0).setMaxValue(36))
      .addStringOption((option) => option.setName('token_contract').setDescription('Required for ERC-20 tokens').setMaxLength(42))
      .addIntegerOption((option) => option.setName('confirmations').setDescription('Required block confirmations').setMinValue(1).setMaxValue(100))
      .addBooleanOption((option) => option.setName('fingerprint').setDescription('Add a unique atomic amount suffix'))
      .addIntegerOption((option) => option.setName('fingerprint_digits').setDescription('Atomic fingerprint digits').setMinValue(1).setMaxValue(5))
      .addIntegerOption((option) => option.setName('tolerance_bps').setDescription('Underpayment tolerance in basis points').setMinValue(0).setMaxValue(500))
      .addIntegerOption((option) => option.setName('block_batch').setDescription('Blocks scanned per cycle').setMinValue(1).setMaxValue(250))
      .addStringOption((option) => option.setName('explorer_url').setDescription('Transaction URL containing {hash}').setMaxLength(500)))
    .addSubcommand((subcommand) => subcommand
      .setName('request').setDescription('Create an automatic payment request')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('amount').setDescription('Amount in the configured asset').setRequired(true).setMaxLength(80))
      .addStringOption((option) => option.setName('sender').setDescription('Optional expected payer wallet').setMaxLength(42))
      .addIntegerOption((option) => option.setName('expires_minutes').setDescription('Expiration time in minutes').setMinValue(5).setMaxValue(10080)))
    .addSubcommand((subcommand) => subcommand
      .setName('status').setDescription('Show the latest payment tracker for an order')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('verify').setDescription('Verify a transaction hash against an order payment')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('transaction_hash').setDescription('EVM transaction hash').setRequired(true).setMaxLength(66)))
    .addSubcommand((subcommand) => subcommand
      .setName('wallet').setDescription('Show the read-only wallet tracker')
      .addBooleanOption((option) => option.setName('refresh').setDescription('Refresh balances from the RPC endpoint')))
    .addSubcommand((subcommand) => subcommand
      .setName('unmatched').setDescription('List incoming transfers not linked to an order'))
    .addSubcommand((subcommand) => subcommand
      .setName('reconcile').setDescription('Link an unmatched transaction to an existing payment request')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('transaction_hash').setDescription('EVM transaction hash').setRequired(true).setMaxLength(66)))
    .addSubcommand((subcommand) => subcommand
      .setName('confirm').setDescription('Manually confirm a non-automatic payment')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addNumberOption((option) => option.setName('amount').setDescription('Confirmed amount').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('currency').setDescription('Currency').setRequired(true).setMaxLength(5))
      .addStringOption((option) => option.setName('method').setDescription('Payment method').setRequired(true).setMaxLength(50))
      .addStringOption((option) => option.setName('reference').setDescription('Optional reference').setMaxLength(100)))
    .addSubcommand((subcommand) => subcommand
      .setName('refund').setDescription('Record a manual refund')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addNumberOption((option) => option.setName('amount').setDescription('Refunded amount').setRequired(true).setMinValue(0.01))
      .addStringOption((option) => option.setName('reason').setDescription('Required refund reason').setRequired(true).setMaxLength(500))),

  new SlashCommandBuilder()
    .setName('delivery')
    .setDescription('Deliver products directly in Discord')
    .addSubcommand((subcommand) => subcommand
      .setName('send').setDescription('Send a new delivery version')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addAttachmentOption((option) => option.setName('file').setDescription('Delivery file'))
      .addStringOption((option) => option.setName('text').setDescription('Delivery text, link, key, or code').setMaxLength(2000))
      .addBooleanOption((option) => option.setName('final').setDescription('Mark as the final version'))),

  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Show business statistics inside Discord')
    .addSubcommand((subcommand) => subcommand.setName('overview').setDescription('Show the shop overview'))
    .addSubcommand((subcommand) => subcommand.setName('products').setDescription('Compare product performance'))
    .addSubcommand((subcommand) => subcommand.setName('staff').setDescription('Compare staff operations'))
    .addSubcommand((subcommand) => subcommand.setName('monthly').setDescription('Show monthly order and revenue trends')
      .addIntegerOption((option) => option.setName('months').setDescription('Number of months').setMinValue(1).setMaxValue(36)))
    .addSubcommand((subcommand) => subcommand.setName('export').setDescription('Export commerce data as a Discord CSV attachment')
      .addStringOption((option) => option.setName('type').setDescription('Dataset').setRequired(true).addChoices(
        { name: 'Orders', value: 'ORDERS' },
        { name: 'Customers', value: 'CUSTOMERS' },
        { name: 'Invoices', value: 'INVOICES' }
      ))),

  new SlashCommandBuilder()
    .setName('passport')
    .setDescription('Verify a Deal Passport')
    .addSubcommand((subcommand) => subcommand
      .setName('verify').setDescription('Verify a Deal Passport code')
      .addStringOption((option) => option.setName('code').setDescription('Example: DFP-AB12CD34').setRequired(true).setMaxLength(20))),

  new SlashCommandBuilder()
    .setName('commerce').setDescription('Configure commerce, tax, and loyalty rules')
    .addSubcommand((subcommand) => subcommand.setName('setup').setDescription('Configure the commerce engine')
      .addStringOption((option) => option.setName('base_currency').setDescription('Base currency such as EUR').setRequired(true).setMaxLength(12))
      .addNumberOption((option) => option.setName('tax_percent').setDescription('Default tax percentage').setRequired(true).setMinValue(0).setMaxValue(100))
      .addNumberOption((option) => option.setName('points_per_unit').setDescription('Loyalty points per currency unit').setMinValue(0).setMaxValue(10000))),

  new SlashCommandBuilder()
    .setName('currency').setDescription('Manage shop currency conversions')
    .addSubcommand((subcommand) => subcommand.setName('set').setDescription('Set a manual conversion rate')
      .addStringOption((option) => option.setName('from').setDescription('Source currency').setRequired(true).setMaxLength(12))
      .addStringOption((option) => option.setName('to').setDescription('Target currency').setRequired(true).setMaxLength(12))
      .addNumberOption((option) => option.setName('rate').setDescription('Target units for one source unit').setRequired(true).setMinValue(0.000000000001))
      .addIntegerOption((option) => option.setName('fee_bps').setDescription('Conversion fee in basis points').setMinValue(0).setMaxValue(5000))
      .addStringOption((option) => option.setName('expires_at').setDescription('Optional future expiration date')))
    .addSubcommand((subcommand) => subcommand.setName('convert').setDescription('Convert an amount using a locked shop rate')
      .addNumberOption((option) => option.setName('amount').setDescription('Amount to convert').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('from').setDescription('Source currency').setRequired(true).setMaxLength(12))
      .addStringOption((option) => option.setName('to').setDescription('Target currency').setRequired(true).setMaxLength(12)))
    .addSubcommand((subcommand) => subcommand.setName('lock').setDescription('Convert and lock an order total')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('to').setDescription('Target currency').setRequired(true).setMaxLength(12)))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List configured conversion rates')),

  new SlashCommandBuilder()
    .setName('coupon').setDescription('Manage coupons and promotions')
    .addSubcommand((subcommand) => subcommand.setName('create').setDescription('Create a coupon')
      .addStringOption((option) => option.setName('code').setDescription('Coupon code').setRequired(true).setMaxLength(32))
      .addStringOption((option) => option.setName('type').setDescription('Discount type').setRequired(true).addChoices({ name: 'Percentage', value: 'PERCENT' }, { name: 'Fixed amount', value: 'FIXED' }))
      .addNumberOption((option) => option.setName('value').setDescription('Discount value').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('currency').setDescription('Required for fixed coupons').setMaxLength(12))
      .addNumberOption((option) => option.setName('minimum').setDescription('Minimum subtotal').setMinValue(0))
      .addIntegerOption((option) => option.setName('maximum_uses').setDescription('Maximum total uses').setMinValue(1))
      .addStringOption((option) => option.setName('expires_at').setDescription('Optional future expiration date'))
      .addStringOption((option) => option.setName('description').setDescription('Internal description').setMaxLength(300)))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List coupons')),

  new SlashCommandBuilder()
    .setName('quote').setDescription('Create and manage customer quotes')
    .addSubcommand((subcommand) => subcommand.setName('create').setDescription('Create a versioned quote for an order')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addNumberOption((option) => option.setName('amount').setDescription('Subtotal before discount and tax').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('currency').setDescription('Quote currency').setRequired(true).setMaxLength(12))
      .addStringOption((option) => option.setName('coupon').setDescription('Optional coupon code').setMaxLength(32))
      .addNumberOption((option) => option.setName('tax_percent').setDescription('Override tax percentage').setMinValue(0).setMaxValue(100))
      .addIntegerOption((option) => option.setName('valid_hours').setDescription('Quote validity in hours').setMinValue(1).setMaxValue(720))
      .addIntegerOption((option) => option.setName('revisions').setDescription('Included revision limit').setMinValue(0).setMaxValue(100))
      .addStringOption((option) => option.setName('terms').setDescription('Quote-specific terms').setMaxLength(2000)))
    .addSubcommand((subcommand) => subcommand.setName('view').setDescription('View the latest quote for an order')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('milestone').setDescription('Manage staged order payments')
    .addSubcommand((subcommand) => subcommand.setName('add').setDescription('Add a payment milestone')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('name').setDescription('Milestone name').setRequired(true).setMaxLength(100))
      .addNumberOption((option) => option.setName('amount').setDescription('Milestone amount').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('deadline').setDescription('Optional future deadline')))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('View order milestones')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('request').setDescription('Request payment for a milestone')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addIntegerOption((option) => option.setName('number').setDescription('Milestone number').setRequired(true).setMinValue(1))
      .addIntegerOption((option) => option.setName('expires_minutes').setDescription('Payment request lifetime').setMinValue(5).setMaxValue(10080)))
    .addSubcommand((subcommand) => subcommand.setName('approve').setDescription('Approve a completed milestone')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addIntegerOption((option) => option.setName('number').setDescription('Milestone number').setRequired(true).setMinValue(1))),

  new SlashCommandBuilder()
    .setName('invoice').setDescription('Generate and view Discord invoices')
    .addSubcommand((subcommand) => subcommand.setName('create').setDescription('Issue an invoice from an order')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('view').setDescription('View an invoice')
      .addStringOption((option) => option.setName('invoice_id').setDescription('Invoice ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('conversion').setDescription('Analyze the Discord sales funnel')
    .addSubcommand((subcommand) => subcommand.setName('overview').setDescription('Show funnel conversion metrics')
      .addIntegerOption((option) => option.setName('days').setDescription('Reporting period').setMinValue(1).setMaxValue(3650))),

  new SlashCommandBuilder()
    .setName('customer').setDescription('View CRM and TrustGraph profiles')
    .addSubcommand((subcommand) => subcommand.setName('profile').setDescription('View a customer profile')
      .addUserOption((option) => option.setName('member').setDescription('Defaults to yourself')))
    .addSubcommand((subcommand) => subcommand.setName('update').setDescription('Update CRM preferences and tags')
      .addUserOption((option) => option.setName('member').setDescription('Customer').setRequired(true))
      .addStringOption((option) => option.setName('language').setDescription('Preferred language').setMaxLength(20))
      .addStringOption((option) => option.setName('timezone').setDescription('Customer timezone').setMaxLength(80))
      .addStringOption((option) => option.setName('tags').setDescription('Comma-separated internal tags').setMaxLength(500)))
    .addSubcommand((subcommand) => subcommand.setName('block').setDescription('Allow or block new orders')
      .addUserOption((option) => option.setName('member').setDescription('Customer').setRequired(true))
      .addBooleanOption((option) => option.setName('blocked').setDescription('Block new orders').setRequired(true))
      .addStringOption((option) => option.setName('reason').setDescription('Audit reason').setRequired(true).setMaxLength(200)))
    .addSubcommand((subcommand) => subcommand.setName('note').setDescription('Add an internal CRM note')
      .addUserOption((option) => option.setName('member').setDescription('Customer').setRequired(true))
      .addStringOption((option) => option.setName('content').setDescription('Private note').setRequired(true).setMaxLength(1000))),

  new SlashCommandBuilder()
    .setName('loyalty').setDescription('Manage loyalty balances')
    .addSubcommand((subcommand) => subcommand.setName('adjust').setDescription('Adjust customer loyalty points')
      .addUserOption((option) => option.setName('member').setDescription('Customer').setRequired(true))
      .addIntegerOption((option) => option.setName('points').setDescription('Positive or negative adjustment').setRequired(true).setMinValue(-1000000).setMaxValue(1000000))
      .addStringOption((option) => option.setName('reason').setDescription('Required audit reason').setRequired(true).setMaxLength(200))),

  new SlashCommandBuilder()
    .setName('inventory').setDescription('Manage stock and encrypted license keys')
    .addSubcommand((subcommand) => subcommand.setName('setup').setDescription('Configure product inventory')
      .addStringOption((option) => option.setName('product').setDescription('Product name or database ID').setRequired(true))
      .addStringOption((option) => option.setName('mode').setDescription('Inventory mode').setRequired(true).addChoices({ name: 'Counted stock', value: 'COUNTED' }, { name: 'License keys', value: 'LICENSE_KEYS' }))
      .addIntegerOption((option) => option.setName('quantity').setDescription('Counted quantity').setMinValue(0))
      .addIntegerOption((option) => option.setName('low_stock').setDescription('Low-stock threshold').setMinValue(0)))
    .addSubcommand((subcommand) => subcommand.setName('add-key').setDescription('Add an encrypted license key')
      .addStringOption((option) => option.setName('product').setDescription('Product name or database ID').setRequired(true))
      .addStringOption((option) => option.setName('key').setDescription('Secret key to encrypt').setRequired(true).setMaxLength(1000)))
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('View inventory without exposing secrets')
      .addStringOption((option) => option.setName('product').setDescription('Product name or database ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('deliver').setDescription('Deliver the next encrypted license key')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('subscription').setDescription('Manage recurring shop services')
    .addSubcommand((subcommand) => subcommand.setName('create').setDescription('Create a recurring subscription record')
      .addUserOption((option) => option.setName('member').setDescription('Customer').setRequired(true))
      .addStringOption((option) => option.setName('name').setDescription('Subscription name').setRequired(true).setMaxLength(100))
      .addNumberOption((option) => option.setName('amount').setDescription('Recurring amount').setRequired(true).setMinValue(0))
      .addStringOption((option) => option.setName('currency').setDescription('Currency').setRequired(true).setMaxLength(12))
      .addIntegerOption((option) => option.setName('interval_days').setDescription('Billing interval in days').setRequired(true).setMinValue(1).setMaxValue(3660))
      .addStringOption((option) => option.setName('next_billing').setDescription('First future billing date').setRequired(true))
      .addIntegerOption((option) => option.setName('grace_days').setDescription('Grace period').setMinValue(0).setMaxValue(90)))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List subscriptions')
      .addUserOption((option) => option.setName('member').setDescription('Optional customer filter')))
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('Change a subscription status')
      .addStringOption((option) => option.setName('subscription_id').setDescription('Subscription database ID').setRequired(true))
      .addStringOption((option) => option.setName('status').setDescription('New status').setRequired(true).addChoices({ name: 'Active', value: 'ACTIVE' }, { name: 'Paused', value: 'PAUSED' }, { name: 'Past due', value: 'PAST_DUE' }, { name: 'Cancelled', value: 'CANCELLED' })))
    .addSubcommand((subcommand) => subcommand.setName('renew').setDescription('Advance the next billing date')
      .addStringOption((option) => option.setName('subscription_id').setDescription('Subscription database ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('campaign').setDescription('Manage marketing attribution')
    .addSubcommand((subcommand) => subcommand.setName('apply').setDescription('Apply a coupon, campaign, or affiliate code to your next order')
      .addStringOption((option) => option.setName('code').setDescription('Promotion or referral code').setRequired(true).setMaxLength(32)))
    .addSubcommand((subcommand) => subcommand.setName('create').setDescription('Create a campaign')
      .addStringOption((option) => option.setName('code').setDescription('Campaign code').setRequired(true).setMaxLength(32))
      .addStringOption((option) => option.setName('name').setDescription('Campaign name').setRequired(true).setMaxLength(100))
      .addStringOption((option) => option.setName('coupon').setDescription('Optional coupon code').setMaxLength(32))
      .addStringOption((option) => option.setName('ends_at').setDescription('Optional future end date')))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List campaigns'))
    .addSubcommand((subcommand) => subcommand.setName('stats').setDescription('View campaign conversion performance')
      .addStringOption((option) => option.setName('code').setDescription('Campaign code').setRequired(true).setMaxLength(32)))
    .addSubcommand((subcommand) => subcommand.setName('attribute').setDescription('Attribute an order to marketing codes')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('campaign').setDescription('Campaign code').setMaxLength(32))
      .addStringOption((option) => option.setName('affiliate').setDescription('Affiliate code').setMaxLength(32))),

  new SlashCommandBuilder()
    .setName('affiliate').setDescription('Manage affiliate partners')
    .addSubcommand((subcommand) => subcommand.setName('register').setDescription('Register or update an affiliate')
      .addUserOption((option) => option.setName('member').setDescription('Affiliate member').setRequired(true))
      .addStringOption((option) => option.setName('code').setDescription('Unique affiliate code').setRequired(true).setMaxLength(32))
      .addIntegerOption((option) => option.setName('commission_bps').setDescription('Commission in basis points').setMinValue(0).setMaxValue(10000)))
    .addSubcommand((subcommand) => subcommand.setName('stats').setDescription('View affiliate performance')
      .addUserOption((option) => option.setName('member').setDescription('Affiliate member').setRequired(true))),

  new SlashCommandBuilder()
    .setName('revision').setDescription('Manage structured order revisions')
    .addSubcommand((subcommand) => subcommand.setName('request').setDescription('Request a structured revision')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('reason').setDescription('Revision reason').setRequired(true).setMaxLength(500))
      .addStringOption((option) => option.setName('changes').setDescription('Requested changes').setRequired(true).setMaxLength(2000))
      .addStringOption((option) => option.setName('new_deadline').setDescription('Optional proposed deadline')))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('View order revisions')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('Update a revision status')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addIntegerOption((option) => option.setName('number').setDescription('Revision number').setRequired(true).setMinValue(1))
      .addStringOption((option) => option.setName('status').setDescription('New revision status').setRequired(true).addChoices(
        { name: 'Requested', value: 'REQUESTED' },
        { name: 'In progress', value: 'IN_PROGRESS' },
        { name: 'Ready', value: 'READY' },
        { name: 'Accepted', value: 'ACCEPTED' },
        { name: 'Rejected', value: 'REJECTED' }
      ))
      .addStringOption((option) => option.setName('new_deadline').setDescription('Optional revised deadline'))),

  new SlashCommandBuilder()
    .setName('dispute').setDescription('Review structured dispute information')
    .addSubcommand((subcommand) => subcommand.setName('summary').setDescription('Generate a neutral case summary')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('view').setDescription('View the private dispute record')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('support').setDescription('Use the Discord-native support center')
    .addSubcommand((subcommand) => subcommand.setName('article-add').setDescription('Create or update a support article')
      .addStringOption((option) => option.setName('question').setDescription('FAQ question').setRequired(true).setMaxLength(300))
      .addStringOption((option) => option.setName('answer').setDescription('FAQ answer').setRequired(true).setMaxLength(3000))
      .addStringOption((option) => option.setName('tags').setDescription('Comma-separated search tags').setMaxLength(500)))
    .addSubcommand((subcommand) => subcommand.setName('search').setDescription('Search the shop knowledge base')
      .addStringOption((option) => option.setName('query').setDescription('Search terms').setRequired(true).setMaxLength(100)))
    .addSubcommand((subcommand) => subcommand.setName('open').setDescription('Open a private support ticket')
      .addStringOption((option) => option.setName('subject').setDescription('Short subject').setRequired(true).setMaxLength(120))
      .addStringOption((option) => option.setName('details').setDescription('Problem details').setRequired(true).setMaxLength(3000))
      .addStringOption((option) => option.setName('priority').setDescription('Priority').addChoices({ name: 'Low', value: 'LOW' }, { name: 'Normal', value: 'NORMAL' }, { name: 'High', value: 'HIGH' }, { name: 'Urgent', value: 'URGENT' })))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List active support tickets'))
    .addSubcommand((subcommand) => subcommand.setName('respond').setDescription('Record the first staff response')
      .addStringOption((option) => option.setName('ticket_id').setDescription('Ticket ID').setRequired(true))
      .addStringOption((option) => option.setName('message').setDescription('Response sent to the customer').setRequired(true).setMaxLength(2000)))
    .addSubcommand((subcommand) => subcommand.setName('close').setDescription('Resolve a support ticket')
      .addStringOption((option) => option.setName('ticket_id').setDescription('Ticket ID').setRequired(true))
      .addStringOption((option) => option.setName('resolution').setDescription('Resolution summary').setRequired(true).setMaxLength(2000))),

  new SlashCommandBuilder()
    .setName('workflow').setDescription('Manage custom order statuses')
    .addSubcommand((subcommand) => subcommand.setName('add').setDescription('Create or update a custom status')
      .addStringOption((option) => option.setName('key').setDescription('Unique status key').setRequired(true).setMaxLength(32))
      .addStringOption((option) => option.setName('label').setDescription('Customer-facing label').setRequired(true).setMaxLength(80))
      .addBooleanOption((option) => option.setName('notify_customer').setDescription('Mention the customer when applied')))
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('List core and custom statuses'))
    .addSubcommand((subcommand) => subcommand.setName('remove').setDescription('Remove a custom status')
      .addStringOption((option) => option.setName('key').setDescription('Custom status key').setRequired(true).setMaxLength(32)))
    .addSubcommand((subcommand) => subcommand.setName('apply').setDescription('Apply a custom status to an order')
      .addStringOption((option) => option.setName('id').setDescription('Order ID').setRequired(true))
      .addStringOption((option) => option.setName('key').setDescription('Custom status key').setRequired(true).setMaxLength(32))
      .addStringOption((option) => option.setName('reason').setDescription('Optional reason').setMaxLength(500)))
].map((command) => command.toJSON());

module.exports = { commands };
