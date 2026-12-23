import { describe, expect, test } from 'bun:test';
import {
  DEPOSIT_CHANNEL_MANIFEST,
  PAYOUT_CHANNEL_MANIFEST,
  SUBSCRIPTION_CHANNEL_MANIFEST,
} from '../../../src/core/env';
import type { ChannelSearchMetadata, ChannelSearchRelation } from './channelSearchMetadata';
import {
  createChannelSearchRegistry,
  depositChannelSearchMetadata,
  payoutChannelSearchMetadata,
  subscriptionChannelSearchMetadata,
} from './channelSearchMetadata';

const metadataByOperation = {
  deposit: depositChannelSearchMetadata,
  payout: payoutChannelSearchMetadata,
  subscription: subscriptionChannelSearchMetadata,
} satisfies Record<string, Readonly<Record<string, ChannelSearchMetadata>>>;

const manifestsByOperation = {
  deposit: DEPOSIT_CHANNEL_MANIFEST,
  payout: PAYOUT_CHANNEL_MANIFEST,
  subscription: SUBSCRIPTION_CHANNEL_MANIFEST,
} as const;

type RelationTuple = readonly [string, string, string, string, string, string];

type ApprovedMappingGroup = Readonly<{
  channels: readonly string[];
  relation: RelationTuple;
}>;

const relationTuple = ({
  upstreamId,
  upstreamDisplayName,
  productLineId = '',
  productLineDisplayName = '',
  paymentProductId,
  paymentProductDisplayName,
}: ChannelSearchRelation): RelationTuple => [
  upstreamId,
  upstreamDisplayName,
  productLineId,
  productLineDisplayName,
  paymentProductId,
  paymentProductDisplayName,
];

const approvedRelation = (
  upstreamId: string,
  upstreamDisplayName: string,
  paymentProductId: string,
  paymentProductDisplayName: string,
  productLine?: readonly [string, string],
): RelationTuple => [
  upstreamId,
  upstreamDisplayName,
  productLine?.[0] ?? '',
  productLine?.[1] ?? '',
  paymentProductId,
  paymentProductDisplayName,
];

const loki = ['loki', 'Loki'] as const;

