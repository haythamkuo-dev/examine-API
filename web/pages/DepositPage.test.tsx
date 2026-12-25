/// <reference lib="dom" />

import '../../tests/web-setup';
import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { DEPOSIT_CHANNELS } from '../../src/core/env';
import { targetEnvironmentHeaderName } from '../../src/core/targetEnvironment';
import type {
  DepositCreateResponse,
  DepositDefaultsResponse,
  DepositDefaultsSavedResponse,
  DepositFieldMap,
  DepositFormValues,
  DepositMerchantRefResponse,
  DepositPreviewResponse,
  DepositRequestValues,
} from '../../src/deposit/web';
import { DepositPage } from './DepositPage';
import { depositChannelSearchMetadata } from './helper/channelSearchMetadata';
import { getDepositChannelLabel } from './helper/depositChannelLabels';
import {
  createFetchHarness,
  closeModal,
  expectRequestBuilderFieldText,
  jsonResponse,
  openRequestBuilderChannel,
  readJsonBody,
  renderPage,
  selectRequestBuilderChannel,
  textResponse,
  updateApiKeyFromModal,
} from './testUtils';

const defaultsEndpoint = '/api/deposit/defaults';
const previewEndpoint = '/api/deposit/preview';
const createEndpoint = '/api/deposit/create';
const merchantRefEndpoint = '/api/deposit/merchant-ref';

const primaryChannel = DEPOSIT_CHANNELS[0];
const secondaryChannel = DEPOSIT_CHANNELS[1];
const specialDepositChannels = DEPOSIT_CHANNELS.filter(
  (channel): channel is 'bdt_worldpay' | 'inr_upi' =>
    channel === 'bdt_worldpay' || channel === 'inr_upi',
);
const [firstSpecialDepositChannel, secondSpecialDepositChannel] = specialDepositChannels;

if (!primaryChannel || !secondaryChannel || !firstSpecialDepositChannel || !secondSpecialDepositChannel) {
  throw new Error('Deposit channels are not configured.');
}

const commonSchema: DepositFieldMap = {
  productNo: {
    kind: 'text',
    label: 'Product number',
    required: true,
  },
  merchantRef: {
    kind: 'text',
    label: 'Merchant reference',
    required: false,
  },
  amount: {
    kind: 'text',
    label: 'Amount',
    required: true,
  },
  currencyCode: {
    kind: 'select',
    label: 'Currency code',
    required: true,
    options: [
      { label: 'US Dollar', value: 'USD' },
      { label: 'South African Rand', value: 'ZAR' },
      { label: 'Japanese Yen', value: 'JPY' },
    ],
  },
  returnUrl: {
    kind: 'text',
    label: 'Return URL',
    required: true,
  },
  operatorNote: {
    kind: 'textarea',
    label: 'Operator note',
  },
};

const channelSchema: DepositFieldMap = {
  approvalRequired: {
    kind: 'boolean',
    label: 'Approval required',
  },
  payment_order: {
    kind: 'object',
    label: 'Payment order',
    fields: {
      callbackKey: {
        kind: 'text',
        label: 'Callback key',
        required: true,
      },
      gatewayNote: {
        kind: 'textarea',
        label: 'Gateway note',
      },
    },
  },
  collects: {
    kind: 'array',
    label: 'Collects',
    itemLabel: 'Collect',
    itemSchema: {
      kind: 'object',
      label: 'Collect item',
      fields: {
        countryCode: {
          kind: 'text',
          label: 'Country code',
          required: true,
        },
        referenceTag: {
          kind: 'text',
          label: 'Reference tag',
        },
        enabled: {
          kind: 'boolean',
          label: 'Enabled flag',
        },
      },
    },
  },
};

