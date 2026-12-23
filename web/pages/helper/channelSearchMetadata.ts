/** Stable identifiers for the upstream providers approved for channel search. */
export type UpstreamId =
  | 'futurepay'
  | 'keypay'
  | 'ezpay'
  | 'cmoney'
  | 'hongyunpay'
  | 'worldpay'
  | 'ec'
  | 'linepay';

/** Stable identifiers for approved product lines. */
export type ProductLineId = 'loki';

/** Stable identifiers for payment products approved in the channel search design. */
export type PaymentProductId =
  | 'affirm'
  | 'alipay'
  | 'wechat'
  | 'upop'
  | 'wxh5'
  | 'wxqr'
  | 'jcb'
  | 'paypay'
  | 'intercard'
  | 'line_pay'
  | 'rabbit_line_pay'
  | 'bkash'
  | 'imps'
  | 'upi'
  | 'nequi'
  | 'pse'
  | 'spei'
  | 'pix'
  | 'fpx'
  | 'tng'
  | 'boost'
  | 'dana'
  | 'duitnow_qr'
  | 'kplus'
  | 'tmn'
  | 'skrill'
  | 'cash'
  | 'cash_app'
  | 'gcash'
  | 'bank_transfer'
  | 'mobile_money'
  | 'south_africa_cards'
  | 'google_pay'
  | 'apple_pay';

/**
 * One approved upstream, optional product line, and payment product relationship.
 *
 * @property upstreamId Stable upstream identifier.
 * @property upstreamDisplayName Searchable and display name for the upstream.
 * @property productLineId Optional stable product line identifier.
 * @property productLineDisplayName Searchable and display name for the product line.
 * @property paymentProductId Stable payment product identifier shared across channel variants.
 * @property paymentProductDisplayName Searchable and display name for the payment product.
 */
export type ChannelSearchRelation = Readonly<{
  upstreamId: UpstreamId;
  upstreamDisplayName: string;
  paymentProductId: PaymentProductId;
  paymentProductDisplayName: string;
}> & (
  | Readonly<{
      productLineId?: undefined;
      productLineDisplayName?: undefined;
    }>
  | Readonly<{
      productLineId: ProductLineId;
      productLineDisplayName: string;
    }>
);

/**
 * Search-only identifiers attached to one operation-scoped channel.
 *
 * @property relations Independently searchable upstream/product relationships.
 * @property aliases User-approved extra search terms; empty for the first release.
 */
export type ChannelSearchMetadata = Readonly<{
  relations: readonly ChannelSearchRelation[];
  aliases: readonly string[];
}>;

/**
 * A group of channels that share one approved search relation.
 * A channel may occur in multiple mappings to collect multiple relations.
 */
export type ChannelSearchMapping = Readonly<{
  channels: readonly string[];
  relation: ChannelSearchRelation;
}>;

type ProductLine = readonly [ProductLineId, string];

const createRelation = (
  upstreamId: UpstreamId,
  upstreamDisplayName: string,
  paymentProductId: PaymentProductId,
  paymentProductDisplayName: string,
  productLine?: ProductLine,
): ChannelSearchRelation => {
  const base = {
    upstreamId,
    upstreamDisplayName,
    paymentProductId,
    paymentProductDisplayName,
  };

  return Object.freeze(
    productLine
      ? {
          ...base,
          productLineId: productLine[0],
          productLineDisplayName: productLine[1],
        }
      : base,
  );
};

const relationKey = ({
  upstreamId,
  upstreamDisplayName,
  productLineId,
  productLineDisplayName,
  paymentProductId,
  paymentProductDisplayName,
}: ChannelSearchRelation): string =>
  JSON.stringify([
    upstreamId,
    upstreamDisplayName,
    productLineId ?? null,
    productLineDisplayName ?? null,
    paymentProductId,
    paymentProductDisplayName,
  ]);

type MutableRegistryEntry = {
  relations: ChannelSearchRelation[];
  relationKeys: Set<string>;
};

/**
 * Builds an immutable channel registry, collecting relations for repeated channel IDs.
 *
 * @param mappings Channel groups and their approved search relations.
 * @returns An immutable registry keyed by channel ID.
 * @throws {TypeError} When a channel is mapped to the same relation more than once.
 */
export const createChannelSearchRegistry = (
  mappings: readonly ChannelSearchMapping[],
): Readonly<Record<string, ChannelSearchMetadata>> => {
  const registry: Record<string, MutableRegistryEntry> = Object.create(null);

  for (const { channels, relation } of mappings) {
    const key = relationKey(relation);

    for (const channel of channels) {
      const entry = registry[channel] ?? { relations: [], relationKeys: new Set<string>() };

      if (entry.relationKeys.has(key)) {
        throw new TypeError(`Duplicate channel search relation for ${channel}.`);
      }

      entry.relations.push(relation);
      entry.relationKeys.add(key);
      registry[channel] = entry;
    }
  }

  const immutableRegistry: Record<string, ChannelSearchMetadata> = Object.create(null);

  for (const [channel, { relations }] of Object.entries(registry)) {
    immutableRegistry[channel] = Object.freeze({
      relations: Object.freeze(relations),
      aliases: Object.freeze([] as string[]),
    });
  }

  return Object.freeze(immutableRegistry);
};

