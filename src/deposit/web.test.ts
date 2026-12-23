import { describe, expect, test } from 'bun:test';
import { DEPOSIT_CHANNELS, getCliEnv } from '../core/env';
import {
  buildDepositPreviewResponse,
  buildDepositRequestFromForm,
  type DepositRequestValues,
} from './web';
import {
  createSeedDepositPresets,
  type DepositChannelConfig,
  type DepositCommonConfig,
  type DepositPresetSource,
  loadDepositPresets,
  normalizeDepositPresets,
  toDepositDefaultsResponse,
  updateDepositPreset,
} from './presets';
import { createRunner } from '../runner';
import { buildDepositCreateResponse } from './web';
import { PresetStorageInvalidError } from '../core/presetStorage';
import { cp, mkdtemp, readFile, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

const env = getCliEnv({
  API_BASE_URL: 'https://example.test',
  MERCHANT_SIGN: 'sign-key',
  NORMAL_MERCHANT_API_TOKEN: 'default-token',
  INDIA_BANGLADESH_MERCHANT_API_TOKEN: 'india-bangladesh-token',
  CALLBACK_URL_DEPOSIT: 'https://merchant.example.com/deposit',
  DEPOSIT_SOUTHAFICA_CARDS: 'DEP-BOUND-USD',
});

const makeId = (prefix: string) => `${prefix}fixed-id`;
const sourceDirPath = resolve(process.cwd(), 'data/deposit');

describe('deposit web helpers', () => {
  test('rejects an invalid channel projection instead of falling back to seed values', async () => {
    expect.hasAssertions();

    const tempDir = await mkdtemp(join(tmpdir(), 'deposit-invalid-preset-'));
    const presetDirPath = join(tempDir, 'deposit');
    await cp(sourceDirPath, presetDirPath, { recursive: true });
    await writeFile(join(presetDirPath, 'channels', 'southafrica_cards.json'), '{}\n', 'utf8');

    await expect(
      loadDepositPresets({
        dirPath: presetDirPath,
        env,
        makeId,
      }),
    ).rejects.toBeInstanceOf(PresetStorageInvalidError);
  });

  test('creates seed deposit presets for all channels', () => {
    const result = createSeedDepositPresets(env, makeId);

    expect(result.channels.southafrica_cards.commonValues.productNo).toBe('DEP-BOUND-USD');
    expect(result.channels.international_credit_cards.commonValues.productNo).toBe(
      'DEP-FUTUREPAY_COLLECT-COLLECT-USD',
    );
    expect(result.channels['ALIPAYHK-USD'].commonValues.productNo).toBe('DEP-GENERAL-ALIPAYHK-USD');
    expect(result.channels.international_credit_cards.values).toMatchObject({
      payment_order: {
        collect: {
          country_code: 'US',
          product_detail: 'Collect order for %s',
          product_name: 'Collect Checkout',
          shopper_reference: 'CUSTOMER_001',
          origin: 'merchant.example.com',
        },
      },
    });
    expect(result.common.values).not.toHaveProperty('merchantRef');
    expect(result.common.values.returnUrl).toBe('https://merchant.example.com/deposit');
  });

  test('loads the KeyPay intercard preset and builds its request payload', async () => {
    const presets = await loadDepositPresets({ dirPath: sourceDirPath, env, makeId });
    const defaults = toDepositDefaultsResponse('keypay-intercard-usd', env, presets);

    expect(defaults.form.commonValues).toEqual({
      productNo: 'DEP-GENERAL-INTERCARD-USD',
      amount: '10.00',
      currencyCode: 'USD',
      returnUrl: 'https://merchant.example.com/deposit/callback',
    });
    expect(defaults.form.channelValues).toEqual({
      payment_order: {
        collect: {
          product_name: 'Intercard test order',
          product_detail: 'Test order %s',
        },
      },
    });

    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    expect(request.payload).toMatchObject({
      product_no: 'DEP-GENERAL-INTERCARD-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit/callback',
      payment_order: {
        collect: {
          product_name: 'Intercard test order',
          product_detail: 'Test order %s',
        },
      },
    });
    expect(presets.common.values.returnUrl).toBe('https://example.com/deposit-return');
  });

  test('loads the KeyPay HKD intercard preset and builds its channel-scoped request payload', async () => {
    const channelPreset = JSON.parse(
      await readFile(join(sourceDirPath, 'channels', 'keypay-intercard-hkd.json'), 'utf8'),
    ) as DepositChannelConfig;
    const commonPreset = JSON.parse(
      await readFile(join(sourceDirPath, 'common.json'), 'utf8'),
    ) as DepositCommonConfig;
    const presets = await loadDepositPresets({ dirPath: sourceDirPath, env, makeId });
    const defaults = toDepositDefaultsResponse('keypay-intercard-hkd', env, presets);
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);

    expect(defaults.form.commonValues).toMatchObject(channelPreset.commonValues);
    expect(defaults.form.channelValues).toEqual(channelPreset.values);
    expect(request.payload).toMatchObject({
      product_no: channelPreset.commonValues.productNo,
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: {
        amount: channelPreset.commonValues.amount,
        currency_code: channelPreset.commonValues.currencyCode,
      },
      return_url: channelPreset.commonValues.returnUrl,
      payment_order: channelPreset.values.payment_order,
    });
    expect(presets.common.values.returnUrl).toBe(commonPreset.values.returnUrl);
  });

  test('keeps KeyPay return URL edits scoped to the KeyPay channel', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'deposit-keypay-preset-'));
    const dirPath = join(tempDir, 'deposit');
    await cp(sourceDirPath, dirPath, { recursive: true });
    const presets = await loadDepositPresets({ dirPath, env, makeId });
    const values = toDepositDefaultsResponse('keypay-intercard-usd', env, presets).form;
    values.commonValues.returnUrl = 'https://merchant.example.com/deposit/custom-callback';

    const updated = await updateDepositPreset({
      dirPath,
      channel: 'keypay-intercard-usd',
      values,
      env,
      makeId,
    });
    const savedCommon = JSON.parse(await readFile(join(dirPath, 'common.json'), 'utf8')) as {
      values?: Record<string, unknown>;
    };

    expect(updated.common.values.returnUrl).toBe('https://example.com/deposit-return');
    expect(updated.channels['keypay-intercard-usd'].commonValues.returnUrl).toBe(
      'https://merchant.example.com/deposit/custom-callback',
    );
    expect(savedCommon.values?.returnUrl).toBe('https://example.com/deposit-return');
  });

  test('builds the new Colombia USD and Skrill product payloads from their presets', () => {
    const presets = createSeedDepositPresets(env, makeId);
    const cases = [
      {
        channel: 'co_nequi_usd',
        productNo: 'DEP-FUTUREPAY_COLLECT-CONEQUICO-USD',
        currencyCode: 'USD',
        paymentOrder: { collect: {} },
      },
      {
        channel: 'co_nequi_usd2',
        productNo: 'DEP-SINGLEPAYMENT-NEQUICO-USD',
        currencyCode: 'USD',
        paymentOrder: {
          country_code: 'CO',
          product_detail: 'Nequico USD test order',
          singlepayment_nequico: {
            shopper_email: 'payer@example.com',
            holder_name: 'Payer Name',
            telephone_number: '573001234567',
            tax_type: 'CC',
            personal_tax_id: '1020870281',
            origin: 'https://merchant.example.com',
            shopper_reference: 'PAYER-001',
          },
        },
      },
      {
        channel: 'co_pse_usd',
        productNo: 'DEP-SINGLEPAYMENT-PSECO-USD',
        currencyCode: 'USD',
        paymentOrder: {
          country_code: 'CO',
          product_detail: 'PSE USD test order',
          singlepayment_pseco: {
            shopper_email: 'payer@example.com',
            holder_name: 'Payer Name',
            telephone_number: '573001234567',
            bank_name: '1001',
            tax_type: 'CC',
            personal_tax_id: '36570630563',
            origin: 'https://merchant.example.com',
            shopper_reference: 'PAYER-001',
          },
        },
      },
      {
        channel: 'skrill_usd',
        productNo: 'DEP-FUTUREPAY_COLLECT-SKRILL-USD',
        currencyCode: 'USD',
        paymentOrder: {
          collect: {
            shopper_email: 'payer@example.com',
            holder_name: 'Jane Doe',
          },
        },
      },
      {
        channel: 'loki-intercard-sg-sgd',
        productNo: 'DEP-LOKI-INTERCARD-SGD',
        currencyCode: 'SGD',
        paymentOrder: {
          collect: {
            product_name: 'Test Order',
            product_detail: 'Test order',
            shopper_email: 'test@example.com',
            origin: 'https://merchant.example.com',
          },
        },
      },
    ] as const;

    for (const product of cases) {
      const defaults = toDepositDefaultsResponse(product.channel, env, presets);
      const request = buildDepositRequestFromForm(env, defaults.form, makeId);

      expect(request.payload).toMatchObject({
        product_no: product.productNo,
        amount: { amount: '10.00', currency_code: product.currencyCode },
        return_url: 'https://merchant.example.com/deposit',
        payment_order: product.paymentOrder,
      });
    }
  });

  // Regional Loki presets share one product contract; retain canonical and special variants only.
  test('includes deposit channel presets and representative Loki variants', () => {
    const result = createSeedDepositPresets(env, makeId);

    expect(result.channels['JCB-USD'].commonValues).toEqual({
      productNo: 'DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-USD',
      amount: '99.99',
      currencyCode: 'USD',
    });
    expect(result.channels['JCB-JPY'].values).toMatchObject({
      payment_order: { collect: { country_code: 'JP', product_name: 'JCB for JPY' } },
    });
    expect(result.channels['PAYPAY-JPY'].commonValues).toEqual({
      productNo: 'DEP-FUTUREPAY_COLLECT-PAYPAY-JPY',
      amount: '1000',
      currencyCode: 'JPY',
    });
    expect(result.channels['PAYPAY-JPY'].values).toEqual({
      payment_order: { collect: {} },
    });
    expect(result.channels['ALIPAY-CNY'].values).toMatchObject({
      payment_order: { collect: { country_code: 'CN', product_name: 'aliPay for CNY' } },
    });
    expect(result.channels.fpx_myr_usd.commonValues).toEqual({
      productNo: 'DEP-FUTUREPAY_COLLECT-FPX-USD',
      amount: '10.00',
      currencyCode: 'USD',
    });
    expect(result.channels.fpx_myr_usd.values).toEqual({
      payment_order: {
        collect: {
          shopper_email: 'customer@example.com',
          telephone_number: '60123456789',
          product_name: 'Bank Transfer Checkout',
        },
      },
    });
    expect(result.channels.spei_mx_usd.commonValues).toEqual({
      productNo: 'DEP-FUTUREPAY_COLLECT-SPEI-USD',
      amount: '10.00',
      currencyCode: 'USD',
    });
    expect(result.channels.spei_mx_usd.values).toEqual({
      payment_order: {
        collect: {
          shopper_email: 'spei-test@example.com',
          country_code: 'MX',
        },
      },
    });
    expect(result.channels['loki-intercard-usd'].commonValues).toEqual({
      productNo: 'DEP-LOKI-INTERCARDMY-USD',
      amount: '10.00',
      currencyCode: 'USD',
    });
    expect(result.channels['loki-intercard-usd'].values).toEqual({
      payment_order: {
        collect: {
          shopper_email: 'test@example.com',
        },
      },
    });
    expect(result.channels['loki-intercard-sg-sgd'].commonValues).toEqual({
      productNo: 'DEP-LOKI-INTERCARD-SGD',
      amount: '10.00',
      currencyCode: 'SGD',
    });
    expect(result.channels['loki-intercard-sg-sgd'].values).toEqual({
      payment_order: {
        collect: {
          product_name: 'Test Order',
          product_detail: 'Test order',
          shopper_email: 'test@example.com',
          origin: 'https://merchant.example.com',
        },
      },
    });
    expect(result.channels.kplus_th_usd.commonValues).toEqual({
      productNo: 'DEP-SINGLEPAYMENT-KPLUS-USD',
      amount: '45.00',
      currencyCode: 'USD',
    });
    expect(result.channels.kplus_th_usd.values).toMatchObject({
      payment_order: {
        country_code: 'TH',
        product_detail: 'KPlus order for %s',
        singlepayment_kplus: {
          origin: 'https://merchant.example.com',
          shopper_reference: 'KPLUS-CUSTOMER-001',
          shopper_email: 'shopper@example.com',
          holder_name: 'Test User',
          browser_info: { os_type: 'ANDROID', terminal_type: 'WEB' },
        },
      },
    });
    expect(result.channels.th_tmn_usd.commonValues).toEqual({
      productNo: 'DEP-SINGLEPAYMENT-TMN-USD',
      amount: '100.00',
      currencyCode: 'USD',
    });
    expect(result.channels.th_tmn_usd.values).toMatchObject({
      payment_order: {
        country_code: 'TH',
        product_detail: 'Test TrueMoney Wallet USD order for %s',
        singlepayment_tmn: {
          shopper_email: 'payer.usd@example.com',
          holder_name: 'Test USD Payer',
          origin: 'https://merchant.example.com',
          shopper_reference: 'TEST-TMN-PAYER-USD-000001',
          browser_info: { os_type: 'ANDROID', terminal_type: 'WEB' },
        },
      },
    });
    expect(result.channels.boost_myr_usd.commonValues).toEqual({
      productNo: 'DEP-SINGLEPAYMENT-BOOST-USD',
      amount: '45.00',
      currencyCode: 'USD',
    });
    expect(result.channels.boost_myr_usd.values).toEqual({
      payment_order: {
        country_code: 'MY',
        product_detail: 'Boost USD test order for %s',
        singlepayment_boost: {
          origin: 'merchant.example.com',
          shopper_reference: 'BOOST_TEST_SHOPPER_001',
          shopper_email: 'shopper@example.com',
          holder_name: 'Test Shopper',
          browser_info: {
            os_type: 'ANDROID',
            terminal_type: 'WEB',
          },
        },
      },
    });
    expect(result.channels['ALIPAY-8000'].values).toEqual({});
    expect(result.channels['WECHAT-6016-USD'].commonValues).toEqual({
      productNo: 'DEP-HONGYUNPAY-WECHAT6016-USD',
      amount: '100.00',
      currencyCode: 'USD',
    });
    expect(result.channels['WECHAT-6016-USD'].values).toEqual({});
    expect(result.channels['WECHAT-6013'].commonValues).toEqual({
      productNo: 'DEP-HONGYUNPAY-WECHAT6013-CNY',
      amount: '10.00',
      currencyCode: 'CNY',
    });
    expect(result.channels['WECHAT-6013'].values).toEqual({});
    expect(result.channels['WECHAT-6038'].commonValues).toEqual({
      productNo: 'DEP-HONGYUNPAY-WECHAT6038-CNY',
      amount: '10.00',
      currencyCode: 'CNY',
    });
    expect(result.channels['WECHAT-6038'].values).toEqual({});
    expect(result.channels['ALIPAY-6014-USD'].commonValues).toEqual({
      productNo: 'DEP-HONGYUNPAY-ALIPAY6014-USD',
      amount: '120.00',
      currencyCode: 'USD',
    });
    expect(result.channels['ALIPAY-6014-USD'].values).toEqual({});
    expect(result.channels['loki-googlepay-jp-jpy'].commonValues).toEqual({
      productNo: 'DEP-LOKI-GOOGLEPAYJP-JPY',
      amount: '100',
      currencyCode: 'JPY',
    });
    expect(result.channels['loki-googlepay-jp-jpy'].values).toEqual({
      payment_order: {
        collect: {
          product_name: 'Google Pay Japan Test',
          product_detail: 'Test order for %s',
          shopper_reference: 'shopper-test-001',
          shopper_email: 'shopper@example.com',
          telephone_number: '+819012345678',
          origin: 'https://merchant.example.com',
        },
      },
    });
    expect(result.channels['loki-applepay-usd'].commonValues).toEqual({
      productNo: 'DEP-LOKI-APPLEPAY-USD',
      amount: '10.00',
      currencyCode: 'USD',
    });
    expect(result.channels['loki-applepay-usd'].values).toEqual({
      checkout_url_type: 'direct',
      payment_order: {
        collect: {
          product_name: 'Apple Pay USD Test',
          product_detail: 'Test order for %s',
          shopper_reference: 'shopper-test-001',
          shopper_email: 'shopper@example.com',
          telephone_number: '+14155550100',
          origin: 'https://merchant.example.com',
        },
      },
    });
    expect(result.channels['loki-applepay-jp-jpy'].commonValues).toEqual({
      productNo: 'DEP-LOKI-APPLEPAYJP-JPY',
      amount: '100',
      currencyCode: 'JPY',
    });
    expect(result.channels['loki-applepay-jp-jpy'].values).toMatchObject({
      checkout_url_type: 'direct',
      payment_order: {
        collect: {
          product_name: 'Apple Pay Japan Test',
          telephone_number: '+819012345678',
        },
      },
    });
  });

  test('keeps family catalog contracts and isolates sibling variant values', () => {
    const result = createSeedDepositPresets(env, makeId);

    expect(Object.keys(result.channels).sort()).toEqual([...DEPOSIT_CHANNELS].sort());

    const lokiIntercardUsd = result.channels['loki-intercard-usd'];
    expect(lokiIntercardUsd).toMatchObject({
      commonValues: {
        productNo: 'DEP-LOKI-INTERCARDMY-USD',
        amount: '10.00',
        currencyCode: 'USD',
      },
      values: {
        payment_order: { collect: { shopper_email: 'test@example.com' } },
      },
    });

    const googlePayUsd = result.channels.googlepay_usd;
    expect(googlePayUsd).toEqual({
      commonValues: {
        productNo: 'DEP-LOKI-GOOGLEPAY-USD',
        amount: '10.00',
        currencyCode: 'USD',
      },
      schema: {},
      values: {},
    });

    const appleUsd = result.channels['loki-applepay-usd'];
    expect(appleUsd).toEqual({
      commonValues: {
        productNo: 'DEP-LOKI-APPLEPAY-USD',
        amount: '10.00',
        currencyCode: 'USD',
      },
      schema: expect.any(Object),
      values: {
        checkout_url_type: 'direct',
        payment_order: {
          collect: {
            product_name: 'Apple Pay USD Test',
            product_detail: 'Test order for %s',
            shopper_reference: 'shopper-test-001',
            shopper_email: 'shopper@example.com',
            telephone_number: '+14155550100',
            origin: 'https://merchant.example.com',
          },
        },
      },
    });

    const appleRegional = result.channels['loki-applepay-my-usd'];
    const appleJapan = result.channels['loki-applepay-jp-jpy'];
    const appleUsdCollect = (appleUsd.values.payment_order as Record<string, unknown>)
      .collect as Record<string, unknown>;
    const appleRegionalCollect = (appleRegional.values.payment_order as Record<string, unknown>)
      .collect as Record<string, unknown>;
    const appleJapanCollect = (appleJapan.values.payment_order as Record<string, unknown>)
      .collect as Record<string, unknown>;

    expect(appleJapan.commonValues).toEqual({
      productNo: 'DEP-LOKI-APPLEPAYJP-JPY',
      amount: '100',
      currencyCode: 'JPY',
    });
    expect(appleJapan.values).toEqual({
      checkout_url_type: 'direct',
      payment_order: {
        collect: {
          product_name: 'Apple Pay Japan Test',
          product_detail: 'Test order for %s',
          shopper_reference: 'shopper-test-001',
          shopper_email: 'shopper@example.com',
          telephone_number: '+819012345678',
          origin: 'https://merchant.example.com',
        },
      },
    });
    expect(appleJapan.schema).toEqual(appleUsd.schema);

    appleUsdCollect.product_detail = 'Mutated Apple Pay USD order';

    expect(appleRegionalCollect.product_detail).toBe('Test order for %s');
    expect(appleJapanCollect.product_detail).toBe('Test order for %s');
  });

  test('builds the Boost USD request with the provider-specific payload key', () => {
    const defaults = toDepositDefaultsResponse(
      'boost_myr_usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-SINGLEPAYMENT-BOOST-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '45.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
      payment_order: {
        country_code: 'MY',
        product_detail: 'Boost USD test order for %s',
        singlepayment_boost: {
          origin: 'merchant.example.com',
          shopper_reference: 'BOOST_TEST_SHOPPER_001',
          shopper_email: 'shopper@example.com',
          holder_name: 'Test Shopper',
          browser_info: { os_type: 'ANDROID', terminal_type: 'WEB' },
        },
      },
    });
  });

  test('builds the Hongyun WeChat 6016 USD request without provider-specific fields', () => {
    const defaults = toDepositDefaultsResponse(
      'WECHAT-6016-USD',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-HONGYUNPAY-WECHAT6016-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '100.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
    });
    expect(payload).not.toHaveProperty('payment_order');
  });

  test('builds the Hongyun WeChat 6013 CNY request without provider-specific fields', () => {
    const defaults = toDepositDefaultsResponse(
      'WECHAT-6013',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-HONGYUNPAY-WECHAT6013-CNY',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'CNY' },
      return_url: 'https://merchant.example.com/deposit',
    });
    expect(payload).not.toHaveProperty('payment_order');
  });

  test('builds the Hongyun WeChat 6038 CNY request without provider-specific fields', () => {
    const defaults = toDepositDefaultsResponse(
      'WECHAT-6038',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-HONGYUNPAY-WECHAT6038-CNY',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'CNY' },
      return_url: 'https://merchant.example.com/deposit',
    });
    expect(payload).not.toHaveProperty('payment_order');
  });

  test('builds the Hongyun Alipay 6014 USD request without provider-specific fields', () => {
    const defaults = toDepositDefaultsResponse(
      'ALIPAY-6014-USD',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-HONGYUNPAY-ALIPAY6014-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '120.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
    });
    expect(payload).not.toHaveProperty('payment_order');
  });

  test('builds requests for a new deposit channel with a generated merchant reference', () => {
    const defaults = toDepositDefaultsResponse(
      'JCB-USD',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload.product_no).toBe('DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-USD');
    expect(payload.merchant_ref).toBe('TEST_ORDER_fixed-id');
    expect(payload.return_url).toBe('https://merchant.example.com/deposit');
    expect(payload.payment_order).toMatchObject({
      collect: { country_code: 'US', product_name: 'JCB for USD' },
    });
  });

  test('builds the PayPay JPY request with an empty collect payload', () => {
    const defaults = toDepositDefaultsResponse(
      'PAYPAY-JPY',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-FUTUREPAY_COLLECT-PAYPAY-JPY',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '1000', currency_code: 'JPY' },
      return_url: 'https://merchant.example.com/deposit',
      payment_order: { collect: {} },
    });
  });

  test('builds the Mexico SPEI USD request with the shared deposit defaults', () => {
    const defaults = toDepositDefaultsResponse(
      'spei_mx_usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-FUTUREPAY_COLLECT-SPEI-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
      payment_order: {
        collect: {
          shopper_email: 'spei-test@example.com',
          country_code: 'MX',
        },
      },
    });
  });

  test('builds the Thailand KPlus USD request with the provider-specific payload key', () => {
    const defaults = toDepositDefaultsResponse(
      'kplus_th_usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-SINGLEPAYMENT-KPLUS-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '45.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
      payment_order: {
        country_code: 'TH',
        product_detail: 'KPlus order for %s',
        singlepayment_kplus: {
          origin: 'https://merchant.example.com',
          shopper_reference: 'KPLUS-CUSTOMER-001',
          shopper_email: 'shopper@example.com',
          holder_name: 'Test User',
          browser_info: { os_type: 'ANDROID', terminal_type: 'WEB' },
        },
      },
    });
  });

  test('builds the Thailand TrueMoney USD request with the provider-specific payload key', () => {
    const defaults = toDepositDefaultsResponse(
      'th_tmn_usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-SINGLEPAYMENT-TMN-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '100.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
      payment_order: {
        country_code: 'TH',
        product_detail: 'Test TrueMoney Wallet USD order for %s',
        singlepayment_tmn: {
          shopper_email: 'payer.usd@example.com',
          holder_name: 'Test USD Payer',
          origin: 'https://merchant.example.com',
          shopper_reference: 'TEST-TMN-PAYER-USD-000001',
          browser_info: { os_type: 'ANDROID', terminal_type: 'WEB' },
        },
      },
    });
  });

  test('builds the temporary cmoney intercard request from its preset', () => {
    const defaults = toDepositDefaultsResponse(
      'cmoney-intercard',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;
    const amount = payload.amount as { amount: string; currency_code: string };

    expect(payload.product_no).toBe('DEP-CMONEY-INTERCARD-USD');
    expect(amount).toEqual({ amount: '100.00', currency_code: 'USD' });
    expect(payload.merchant_ref).toBe('TEST_ORDER_fixed-id');
    expect(payload.return_url).toBe('https://merchant.example.com/deposit');
    expect(payload.payment_order).toBeUndefined();
  });

  test('builds the Loki MY intercard request with the normal merchant token', () => {
    const defaults = toDepositDefaultsResponse(
      'loki-intercard-usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-LOKI-INTERCARDMY-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'USD' },
      payment_order: {
        collect: { shopper_email: 'test@example.com' },
      },
    });
  });

  test('builds the Japan Google Pay JPY request with the collect payload', () => {
    const defaults = toDepositDefaultsResponse(
      'loki-googlepay-jp-jpy',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-LOKI-GOOGLEPAYJP-JPY',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '100', currency_code: 'JPY' },
      payment_order: {
        collect: {
          product_name: 'Google Pay Japan Test',
          product_detail: 'Test order for %s',
          shopper_reference: 'shopper-test-001',
          shopper_email: 'shopper@example.com',
          telephone_number: '+819012345678',
          origin: 'https://merchant.example.com',
        },
      },
    });
  });

  test('builds the Apple Pay USD request with direct checkout and collect payload', () => {
    const defaults = toDepositDefaultsResponse(
      'loki-applepay-usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect(payload).toMatchObject({
      product_no: 'DEP-LOKI-APPLEPAY-USD',
      merchant_ref: 'TEST_ORDER_fixed-id',
      amount: { amount: '10.00', currency_code: 'USD' },
      return_url: 'https://merchant.example.com/deposit',
      checkout_url_type: 'direct',
      payment_order: {
        collect: {
          product_name: 'Apple Pay USD Test',
          product_detail: 'Test order for %s',
          shopper_reference: 'shopper-test-001',
          shopper_email: 'shopper@example.com',
          telephone_number: '+14155550100',
          origin: 'https://merchant.example.com',
        },
      },
    });
  });

  test('builds the Apple Pay Japan JPY request with direct checkout and collect payload', () => {
    const defaults = toDepositDefaultsResponse(
      'loki-applepay-jp-jpy',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;

    expect(payload).toMatchObject({
      product_no: 'DEP-LOKI-APPLEPAYJP-JPY',
      amount: { amount: '100', currency_code: 'JPY' },
      checkout_url_type: 'direct',
      payment_order: {
        collect: {
          product_name: 'Apple Pay Japan Test',
          telephone_number: '+819012345678',
        },
      },
    });
  });

  test('builds the ezpay USD intercard request from its preset', () => {
    const defaults = toDepositDefaultsResponse(
      'ez-intercard-usd',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const request = buildDepositRequestFromForm(env, defaults.form, makeId);
    const payload = request.payload as Record<string, unknown>;
    const amount = payload.amount as { amount: string; currency_code: string };

    expect(payload.product_no).toBe('DEP-EZPAY-INTERCARD-USD');
    expect(amount).toEqual({ amount: '99.99', currency_code: 'USD' });
    expect(payload.merchant_ref).toBe('TEST_ORDER_fixed-id');
    expect(payload.payment_order).toEqual({
      collect: {
        country_code: 'US',
        product_detail: 'USD intercard order for %s',
        product_name: 'USD Checkout',
        shopper_reference: 'CUSTOMER_001',
        origin: 'https://www.fellowproducts.com.tw/products/ekgpro',
      },
    });
  });

  test('builds all ezpay intercard requests from their channel presets', async () => {
    const presets = await loadDepositPresets({
      dirPath: resolve(process.cwd(), 'data/deposit'),
      env,
      makeId,
    });
    const channels = DEPOSIT_CHANNELS.filter((channel) => channel.startsWith('ez-intercard-'));

    for (const channel of channels) {
      const defaults = toDepositDefaultsResponse(channel, env, presets);
      const request = buildDepositRequestFromForm(env, defaults.form, makeId);
      const payload = request.payload as Record<string, unknown>;

      expect(payload.product_no).toBe(defaults.form.commonValues.productNo);
      expect(payload.amount).toEqual({
        amount: defaults.form.commonValues.amount,
        currency_code: defaults.form.commonValues.currencyCode,
      });
      expect(payload.payment_order).toEqual(defaults.form.channelValues.payment_order);
    }
  });

  test('builds masked preview response', () => {
    const defaults = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const values: DepositRequestValues = {
      ...defaults.form,
      commonValues: {
        ...defaults.form.commonValues,
        merchantRef: 'TEST_ORDER_217',
      },
    };

    const preview = buildDepositPreviewResponse(env, values, makeId);

    expect(preview.request.headers?.Authorization).toBe('ApiKey ****-token');
    expect((preview.request.payload as Record<string, unknown>).merchant_ref).toBe('TEST_ORDER_fixed-id');
  });

  test('builds request from form values', () => {
    const defaults = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const values: DepositRequestValues = {
      ...defaults.form,
      commonValues: {
        ...defaults.form.commonValues,
        merchantRef: 'TEST_ORDER_217',
      },
    };

    const request = buildDepositRequestFromForm(env, values, makeId);
    expect(request.url).toBe('https://example.test/s2s/v1/intents/deposit');
    expect(request.headers?.Authorization).toBe('ApiKey default-token');
    expect((request.payload as Record<string, unknown>).merchant_ref).toBe('TEST_ORDER_fixed-id');
  });

  test('preview generates a fresh merchant reference even when the form already has one', () => {
    const defaults = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const values: DepositRequestValues = {
      ...defaults.form,
      commonValues: {
        ...defaults.form.commonValues,
        merchantRef: 'TEST_PREVIEW_217',
      },
    };

    const preview = buildDepositPreviewResponse(env, values, makeId);

    expect((preview.request.payload as Record<string, unknown>).merchant_ref).toBe('TEST_ORDER_fixed-id');
  });

  test('uses channel-scoped merchant token for India deposit channels', () => {
    const defaults = toDepositDefaultsResponse('inr_upi', env, createSeedDepositPresets(env, makeId));
    const values: DepositRequestValues = {
      ...defaults.form,
      commonValues: {
        ...defaults.form.commonValues,
        merchantRef: 'TEST_ORDER_IN_217',
      },
    };

    const request = buildDepositRequestFromForm(env, values, makeId);
    expect(request.headers?.Authorization).toBe('ApiKey india-bangladesh-token');
  });

  test('creates a unique merchant reference when form value is blank', () => {
    const defaults = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const values: DepositRequestValues = {
      ...defaults.form,
      commonValues: {
        ...defaults.form.commonValues,
        merchantRef: '   ',
      },
    };

    const request = buildDepositRequestFromForm(env, values, makeId);
    expect((request.payload as Record<string, unknown>).merchant_ref).toBe('TEST_ORDER_fixed-id');
  });

  test('uses a manually provided deposit api key when present', () => {
    const defaults = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      createSeedDepositPresets(env, makeId),
    );
    const values: DepositRequestValues = {
      ...defaults.form,
      apiKey: 'manual-deposit-token',
    };

    const request = buildDepositRequestFromForm(env, values, makeId);
    expect(request.headers?.Authorization).toBe('ApiKey manual-deposit-token');
  });

  test('adds binding hint to failed create response', async () => {
    const runner = createRunner({
      httpClient: async () =>
        new Response(JSON.stringify({ code: 'binding_missing', message: 'merchant product not bound' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      logger: console,
      now: () => new Date(0),
      makeId,
      timeoutMs: 1000,
    });

    const result = await runner.run({
      name: 'deposit:create:test',
      method: 'POST',
      url: 'https://example.test',
      payload: {},
    });

    expect(buildDepositCreateResponse(result).hint).toContain('not bound to this product_no');
  });

  test('normalizes missing channels with seed defaults', () => {
    const normalized = normalizeDepositPresets(
      {
        common: {
          values: {
            merchantRef: 'TEST_ORDER_CUSTOM',
            returnUrl: 'https://custom.example.com/return',
          },
        } as Partial<DepositCommonConfig>,
        channels: {
          southafrica_cards: {
            commonValues: {
              productNo: 'DEP-CUSTOM-001',
              amount: '88.00',
              currencyCode: 'USD',
            },
            values: {
              payment_order: {
                collect: {
                  country_code: 'US',
                  product_detail: 'Collect order for %s',
                  product_name: 'Custom Product',
                  shopper_reference: 'CUSTOMER_001',
                  origin: 'https://www.amazon.com/',
                },
              },
            },
          } as Partial<DepositChannelConfig>,
        },
      } satisfies DepositPresetSource,
      env,
      makeId,
    );

    expect(normalized.channels.southafrica_cards.commonValues.productNo).toBe('DEP-CUSTOM-001');
    expect(
      ((normalized.channels.southafrica_cards.values.payment_order as Record<string, unknown>).collect as Record<string, string>)
        .product_name,
    ).toBe('Custom Product');
    expect(normalized.channels.linepay.commonValues.productNo).toBe('DEP-LINEPAY_ONLINE-ONLINE-TWD');
    expect(normalized.channels.international_credit_cards.commonValues.productNo).toBe(
      'DEP-FUTUREPAY_COLLECT-COLLECT-USD',
    );
  });

  test('preserves partial common fallback and whole-field schema and values precedence', () => {
    const sourceSchema = {
      source_only: { kind: 'text' as const, label: 'Source only', required: true },
    };
    const sourceValues = {
      payment_order: {
        collect: { product_name: 'Source only value' },
      },
    };

    const normalized = normalizeDepositPresets(
      {
        channels: {
          'loki-applepay-usd': {
            commonValues: { productNo: 'DEP-SOURCE-ONLY' },
            schema: sourceSchema,
            values: sourceValues,
          },
        },
      } satisfies DepositPresetSource,
      env,
      makeId,
    );

    expect(normalized.channels['loki-applepay-usd'].commonValues).toEqual({
      productNo: 'DEP-SOURCE-ONLY',
      amount: '10.00',
      currencyCode: 'USD',
    });
    expect(normalized.channels['loki-applepay-usd'].schema).toEqual(sourceSchema);
    expect(normalized.channels['loki-applepay-usd'].values).toEqual(sourceValues);
    expect(normalized.channels['loki-applepay-usd'].values).not.toHaveProperty(
      'checkout_url_type',
    );
  });

  test('updates and writes preset file by channel', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'deposit-preset-'));
    const dirPath = join(tempDir, 'deposit');
    await cp(sourceDirPath, dirPath, { recursive: true });
    const values = toDepositDefaultsResponse('linepay', env, createSeedDepositPresets(env, makeId)).form;
    values.commonValues.productNo = 'DEP-LINEPAY-CUSTOM';
    values.commonValues.merchantRef = 'TEST_ORDER_OVERRIDDEN';
    values.channelValues.merchant_ref = 'TEST_CHANNEL_MERCHANT_REF';

    const presets = await updateDepositPreset({
      dirPath,
      channel: 'linepay',
      values,
      env,
      makeId,
    });

    const savedCommon = await readFile(join(dirPath, 'common.json'), 'utf8');
    const savedChannel = await readFile(join(dirPath, 'channels', 'linepay.json'), 'utf8');
    const savedCommonPreset = JSON.parse(savedCommon) as { values?: Record<string, unknown> };
    const savedChannelPreset = JSON.parse(savedChannel) as { values?: Record<string, unknown> };
    expect(presets.channels.linepay.commonValues.productNo).toBe('DEP-LINEPAY-CUSTOM');
    expect(savedCommonPreset.values).not.toHaveProperty('merchantRef');
    expect(savedChannelPreset.values).not.toHaveProperty('merchant_ref');
    expect(savedChannel).toContain('"productNo": "DEP-LINEPAY-CUSTOM"');
  });
});