const createForm = (channel: typeof primaryChannel, overrides?: Partial<DepositFormValues>): DepositFormValues => ({
  channel,
  commonValues: {
    productNo: `PROD-${channel}`,
    amount: '50.00',
    currencyCode: channel === secondaryChannel ? 'JPY' : 'ZAR',
    returnUrl: `https://merchant.example.com/${channel}`,
    ...(overrides?.commonValues ?? {}),
  },
  channelValues: {
    approvalRequired: false,
    payment_order: {
      callbackKey: `callback-${channel}`,
      gatewayNote: `note-${channel}`,
    },
    collects: [
      {
        countryCode: channel === secondaryChannel ? 'JP' : 'ZA',
        referenceTag: `reference-${channel}`,
        enabled: true,
      },
    ],
    ...(overrides?.channelValues ?? {}),
  },
});

const createDefaultsResponse = (
  channel: typeof primaryChannel,
  overrides?: Partial<DepositDefaultsResponse>,
): DepositDefaultsResponse => ({
  apiKey: `api-key-${channel}`,
  availableChannels: [primaryChannel, secondaryChannel, ...specialDepositChannels],
  channel,
  commonSchema,
  channelSchema,
  form: createForm(channel, overrides?.form),
  ...overrides,
});

const createPreviewResponse = (merchantRef: string): DepositPreviewResponse => ({
  request: {
    name: 'deposit:preview:test',
    method: 'POST',
    url: 'https://gateway.example.test/deposit',
    headers: {
      Authorization: 'ApiKey ****token',
    },
    payload: {
      merchant_ref: merchantRef,
    },
  },
});

const createMerchantRefResponse = (merchantRef: string): DepositMerchantRefResponse => ({
  ok: true,
  merchantRef,
});

const createResponseBody: DepositCreateResponse = {
  requestName: 'deposit:create:test',
  ok: true,
  status: 200,
  request: {
    method: 'POST',
    url: 'https://gateway.example.test/deposit',
    payload: {
      ok: true,
    },
  },
  response: {
    ok: true,
  },
  message: 'create completed',
  durationMs: 5,
};

const createSavedDefaultsResponse = (
  channel: typeof primaryChannel,
  productNo: string,
): DepositDefaultsSavedResponse => ({
  ok: true,
  apiKey: `saved-api-key-${channel}`,
  availableChannels: [primaryChannel, secondaryChannel, ...specialDepositChannels],
  channel,
  commonSchema,
  channelSchema,
  form: createForm(channel, {
    commonValues: {
      productNo,
    },
  }),
});

const clipboardWriteText = mock(async (_value: string): Promise<void> => {});
const originalClipboard = navigator.clipboard;
const renderDepositPage = () => renderPage(<DepositPage />);
const fetchHarness = createFetchHarness<DepositRequestValues>({
  parseBody: (body) => readJsonBody<DepositRequestValues>(body),
});
const { records: fetchRecords, setHandlers: setRouteHandlers } = fetchHarness;

beforeEach(() => {
  fetchHarness.reset();
  clipboardWriteText.mockClear();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWriteText },
  });
  localStorage.clear();
  sessionStorage.clear();
  fetchHarness.install();
});

afterEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: originalClipboard,
  });
});