const loki = ['loki', 'Loki'] as const satisfies ProductLine;

/** Search metadata for channels in the Deposit operation. */
export const depositChannelSearchMetadata = createChannelSearchRegistry([
  {
    // Design §5.4 A: Loki game products currently provided through Futurepay.
    channels: [
      'googlepay_usd',
      'loki-googlepay-hk-usd',
      'loki-googlepay-id-usd',
      'loki-googlepay-jp-jpy',
      'loki-googlepay-my-usd',
      'loki-googlepay-ph-usd',
      'loki-googlepay-sg-usd',
      'loki-googlepay-th-usd',
      'loki-googlepay-vn-usd',
    ],
    relation: createRelation('futurepay', 'Futurepay', 'google_pay', 'Google Pay', loki),
  },
  {
    channels: [
      'loki-applepay-hk-usd',
      'loki-applepay-id-usd',
      'loki-applepay-jp-jpy',
      'loki-applepay-my-usd',
      'loki-applepay-ph-usd',
      'loki-applepay-sg-usd',
      'loki-applepay-th-usd',
      'loki-applepay-usd',
      'loki-applepay-vn-usd',
    ],
    relation: createRelation('futurepay', 'Futurepay', 'apple_pay', 'Apple Pay', loki),
  },
  {
    channels: [
      'loki-intercard-hk-usd',
      'loki-intercard-id-usd',
      'loki-intercard-ph-usd',
      'loki-intercard-sg-sgd',
      'loki-intercard-sg-usd',
      'loki-intercard-th-usd',
      'loki-intercard-usd',
      'loki-intercard-vn-usd',
    ],
    relation: createRelation('futurepay', 'Futurepay', 'intercard', 'Intercard', loki),
  },
  {
    // Design §5.4 B: Futurepay products outside the Loki product line.
    channels: ['ALIPAY-HKD', 'ALIPAY-CNY', 'ALIPAYCN-USD', 'ALIPAYHK-USD'],
    relation: createRelation('futurepay', 'Futurepay', 'alipay', 'Alipay'),
  },
  {
    channels: ['JCB-JPY', 'JCB-USD'],
    relation: createRelation('futurepay', 'Futurepay', 'jcb', 'JCB'),
  },
  {
    channels: ['PAYPAY-JPY'],
    relation: createRelation('futurepay', 'Futurepay', 'paypay', 'PayPay'),
  },
  {
    channels: ['co_nequi_usd', 'co_nequi', 'co_nequi_usd2'],
    relation: createRelation('futurepay', 'Futurepay', 'nequi', 'Nequi'),
  },
  {
    channels: ['spei_mx_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'spei', 'SPEI'),
  },
  {
    channels: ['tng_collect_usd', 'my_tng', 'tng_single_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'tng', 'TNG'),
  },
  {
    channels: ['international_credit_cards'],
    relation: createRelation('futurepay', 'Futurepay', 'intercard', 'Intercard'),
  },
  {
    channels: ['keypay-intercard-usd', 'keypay-intercard-hkd'],
    relation: createRelation('keypay', 'KeyPay', 'intercard', 'Intercard'),
  },
  {
    channels: ['southafrica_cards'],
    relation: createRelation('futurepay', 'Futurepay', 'south_africa_cards', 'South Africa Cards'),
  },
  {
    channels: ['pix_brl'],
    relation: createRelation('futurepay', 'Futurepay', 'pix', 'Pix'),
  },
  {
    channels: ['fpx_myr_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'fpx', 'FPX'),
  },
  {
    channels: ['skrill_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'skrill', 'Skrill'),
  },
  {
    channels: ['affirm_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'affirm', 'Affirm'),
  },
  {
    channels: ['duitnowqr_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'duitnow_qr', 'DuitNow QR'),
  },
  {
    channels: ['cashapp_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'cash_app', 'Cash App'),
  },
  {
    channels: ['gcash_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'gcash', 'Gcash'),
  },
  {
    channels: ['rabbit_collect_usd', 'th_rabbit_linepay', 'rabbit_single_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'rabbit_line_pay', 'Rabbit LINE Pay'),
  },
  {
    channels: ['th_tmn_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'tmn', 'TMN'),
  },
  {
    channels: ['co_cash'],
    relation: createRelation('futurepay', 'Futurepay', 'cash', 'Cash'),
  },
  {
    channels: ['kplus_th_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'kplus', 'KPlus'),
  },
  {
    channels: ['boost_myr_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'boost', 'Boost'),
  },
  {
    channels: ['co_pse_usd', 'co_pse'],
    relation: createRelation('futurepay', 'Futurepay', 'pse', 'PSE'),
  },
  {
    channels: ['dana_idr_usd'],
    relation: createRelation('futurepay', 'Futurepay', 'dana', 'DANA'),
  },
  {
    channels: ['co_bank_transfer'],
    relation: createRelation('futurepay', 'Futurepay', 'bank_transfer', 'Bank Transfer'),
  },
  {
    // Design §5.4 D: other confirmed upstream providers.
    channels: ['cmoney-intercard'],
    relation: createRelation('cmoney', 'CMONEY', 'intercard', 'Intercard'),
  },
  {
    channels: ['ez-intercard-hkd', 'ez-intercard-usd', 'ez-intercard-jpy'],
    relation: createRelation('ezpay', 'EZPAY', 'intercard', 'Intercard'),
  },
  {
    channels: [
      'ezpay-alipaycn-hkd',
      'ezpay-alipaycn-usd',
      'ezpay-alipayhk-hkd',
      'ezpay-alipayhk-usd',
    ],
    relation: createRelation('ezpay', 'EZPAY', 'alipay', 'Alipay'),
  },
  {
    channels: ['ezpay-upop-cny', 'ezpay-upop-hkd', 'ezpay-upop-usd'],
    relation: createRelation('ezpay', 'EZPAY', 'upop', 'UPOP'),
  },
  {
    channels: ['ezpay-wxh5-cny', 'ezpay-wxh5-hkd', 'ezpay-wxh5-usd'],
    relation: createRelation('ezpay', 'EZPAY', 'wxh5', 'WXH5'),
  },
  {
    channels: ['ezpay-wxqr-cny', 'ezpay-wxqr-hkd', 'ezpay-wxqr-usd'],
    relation: createRelation('ezpay', 'EZPAY', 'wxqr', 'WXQR'),
  },
  {
    channels: ['ALIPAY-6014-USD', 'ALIPAY-6014', 'ALIPAY-8000'],
    relation: createRelation('hongyunpay', 'HONGYUNPAY', 'alipay', 'Alipay'),
  },
  {
    channels: ['WECHAT-6013', 'WECHAT-6038', 'WECHAT-6016', 'WECHAT-6016-USD'],
    relation: createRelation('hongyunpay', 'HONGYUNPAY', 'wechat', 'WeChat'),
  },
  {
    channels: ['bdt_worldpay'],
    relation: createRelation('worldpay', 'WORLDPAY', 'bkash', 'BKash'),
  },
  {
    channels: ['inr_upi'],
    relation: createRelation('ec', 'EC', 'upi', 'UPI'),
  },
  {
    channels: ['linepay', 'linepay_invoice'],
    relation: createRelation('linepay', 'linepay', 'line_pay', 'LINE Pay'),
  },
]);

/** Search metadata for channels in the Payout operation. */
export const payoutChannelSearchMetadata = createChannelSearchRegistry([
  // Design §5.4 C: Futurepay payout products.
  {
    channels: ['co_bank'],
    relation: createRelation('futurepay', 'Futurepay', 'bank_transfer', 'Bank Transfer'),
  },
  {
    channels: ['co_wallet'],
    relation: createRelation('futurepay', 'Futurepay', 'mobile_money', 'Mobile Money'),
  },
  // Design §5.4 D: confirmed payout mappings.
  {
    channels: ['bd_wallet'],
    relation: createRelation('worldpay', 'WORLDPAY', 'bkash', 'BKash'),
  },
  {
    channels: ['imps'],
    relation: createRelation('ec', 'EC', 'imps', 'IMPS'),
  },
]);

/** Search metadata for channels in the Subscription operation. */
export const subscriptionChannelSearchMetadata = createChannelSearchRegistry([
  // Design §5.4 E: all listed Subscription services currently use Futurepay.
  {
    channels: ['southafrica_cards'],
    relation: createRelation('futurepay', 'Futurepay', 'south_africa_cards', 'South Africa Cards'),
  },
  {
    channels: ['internationalCreditCard'],
    relation: createRelation('futurepay', 'Futurepay', 'intercard', 'Intercard'),
  },
  {
    channels: ['rabbitLinePay'],
    relation: createRelation('futurepay', 'Futurepay', 'rabbit_line_pay', 'Rabbit LINE Pay'),
  },
  {
    channels: ['touchAndGo'],
    relation: createRelation('futurepay', 'Futurepay', 'tng', 'TNG'),
  },
]);
