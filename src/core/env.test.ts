import { describe, expect, test } from 'bun:test';
import {
  DEPOSIT_CHANNEL_MANIFEST,
  DEPOSIT_CHANNELS,
  getDefaultChannel,
  PAYOUT_CHANNEL_MANIFEST,
  PAYOUT_CHANNELS,
  SUBSCRIPTION_CHANNEL_MANIFEST,
  SUBSCRIPTION_CHANNELS,
} from './env';
import { getRequestedDepositChannel } from '../deposit/service';
import { getRequestedPayoutChannel } from '../payout/service';
import { getRequestedSubscriptionChannel } from '../subscription/service';

const expectManifestParity = <Channel extends string>(
  manifest: readonly { channel: Channel; presetFile: string; auditTarget: string }[],
  channels: readonly Channel[],
  feature: string,
) => {
  expect(channels).toEqual(manifest.map(({ channel }) => channel));
  expect(new Set(channels).size).toBe(channels.length);

  for (const entry of manifest) {
    expect(entry.presetFile.length).toBeGreaterThan(0);
    expect(entry.auditTarget).toBe(`preset_channels:${feature}:${entry.channel}`);
  }
};

describe('backend channel manifests', () => {
  test('provide channel ids, preset paths, and audit targets from one manifest', () => {
    expectManifestParity(DEPOSIT_CHANNEL_MANIFEST, DEPOSIT_CHANNELS, 'deposit');
    expectManifestParity(PAYOUT_CHANNEL_MANIFEST, PAYOUT_CHANNELS, 'payout');
    expectManifestParity(SUBSCRIPTION_CHANNEL_MANIFEST, SUBSCRIPTION_CHANNELS, 'subscription');
  });

  test('keep one default channel and mark confirmed JCB channels ready', () => {
    expect(DEPOSIT_CHANNEL_MANIFEST.filter((entry) => entry.default)).toHaveLength(1);
    expect(PAYOUT_CHANNEL_MANIFEST.filter((entry) => entry.default)).toHaveLength(1);
    expect(SUBSCRIPTION_CHANNEL_MANIFEST.filter((entry) => entry.default)).toHaveLength(1);
    expect(
      DEPOSIT_CHANNEL_MANIFEST
        .filter(({ channel }) => channel === 'JCB-USD' || channel === 'JCB-JPY')
        .map(({ channel, deferred }) => ({ channel, deferred: deferred === true })),
    ).toEqual([
      { channel: 'JCB-USD', deferred: false },
      { channel: 'JCB-JPY', deferred: false },
    ]);
  });

  test('keeps resolver fallbacks aligned with manifest defaults', () => {
    const depositDefault = getDefaultChannel(DEPOSIT_CHANNEL_MANIFEST);
    const payoutDefault = getDefaultChannel(PAYOUT_CHANNEL_MANIFEST);
    const subscriptionDefault = getDefaultChannel(SUBSCRIPTION_CHANNEL_MANIFEST);

    expect(getRequestedDepositChannel(new URL('https://example.test/api/deposit/defaults'))).toBe(depositDefault);
    expect(
      getRequestedDepositChannel(new URL('https://example.test/api/deposit/defaults?channel=unknown')),
    ).toBe(depositDefault);

    expect(getRequestedPayoutChannel(new URL('https://example.test/api/payout/defaults'))).toBe(payoutDefault);
    expect(
      getRequestedPayoutChannel(new URL('https://example.test/api/payout/defaults?channel=unknown')),
    ).toBe(payoutDefault);

    expect(
      getRequestedSubscriptionChannel(new URL('https://example.test/api/subscription/defaults')),
    ).toBe(subscriptionDefault);
    expect(
      getRequestedSubscriptionChannel(new URL('https://example.test/api/subscription/defaults?channel=unknown')),
    ).toBe(subscriptionDefault);
  });
});