const approvedMappingsByOperation = {
  deposit: [
    {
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
      relation: approvedRelation('futurepay', 'Futurepay', 'google_pay', 'Google Pay', loki),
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
      relation: approvedRelation('futurepay', 'Futurepay', 'apple_pay', 'Apple Pay', loki),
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
      relation: approvedRelation('futurepay', 'Futurepay', 'intercard', 'Intercard', loki),
    },
    {
      channels: ['ALIPAY-HKD', 'ALIPAY-CNY', 'ALIPAYCN-USD', 'ALIPAYHK-USD'],
      relation: approvedRelation('futurepay', 'Futurepay', 'alipay', 'Alipay'),
    },
    {
      channels: ['JCB-JPY', 'JCB-USD'],
      relation: approvedRelation('futurepay', 'Futurepay', 'jcb', 'JCB'),
    },
    {
      channels: ['PAYPAY-JPY'],
      relation: approvedRelation('futurepay', 'Futurepay', 'paypay', 'PayPay'),
    },
    {
      channels: ['co_nequi_usd', 'co_nequi', 'co_nequi_usd2'],
      relation: approvedRelation('futurepay', 'Futurepay', 'nequi', 'Nequi'),
    },
    {
      channels: ['spei_mx_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'spei', 'SPEI'),
    },
    {
      channels: ['tng_collect_usd', 'my_tng', 'tng_single_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'tng', 'TNG'),
    },
    {
      channels: ['international_credit_cards'],
      relation: approvedRelation('futurepay', 'Futurepay', 'intercard', 'Intercard'),
    },
    {
      channels: ['keypay-intercard-usd', 'keypay-intercard-hkd'],
      relation: approvedRelation('keypay', 'KeyPay', 'intercard', 'Intercard'),
    },
    {
      channels: ['southafrica_cards'],
      relation: approvedRelation(
        'futurepay',
        'Futurepay',
        'south_africa_cards',
        'South Africa Cards',
      ),
    },
    {
      channels: ['pix_brl'],
      relation: approvedRelation('futurepay', 'Futurepay', 'pix', 'Pix'),
    },
    {
      channels: ['fpx_myr_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'fpx', 'FPX'),
    },
    {
      channels: ['skrill_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'skrill', 'Skrill'),
    },
    {
      channels: ['affirm_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'affirm', 'Affirm'),
    },
    {
      channels: ['duitnowqr_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'duitnow_qr', 'DuitNow QR'),
    },
    {
      channels: ['cashapp_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'cash_app', 'Cash App'),
    },
    {
      channels: ['gcash_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'gcash', 'Gcash'),
    },
    {
      channels: ['rabbit_collect_usd', 'th_rabbit_linepay', 'rabbit_single_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'rabbit_line_pay', 'Rabbit LINE Pay'),
    },
    {
      channels: ['th_tmn_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'tmn', 'TMN'),
    },
    {
      channels: ['co_cash'],
      relation: approvedRelation('futurepay', 'Futurepay', 'cash', 'Cash'),
    },
    {
      channels: ['kplus_th_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'kplus', 'KPlus'),
    },
    {
      channels: ['boost_myr_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'boost', 'Boost'),
    },
    {
      channels: ['co_pse_usd', 'co_pse'],
      relation: approvedRelation('futurepay', 'Futurepay', 'pse', 'PSE'),
    },
    {
      channels: ['dana_idr_usd'],
      relation: approvedRelation('futurepay', 'Futurepay', 'dana', 'DANA'),
    },
    {
      channels: ['co_bank_transfer'],
      relation: approvedRelation('futurepay', 'Futurepay', 'bank_transfer', 'Bank Transfer'),
    },
    {
      channels: ['cmoney-intercard'],
      relation: approvedRelation('cmoney', 'CMONEY', 'intercard', 'Intercard'),
    },
    {
      channels: ['ez-intercard-hkd', 'ez-intercard-usd', 'ez-intercard-jpy'],
      relation: approvedRelation('ezpay', 'EZPAY', 'intercard', 'Intercard'),
    },
    {
      channels: [
        'ezpay-alipaycn-hkd',
        'ezpay-alipaycn-usd',
        'ezpay-alipayhk-hkd',
        'ezpay-alipayhk-usd',
      ],
      relation: approvedRelation('ezpay', 'EZPAY', 'alipay', 'Alipay'),
    },
    {
      channels: ['ezpay-upop-cny', 'ezpay-upop-hkd', 'ezpay-upop-usd'],
      relation: approvedRelation('ezpay', 'EZPAY', 'upop', 'UPOP'),
    },
    {
      channels: ['ezpay-wxh5-cny', 'ezpay-wxh5-hkd', 'ezpay-wxh5-usd'],
      relation: approvedRelation('ezpay', 'EZPAY', 'wxh5', 'WXH5'),
    },
    {
      channels: ['ezpay-wxqr-cny', 'ezpay-wxqr-hkd', 'ezpay-wxqr-usd'],
      relation: approvedRelation('ezpay', 'EZPAY', 'wxqr', 'WXQR'),
    },
    {
      channels: ['ALIPAY-6014-USD', 'ALIPAY-6014', 'ALIPAY-8000'],
      relation: approvedRelation('hongyunpay', 'HONGYUNPAY', 'alipay', 'Alipay'),
    },
    {
      channels: ['WECHAT-6013', 'WECHAT-6038', 'WECHAT-6016', 'WECHAT-6016-USD'],
      relation: approvedRelation('hongyunpay', 'HONGYUNPAY', 'wechat', 'WeChat'),
    },
    {
      channels: ['bdt_worldpay'],
      relation: approvedRelation('worldpay', 'WORLDPAY', 'bkash', 'BKash'),
    },
    {
      channels: ['inr_upi'],
      relation: approvedRelation('ec', 'EC', 'upi', 'UPI'),
    },
    {
      channels: ['linepay', 'linepay_invoice'],
      relation: approvedRelation('linepay', 'linepay', 'line_pay', 'LINE Pay'),
    },
  ],
  payout: [
    {
      channels: ['co_bank'],
      relation: approvedRelation('futurepay', 'Futurepay', 'bank_transfer', 'Bank Transfer'),
    },
    {
      channels: ['co_wallet'],
      relation: approvedRelation('futurepay', 'Futurepay', 'mobile_money', 'Mobile Money'),
    },
    {
      channels: ['bd_wallet'],
      relation: approvedRelation('worldpay', 'WORLDPAY', 'bkash', 'BKash'),
    },
    {
      channels: ['imps'],
      relation: approvedRelation('ec', 'EC', 'imps', 'IMPS'),
    },
  ],
  subscription: [
    {
      channels: ['southafrica_cards'],
      relation: approvedRelation(
        'futurepay',
        'Futurepay',
        'south_africa_cards',
        'South Africa Cards',
      ),
    },
    {
      channels: ['internationalCreditCard'],
      relation: approvedRelation('futurepay', 'Futurepay', 'intercard', 'Intercard'),
    },
    {
      channels: ['rabbitLinePay'],
      relation: approvedRelation('futurepay', 'Futurepay', 'rabbit_line_pay', 'Rabbit LINE Pay'),
    },
    {
      channels: ['touchAndGo'],
      relation: approvedRelation('futurepay', 'Futurepay', 'tng', 'TNG'),
    },
  ],
} as const satisfies Record<keyof typeof metadataByOperation, readonly ApprovedMappingGroup[]>;

const mappingKey = (operation: string, channelId: string, relation: RelationTuple): string =>
  JSON.stringify([operation, channelId, ...relation]);

const approvedMappingKeys = Object.entries(approvedMappingsByOperation).flatMap(
  ([operation, groups]) =>
    groups.flatMap(({ channels, relation }) =>
      channels.map((channelId) => mappingKey(operation, channelId, relation)),
    ),
);

describe('channel search metadata registry', () => {
  test('registers metadata only for channel IDs in each operation manifest', () => {
    for (const operation of Object.keys(metadataByOperation) as Array<keyof typeof metadataByOperation>) {
      const metadata = metadataByOperation[operation];
      const manifestChannels = new Set(
        manifestsByOperation[operation].map(({ channel }) => channel),
      );
      const unmanifestedChannels = Object.keys(metadata).filter(
        (channelId) => !manifestChannels.has(channelId),
      );

      expect(unmanifestedChannels).toEqual([]);
    }
  });

  test('matches approved relations to each operation-scoped channel and keeps aliases empty', () => {
    const allMetadata = Object.values(metadataByOperation).flatMap((registry) => Object.values(registry));
    const actualMappingKeys = Object.entries(metadataByOperation).flatMap(
      ([operation, registry]) =>
        Object.entries(registry).flatMap(([channelId, { relations }]) =>
          relations.map((relation) => mappingKey(operation, channelId, relationTuple(relation))),
        ),
    );

    expect(actualMappingKeys.sort()).toEqual(approvedMappingKeys.sort());
    expect(allMetadata.every(({ aliases }) => aliases.length === 0)).toBe(true);
  });

  test('collects distinct relations for one channel and rejects duplicate relations', () => {
    const channel = 'shared-channel';
    const futurepayRelation: ChannelSearchRelation = {
      upstreamId: 'futurepay',
      upstreamDisplayName: 'Futurepay',
      paymentProductId: 'intercard',
      paymentProductDisplayName: 'Intercard',
    };
    const cmoneyRelation: ChannelSearchRelation = {
      upstreamId: 'cmoney',
      upstreamDisplayName: 'CMONEY',
      paymentProductId: 'intercard',
      paymentProductDisplayName: 'Intercard',
    };

    const registry = createChannelSearchRegistry([
      { channels: [channel], relation: futurepayRelation },
      { channels: [channel], relation: cmoneyRelation },
    ]);

    expect(registry[channel]?.relations).toEqual([futurepayRelation, cmoneyRelation]);
    expect(() =>
      createChannelSearchRegistry([
        { channels: [channel], relation: futurepayRelation },
        { channels: [channel], relation: futurepayRelation },
      ]),
    ).toThrow(TypeError);
  });

  test('keeps channel IDs, canonical product IDs, display names, and operation scopes distinct', () => {
    expect(depositChannelSearchMetadata.international_credit_cards?.relations).toEqual([
      {
        upstreamId: 'futurepay',
        upstreamDisplayName: 'Futurepay',
        paymentProductId: 'intercard',
        paymentProductDisplayName: 'Intercard',
      },
    ]);
    expect(subscriptionChannelSearchMetadata.internationalCreditCard?.relations).toEqual([
      {
        upstreamId: 'futurepay',
        upstreamDisplayName: 'Futurepay',
        paymentProductId: 'intercard',
        paymentProductDisplayName: 'Intercard',
      },
    ]);
    expect(payoutChannelSearchMetadata.co_bank?.relations[0]?.paymentProductId).toBe('bank_transfer');
    expect(depositChannelSearchMetadata.co_bank_transfer?.relations[0]?.paymentProductId).toBe(
      'bank_transfer',
    );
  });
});