describe('DepositPage', () => {
  test('translates deposit channel labels without changing channel values', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () =>
        jsonResponse(
          createDefaultsResponse('southafrica_cards', {
            availableChannels: ['southafrica_cards', 'pix_brl'],
          }),
        ),
    });

    const view = renderDepositPage();
    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByText('Request builder');

    await openRequestBuilderChannel(view);
    const channelCombobox = view.getByRole('combobox', { name: 'Channel' });
    fireEvent.input(channelCombobox, { target: { value: '' } });
    expect(view.getByRole('option', { name: '南非卡' })).toHaveValue('southafrica_cards');
    expect(view.getByRole('option', { name: '巴西pix支付' })).toHaveValue('pix_brl');
    await closeModal(view);
    expect(getDepositChannelLabel('pix_brl')).toBe('巴西pix支付');
    expect(getDepositChannelLabel('PAYPAY-JPY')).toBe('PAYPAY-JPY');
    expect(getDepositChannelLabel('dana_idr_usd')).toBe('DANA-Single-USD');
    expect(getDepositChannelLabel('duitnowqr_usd')).toBe('DUITNOW-Collect-USD');
    expect(getDepositChannelLabel('co_nequi_usd')).toBe('哥倫比亞nequi-USD');
    expect(getDepositChannelLabel('co_nequi_usd2')).toBe('nequi-single-USD');
    expect(getDepositChannelLabel('co_pse_usd')).toBe('pse-single-USD');
    expect(getDepositChannelLabel('skrill_usd')).toBe('skrill-USD');
    expect(getDepositChannelLabel('tng_single_usd')).toBe('馬來西亞-tng-single-美金');
    expect(getDepositChannelLabel('boost_myr_usd')).toBe('馬來西亞-boost-USD');
    expect(getDepositChannelLabel('tng_collect_usd')).toBe('馬來西亞-tng-collect-美金');
    expect(getDepositChannelLabel('googlepay_usd')).toBe('Google-pay-USD');
    expect(getDepositChannelLabel('loki-intercard-usd')).toBe('loki-MY');
    expect(getDepositChannelLabel('loki-googlepay-my-usd')).toBe('馬來西亞-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-sg-usd')).toBe('新加坡-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-vn-usd')).toBe('越南-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-th-usd')).toBe('泰國-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-ph-usd')).toBe('菲律賓-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-id-usd')).toBe('印尼-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-hk-usd')).toBe('香港-GP-USD');
    expect(getDepositChannelLabel('loki-googlepay-jp-jpy')).toBe('Google-pay-JPY');
    expect(getDepositChannelLabel('loki-applepay-usd')).toBe('Apple pay-USD');
    expect(getDepositChannelLabel('loki-applepay-my-usd')).toBe('Apple pay-MY');
    expect(getDepositChannelLabel('loki-applepay-ph-usd')).toBe('Apple pay-PH');
    expect(getDepositChannelLabel('loki-applepay-sg-usd')).toBe('Apple pay-SG');
    expect(getDepositChannelLabel('loki-applepay-th-usd')).toBe('Apple pay-TH');
    expect(getDepositChannelLabel('loki-applepay-vn-usd')).toBe('Apple pay-VN');
    expect(getDepositChannelLabel('loki-applepay-hk-usd')).toBe('Apple pay-HK');
    expect(getDepositChannelLabel('loki-applepay-id-usd')).toBe('Apple pay-ID');
    expect(getDepositChannelLabel('loki-applepay-jp-jpy')).toBe('Apple pay-JP');
    expect(getDepositChannelLabel('loki-intercard-sg-usd')).toBe('loki-SG');
    expect(getDepositChannelLabel('loki-intercard-sg-sgd')).toBe('loki-intercard-SGD');
    expect(getDepositChannelLabel('loki-intercard-vn-usd')).toBe('loki-VN');
    expect(getDepositChannelLabel('loki-intercard-th-usd')).toBe('loki-TH');
    expect(getDepositChannelLabel('loki-intercard-ph-usd')).toBe('loki-PH');
    expect(getDepositChannelLabel('loki-intercard-id-usd')).toBe('loki-ID');
    expect(getDepositChannelLabel('loki-intercard-hk-usd')).toBe('loki-HK');
    expect(getDepositChannelLabel('rabbit_single_usd')).toBe('rabbitLinepay-single');
    expect(getDepositChannelLabel('rabbit_collect_usd')).toBe('rabbitLinepay-collect');
    expect(getDepositChannelLabel('kplus_th_usd')).toBe('泰國-kplus-USD');
    expect(getDepositChannelLabel('th_tmn_usd')).toBe('泰國-TMN-USD');
    expect(getDepositChannelLabel('fpx_myr_usd')).toBe('馬來西亞-FPX');
    expect(getDepositChannelLabel('spei_mx_usd')).toBe('墨西哥-SPEI-USD');
    expect(getDepositChannelLabel('keypay-intercard-usd')).toBe('KeyPay-intercard-USD');
    expect(getDepositChannelLabel('ALIPAY-8000')).toBe('鴻運-8000-CNY');
    expect(getDepositChannelLabel('ALIPAY-6014')).toBe('鴻運-6014-CNY');
    expect(getDepositChannelLabel('WECHAT-6013')).toBe('鴻運-6013-CNY');
    expect(getDepositChannelLabel('WECHAT-6038')).toBe('鴻運-6038-CNY');
    expect(getDepositChannelLabel('WECHAT-6016')).toBe('鴻運-6016-CNY');
    expect(getDepositChannelLabel('WECHAT-6016-USD')).toBe('鴻運-6016-USD');
    expect(getDepositChannelLabel('ALIPAY-6014-USD')).toBe('鴻運-6014-USD');
    expect(getDepositChannelLabel('unknown_channel')).toBe('unknown_channel');
  });

  test('searches Deposit channels with their own approved metadata and manifest', async () => {
    const channel = 'ALIPAY-6014-USD';
    setRouteHandlers({
      'GET /api/deposit/defaults': async () =>
        jsonResponse(
          createDefaultsResponse(channel, {
            availableChannels: [...DEPOSIT_CHANNELS],
          }),
        ),
    });

    const view = renderDepositPage();
    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByText('Request builder');
    await openRequestBuilderChannel(view);

    const search = view.getByRole('combobox', { name: 'Channel' });
    fireEvent.input(search, { target: { value: 'HONGYUNPAY' } });

    expect(view.getByRole('option', { name: getDepositChannelLabel(channel) })).toHaveValue(channel);
    expect(view.queryByRole('option', { name: getDepositChannelLabel('pix_brl') })).toBeNull();

    fireEvent.input(search, { target: { value: '' } });
    expect(view.getByRole('button', { name: 'Filter by Loki' })).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'Filter by Intercard' })).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'Filter by Apple Pay' })).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'Filter by Google Pay' })).toBeInTheDocument();
    fireEvent.click(view.getByRole('button', { name: 'Filter by Loki' }));
    expect(view.getByRole('option', { name: getDepositChannelLabel('loki-intercard-usd') })).toHaveValue(
      'loki-intercard-usd',
    );
    expect(view.queryByRole('option', { name: getDepositChannelLabel('pix_brl') })).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Filter by Loki' }));
    fireEvent.input(search, { target: { value: 'KeyPay' } });
    expect(
      view.getByRole('option', { name: getDepositChannelLabel('keypay-intercard-usd') }),
    ).toHaveValue('keypay-intercard-usd');
    expect(Object.keys(depositChannelSearchMetadata).sort()).toEqual([...DEPOSIT_CHANNELS].sort());
  });

  test('loads defaults and renders the request builder', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
    });

    const view = renderDepositPage();

    expect(view.getByText('Loading server-side defaults for the selected channel.')).toBeInTheDocument();
    expect(view.container.querySelector('.lattice-loader[data-status="working"]')).toBeInTheDocument();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByText('Request builder');

    expect(view.getByText('Request builder')).toBeInTheDocument();
    expect(view.getByRole('button', { name: /Open channel selector/ })).toHaveTextContent(
      getDepositChannelLabel(primaryChannel),
    );
    expect(view.getByText(`api-key-${primaryChannel}`)).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'Edit API key' })).toBeInTheDocument();
    expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    expect(view.queryByRole('textbox', { name: 'Merchant reference' })).toBeNull();
  });

  test('wraps request fields in a scroll container with a max height', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByText('Request builder');

    const fieldsContainer = view.getByTestId('request-builder-fields');

    expect(fieldsContainer).toBeInTheDocument();
    expect(fieldsContainer.className).toContain('overflow-y-auto');
    expect(fieldsContainer.className).toContain('max-h-[32rem]');
    expect(fieldsContainer.className).toContain('lg:max-h-[calc(100vh-18rem)]');
  });

  test('submits the edited form to preview and renders the preview payload', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () =>
        jsonResponse(createPreviewResponse(`PREVIEW-${primaryChannel}`)),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByText('Request builder');
    await view.findByLabelText('Currency code *');

    await act(async () => {
      fireEvent.change(view.getByLabelText('Currency code *'), {
        target: { value: 'USD' },
      });
      fireEvent.click(view.getByLabelText('Approval required'));
      fireEvent.click(view.getByLabelText('Enabled flag'));
    });

    await updateApiKeyFromModal(view, 'typed-deposit-key');

    await waitFor(() => {
      expect(view.getByLabelText('Currency code *')).toHaveValue('USD');
      expect(view.getByText('typed-deposit-key')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      expect(view.queryByText('Preview completed.')).toBeNull();
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === previewEndpoint);
    expect(previewCall?.body?.apiKey).toBe('typed-deposit-key');
    expect(previewCall?.body?.commonValues.currencyCode).toBe('USD');

    const channelValues = previewCall?.body?.channelValues as {
      approvalRequired: boolean;
      collects: Array<{ countryCode: string; enabled: boolean; referenceTag: string }>;
      payment_order: { callbackKey: string; gatewayNote: string };
    };

    expect(channelValues.approvalRequired).toBe(true);
    expect(channelValues.collects[0]?.enabled).toBe(false);
    expectRequestBuilderFieldText(view, 'Merchant reference', `PREVIEW-${primaryChannel}`);
    expect(view.getAllByText(new RegExp(`"merchant_ref": "PREVIEW-${primaryChannel}"`))).toHaveLength(1);
    expect(view.queryByText('deposit:preview:test')).toBeNull();
    expect(view.queryByText('https://gateway.example.test/deposit')).toBeNull();
  });

  test('does not restore persisted form values on initial load', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
    });
    sessionStorage.setItem(
      `examine-api:draft:deposit:${primaryChannel}:local`,
      JSON.stringify({
        version: 2,
        updatedAt: '2026-01-01T00:00:00.000Z',
        values: createForm(primaryChannel, {
          commonValues: { amount: '99.00' },
        }),
      }),
    );

    const view = renderDepositPage();

    await waitFor(() => {
      expect(view.getByLabelText('Amount *')).toHaveValue('50.00');
    });
  });

  test('loads channel-specific defaults without restoring merchant candidates when switching channels', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () =>
        jsonResponse(createPreviewResponse(`SWITCH-${primaryChannel}`)),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-001')),
      [`GET /api/deposit/defaults?channel=${secondaryChannel}`]: async () =>
        jsonResponse(
          createDefaultsResponse(secondaryChannel, {
            form: createForm(secondaryChannel, {
              commonValues: {
                merchantRef: 'MERCHANT-SECONDARY',
                productNo: 'PROD-SECONDARY',
              },
            }),
          }),
        ),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByRole('button', { name: 'Generate' });

    await updateApiKeyFromModal(view, 'typed-deposit-key');

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await view.findByText('Merchant reference generated.');

    await selectRequestBuilderChannel(view, secondaryChannel, getDepositChannelLabel(secondaryChannel));

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });

    expectRequestBuilderFieldText(view, 'Product number *', 'PROD-SECONDARY');
    expect(view.queryByRole('textbox', { name: /Product number/ })).toBeNull();
    expect(view.getByText('typed-deposit-key')).toBeInTheDocument();
    expect(view.queryByText(`api-key-${secondaryChannel}`)).toBeNull();

    await selectRequestBuilderChannel(view, primaryChannel, getDepositChannelLabel(primaryChannel));

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === previewEndpoint);
    expect(previewCall?.body?.apiKey).toBe('typed-deposit-key');
  });

  test('switching to a special deposit channel resets the api key to that channel default', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${firstSpecialDepositChannel}`]: async () =>
        jsonResponse(createDefaultsResponse(firstSpecialDepositChannel)),
      'POST /api/deposit/preview': async () =>
        jsonResponse(createPreviewResponse(`SPECIAL-${firstSpecialDepositChannel}`)),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByRole('button', { name: 'Edit API key' });
    await updateApiKeyFromModal(view, 'typed-deposit-key');

    await selectRequestBuilderChannel(
      view,
      firstSpecialDepositChannel,
      getDepositChannelLabel(firstSpecialDepositChannel),
    );

    await waitFor(() => {
      expect(view.getByText(`api-key-${firstSpecialDepositChannel}`)).toBeInTheDocument();
    });

    expect(view.queryByText('typed-deposit-key')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === previewEndpoint);
    expect(previewCall?.body?.apiKey).toBe(`api-key-${firstSpecialDepositChannel}`);
  });

  test('switching from a special deposit channel back to a normal channel resets the api key to the normal default', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${firstSpecialDepositChannel}`]: async () =>
        jsonResponse(createDefaultsResponse(firstSpecialDepositChannel)),
      [`GET /api/deposit/defaults?channel=${secondSpecialDepositChannel}`]: async () =>
        jsonResponse(createDefaultsResponse(secondSpecialDepositChannel)),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () =>
        jsonResponse(createPreviewResponse(`RESET-${primaryChannel}`)),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await selectRequestBuilderChannel(
      view,
      firstSpecialDepositChannel,
      getDepositChannelLabel(firstSpecialDepositChannel),
    );

    await waitFor(() => {
      expect(view.getByText(`api-key-${firstSpecialDepositChannel}`)).toBeInTheDocument();
    });

    await updateApiKeyFromModal(view, 'typed-special-deposit-key');

    await selectRequestBuilderChannel(view, primaryChannel, getDepositChannelLabel(primaryChannel));

    await waitFor(() => {
      expect(view.getByText(`api-key-${primaryChannel}`)).toBeInTheDocument();
    });

    expect(view.queryByText('typed-special-deposit-key')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === previewEndpoint);
    expect(previewCall?.body?.apiKey).toBe(`api-key-${primaryChannel}`);
  });

  test('generates a new merchant reference and keeps it while shared fields change', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-002')),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByRole('button', { name: 'Generate' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-002');
    });

    expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-002');
    expectRequestBuilderFieldText(view, 'Product number *', `PROD-${primaryChannel}`);
    expect(view.queryByRole('textbox', { name: /Product number/ })).toBeNull();
    expect(view.getByText('ReadOnly')).toBeInTheDocument();
  });

  test('does not restore a server merchant reference when generation fails', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/merchant-ref': async () =>
        textResponse('generator unavailable', { status: 500, statusText: 'Internal Server Error' }),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await view.findByText('generator unavailable');
    expectRequestBuilderFieldText(view, 'Merchant reference', '—');
  });

  test('does not restore the generated merchant reference when reloading defaults', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(
          createDefaultsResponse(primaryChannel, {
            form: createForm(primaryChannel, {
              commonValues: {
                merchantRef: 'MERCHANT-RELOADED',
                productNo: 'PROD-RELOADED',
              },
            }),
          }),
        ),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-003')),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-003');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Reload defaults' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });

    expectRequestBuilderFieldText(view, 'Product number *', 'PROD-RELOADED');
  });

  test('resets the api key to the backend default when the environment changes', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(
          createDefaultsResponse(primaryChannel, {
            apiKey: 'product-deposit-key',
          }),
        ),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await updateApiKeyFromModal(view, 'typed-deposit-key');

    expect(view.getByText('typed-deposit-key')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: '產品' }));
    });

    await waitFor(() => {
      expect(view.getByText('product-deposit-key')).toBeInTheDocument();
    });

    const productDefaultsCall = fetchRecords.find(
      (record) =>
        record.method === 'GET' &&
        record.url === `${defaultsEndpoint}?channel=${primaryChannel}` &&
        record.headers.get(targetEnvironmentHeaderName) === 'product',
    );

    expect(productDefaultsCall).toBeDefined();
  });

  test('reload defaults clears the merchant reference instead of restoring a backend value', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(
          createDefaultsResponse(primaryChannel, {
            form: createForm(primaryChannel, {
              commonValues: {
                merchantRef: 'MERCHANT-NEW-DRAFT',
              },
            }),
          }),
        ),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-004')),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-004');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Reload defaults' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });
  });

  test('submits create requests and shows the API result', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/create': async () => jsonResponse(createResponseBody),
    });

    const view = renderDepositPage();

    await view.findByRole('button', { name: 'Send request' });
    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Send request' }));
    });

    await view.findByText('Request sent successfully.');
    expect(view.getByText(/"response":/)).toBeInTheDocument();
    expect(view.queryByText(/"requestName": "deposit:create:test"/)).toBeNull();
    expect(view.getAllByText('模式 沙盒 · 目標 沙盒代理').length).toBeGreaterThan(0);
    expect(view.getByText('/api/deposit/create')).toBeInTheDocument();
  });

  test('clears a previous checkout URL before previewing a new request', async () => {
    const checkoutUrl = 'https://checkout.example.test/deposit/previous';
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/create': async () => jsonResponse({ ...createResponseBody, checkoutUrl }),
      'POST /api/deposit/preview': async () => jsonResponse(createPreviewResponse('PREVIEW-AFTER-CREATE')),
    });

    const view = renderDepositPage();
    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Send request' }));
    });
    await view.findByRole('link', { name: 'Open checkout' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    expect(view.queryByRole('link', { name: 'Open checkout' })).toBeNull();
    await view.findByText(/"merchant_ref": "PREVIEW-AFTER-CREATE"/);
  });

  test('preview replaces the current merchant reference and create reuses it', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async (request) =>
        jsonResponse(createPreviewResponse('PREVIEW-GENERATED')),
      'POST /api/deposit/create': async (request) => {
        expect(request.body?.commonValues.merchantRef).toBe('PREVIEW-GENERATED');
        return jsonResponse(createResponseBody);
      },
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    expectRequestBuilderFieldText(view, 'Merchant reference', '—');

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'PREVIEW-GENERATED');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Send request' }));
    });

    await view.findByText('Request sent successfully.');
  });

  test('copies the request preview JSON and shows the success icon', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () => jsonResponse(createPreviewResponse('PREVIEW-COPY')),
    });

    const view = renderDepositPage();
    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      expect(view.getAllByRole('button', { name: 'Copy JSON' }).length).toBe(2);
    });

    await act(async () => {
      fireEvent.click(view.getAllByRole('button', { name: 'Copy JSON' })[0]!);
    });

    expect(clipboardWriteText).toHaveBeenCalledWith(JSON.stringify({ payload: { merchant_ref: 'PREVIEW-COPY' } }, null, 2));
    expect(view.getByRole('button', { name: 'Copied JSON' })).toBeInTheDocument();
  });

  test('copies the API result JSON', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/create': async () => jsonResponse(createResponseBody),
    });

    const view = renderDepositPage();
    await view.findByRole('heading', { name: 'Deposit' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Send request' }));
    });

    await view.findByText('Request sent successfully.');
    await act(async () => {
      const copyButton = view.getAllByRole('button', { name: 'Copy JSON' }).find((button) => !button.hasAttribute('disabled'));
      expect(copyButton).toBeDefined();
      fireEvent.click(copyButton!);
    });

    expect(clipboardWriteText).toHaveBeenCalledWith(JSON.stringify({ response: createResponseBody.response }, null, 2));
    expect(view.getByRole('button', { name: 'Copied JSON' })).toBeInTheDocument();
  });

  test('toggles the operator environment mode and persists the selected target', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-ENV')),
    });

    const firstView = renderDepositPage();

    await firstView.findByRole('heading', { name: 'Deposit' });
    expect(firstView.getByText('環境: 沙盒')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(firstView.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(firstView, 'Merchant reference', 'GENERATED-ENV');
    });

    await act(async () => {
      fireEvent.click(firstView.getByRole('button', { name: '產品' }));
    });

    await waitFor(() => {
      expect(firstView.getByText('環境: 產品')).toBeInTheDocument();
    });

    expect(localStorage.getItem('examine-api.operator-environment')).toBe('product');

    firstView.unmount();

    const secondView = renderDepositPage();

    await secondView.findByRole('heading', { name: 'Deposit' });
    expect(secondView.getByText('環境: 產品')).toBeInTheDocument();
    expectRequestBuilderFieldText(secondView, 'Merchant reference', '—');
  });

  test('reload defaults resets the current merchant reference without affecting the local api key draft', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/merchant-ref': async () => jsonResponse(createMerchantRefResponse('GENERATED-SAVE')),
      [`GET /api/deposit/defaults?channel=${primaryChannel}`]: async () =>
        jsonResponse(
          createDefaultsResponse(primaryChannel, {
            form: createForm(primaryChannel, {
              commonValues: {
                merchantRef: 'MERCHANT-RESET-SERVER',
              },
            }),
          }),
        ),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await updateApiKeyFromModal(view, 'typed-deposit-key');

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-SAVE');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Reload defaults' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });
    expect(view.getByText('typed-deposit-key')).toBeInTheDocument();
  });

  test('cancels api key edits without applying the draft value', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () => jsonResponse(createPreviewResponse(`PREVIEW-${primaryChannel}`)),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });

    await updateApiKeyFromModal(view, 'cancelled-deposit-key', 'Cancel');

    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText(`api-key-${primaryChannel}`)).toBeInTheDocument();
    expect(view.queryByText('cancelled-deposit-key')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      expect(view.queryByText('Preview completed.')).toBeNull();
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === previewEndpoint);
    expect(previewCall?.body?.apiKey).toBe(`api-key-${primaryChannel}`);
  });

  test('shows an error state when loading defaults fails', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () =>
        textResponse('defaults unavailable', { status: 503, statusText: 'Service Unavailable' }),
    });

    const view = renderDepositPage();

    await view.findByText('API 503 from /api/deposit/defaults: defaults unavailable');
    expect(view.getByText('Failed after')).toBeInTheDocument();
    expect(view.container.querySelector('svg.animate-spin')).not.toBeInTheDocument();
    expect(view.queryByRole('heading', { name: 'Request builder' })).not.toBeInTheDocument();
  });

  test('shows API diagnostics when preview fails after a required field is cleared', async () => {
    setRouteHandlers({
      'GET /api/deposit/defaults': async () => jsonResponse(createDefaultsResponse(primaryChannel)),
      'POST /api/deposit/preview': async () =>
        textResponse('commonValues.amount is required', {
          status: 400,
          statusText: 'Bad Request',
        }),
    });

    const view = renderDepositPage();

    await view.findByRole('heading', { name: 'Deposit' });
    await view.findByRole('button', { name: 'More fields' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'More fields' }));
    });

    await act(async () => {
      fireEvent.change(view.getByRole('textbox', { name: /Amount/ }), {
        target: { value: '' },
      });
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const errorMessage = 'commonValues.amount is required';
    await view.findByText(errorMessage);

    const resultHeading = view.getByRole('heading', { name: 'API result' });
    const resultCard = resultHeading.parentElement?.parentElement?.parentElement;
    expect(resultCard).not.toBeNull();
    expect(within(resultCard as HTMLElement).getByText(errorMessage)).toBeInTheDocument();
    expect(view.getByText(/Form state stays in memory/).parentElement).not.toContainElement(
      view.getByText(errorMessage),
    );
  });
});
