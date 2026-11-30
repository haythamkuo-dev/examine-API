/// <reference lib="dom" />

import '../../tests/web-setup';
import { beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { SUBSCRIPTION_CHANNELS } from '../../src/core/env';
import { targetEnvironmentHeaderName } from '../../src/core/targetEnvironment';
import type {
  SubscriptionDefaultsResponse,
  SubscriptionDefaultsSavedResponse,
  SubscriptionFieldMap,
  SubscriptionFormValues,
  SubscriptionMerchantRefResponse,
  SubscriptionRequestValues,
} from '../../src/subscription/web';
import { normalizeCreateResult, SubscriptionPage } from './SubscriptionPage';
import { subscriptionChannelSearchMetadata } from './helper/channelSearchMetadata';
import { getSubscriptionChannelLabel } from './helper/subscriptionChannelLabels';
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
  updateModalField,
} from './testUtils';

const channel = 'southafrica_cards';

const commonSchema: SubscriptionFieldMap = {
  merchantRef: {
    kind: 'text',
    label: 'Merchant reference',
    required: false,
  },
  returnUrl: {
    kind: 'text',
    label: 'Return URL',
    required: true,
  },
};

const channelSchema: SubscriptionFieldMap = {
  product_name: {
    kind: 'text',
    label: 'Product name',
    required: true,
  },
};

const createForm = (overrides?: Partial<SubscriptionFormValues>): SubscriptionFormValues => ({
  channel: overrides?.channel ?? channel,
  commonValues: {
    returnUrl: 'https://merchant.example.com/subscription',
    ...(overrides?.commonValues ?? {}),
  },
  channelValues: {
    product_name: 'Subscription product',
    ...(overrides?.channelValues ?? {}),
  },
});

const createDefaultsResponse = (
  overrides?: Partial<SubscriptionDefaultsResponse>,
): SubscriptionDefaultsResponse => ({
  apiKey: 'subscription-default-key',
  availableChannels: [channel],
  channel,
  resolvedPlanId: 'plan-default',
  commonSchema,
  channelSchema,
  form: createForm(overrides?.form),
  ...overrides,
});

const createSavedDefaultsResponse = (
  productName: string,
): SubscriptionDefaultsSavedResponse => ({
  ok: true,
  apiKey: 'subscription-saved-key',
  availableChannels: [channel],
  channel,
  resolvedPlanId: 'plan-default',
  commonSchema,
  channelSchema,
  form: createForm({
    channelValues: {
      product_name: productName,
    },
  }),
});

const createMerchantRefResponse = (
  merchantRef: string,
): SubscriptionMerchantRefResponse => ({
  ok: true,
  merchantRef,
});

const renderSubscriptionPage = () => renderPage(<SubscriptionPage />);
const fetchHarness = createFetchHarness<SubscriptionRequestValues>({
  parseBody: (body) => readJsonBody<SubscriptionRequestValues>(body),
});
const { records: fetchRecords, setHandlers: setRouteHandlers } = fetchHarness;

const updatePlanIdFromModal = (
  view: ReturnType<typeof renderSubscriptionPage>,
  value: string,
  action: 'Confirm' | 'Cancel' = 'Confirm',
): Promise<void> => {
  const moreFieldsToggle = view.getByRole('button', { name: 'More fields' });
  if (moreFieldsToggle.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(moreFieldsToggle);
  }

  return updateModalField(view, 'Edit Plan ID', 'Plan ID', value, action);
};

beforeEach(() => {
  fetchHarness.reset();
  localStorage.clear();
  sessionStorage.clear();
  fetchHarness.install();
});

describe('normalizeCreateResult', () => {
  test('keeps JSON object response as structured success output', async () => {
    const response = new Response(
      JSON.stringify({
        requestName: 'subscription:create:default',
        ok: true,
        status: 200,
        request: { method: 'POST', url: 'https://example.test', payload: { value: 1 } },
        response: { ok: true },
        durationMs: 10,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

    const result = await normalizeCreateResult(response);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.message).toBe('Request sent successfully.');
    expect(result.raw).toEqual({ response: { ok: true } });
  });

  test('builds fallback error result for non-JSON failure response', async () => {
    const response = new Response('gateway failed', {
      status: 502,
      statusText: 'Bad Gateway',
      headers: { 'Content-Type': 'text/plain' },
    });

    const result = await normalizeCreateResult(response);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(502);
    expect(result.message).toBe('gateway failed');
    expect(result.details).toBeUndefined();
    expect(result.raw).toEqual({
      response: {
        status: 502,
        code: 'UNKNOWN_ERROR',
        message: 'gateway failed',
      },
    });
  });
});

describe('SubscriptionPage', () => {
  test('searches Subscription products using only the Subscription channel manifest', async () => {
    const selectedChannel = 'internationalCreditCard';
    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(
          createDefaultsResponse({
            availableChannels: [...SUBSCRIPTION_CHANNELS],
            channel: selectedChannel,
            form: createForm({ channel: selectedChannel }),
          }),
        ),
    });

    const view = renderSubscriptionPage();
    await view.findByRole('heading', { name: 'Subscription' });
    await view.findByText('Request builder');
    await openRequestBuilderChannel(view);

    const search = view.getByRole('combobox', { name: 'Channel' });
    const intercardFilter = view.getByRole('button', { name: 'Filter by Intercard' });
    fireEvent.click(intercardFilter);
    expect(intercardFilter).toHaveAttribute('aria-pressed', 'true');
    expect(
      view.getByRole('option', { name: getSubscriptionChannelLabel(selectedChannel) }),
    ).toHaveValue(selectedChannel);

    fireEvent.input(search, { target: { value: 'Futurepay Intercard' } });

    expect(
      view.getByRole('option', { name: getSubscriptionChannelLabel(selectedChannel) }),
    ).toHaveValue(selectedChannel);
    expect(view.queryByRole('option', { name: getSubscriptionChannelLabel('southafrica_cards') })).toBeNull();
    expect(Object.keys(subscriptionChannelSearchMetadata).sort()).toEqual(
      [...SUBSCRIPTION_CHANNELS].sort(),
    );
  });

  test('does not restore persisted form values on initial load', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
    });
    sessionStorage.setItem(
      `examine-api:draft:subscription:${channel}:local`,
      JSON.stringify({
        version: 2,
        updatedAt: '2026-01-01T00:00:00.000Z',
        values: createForm({
          commonValues: { returnUrl: 'https://edited.example.com/subscription' },
        }),
      }),
    );

    const view = renderSubscriptionPage();

    await waitFor(() => {
      expect(view.getByLabelText('Return URL *')).toHaveValue(
        'https://merchant.example.com/subscription',
      );
    });
  });

  test('renders preview API failures in the API result panel', async () => {
    const errorMessage = 'product_name is invalid';

    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      'POST /api/subscription/preview': async () =>
        jsonResponse(
          {
            ok: false,
            message: errorMessage,
          },
          { status: 400 },
        ),
    });

    const view = renderSubscriptionPage();

    await waitFor(() => {
      expect(view.getByRole('button', { name: 'Preview request' })).toBeEnabled();
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      const resultHeading = view.getByRole('heading', { name: 'API result' });
      const resultCard = resultHeading.parentElement?.parentElement?.parentElement;

      expect(resultCard).not.toBeNull();
      expect(within(resultCard as HTMLElement).getByText(errorMessage)).toBeInTheDocument();
      expect(within(resultCard as HTMLElement).getByText(/PREVIEW Status 400/)).toBeInTheDocument();
      expect(view.getByText(/Form state stays in memory/).parentElement).not.toContainElement(
        view.getByText(errorMessage),
      );
    });
  });

  test('translates subscription channel labels without changing channel values', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(createDefaultsResponse('southafrica_cards')),
    });

    const view = renderSubscriptionPage();
    await view.findByRole('heading', { name: 'Subscription' });
    await view.findByText('Request builder');

    await openRequestBuilderChannel(view);
    const channelCombobox = view.getByRole('combobox', { name: 'Channel' });
    fireEvent.input(channelCombobox, { target: { value: '' } });
    expect(view.getByRole('option', { name: '南非卡' })).toHaveValue('southafrica_cards');
    await closeModal(view);
    expect(getSubscriptionChannelLabel('unknown_channel')).toBe('unknown_channel');
  });

  test('renders an editable plan id field and updates merchant reference via generate', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      'POST /api/subscription/merchant-ref': async () =>
        jsonResponse(createMerchantRefResponse('GENERATED-SUB-001')),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });
    await view.findByText('Merchant reference', { exact: true });
    expect(view.queryByRole('textbox', { name: 'Merchant reference' })).toBeNull();
    expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    expect(view.queryByRole('button', { name: 'Edit Plan ID' })).toBeNull();
    expect(view.getByRole('button', { name: 'More fields' })).toHaveAttribute('aria-expanded', 'false');
    expect(view.getByText('subscription-default-key')).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'Edit API key' })).toBeInTheDocument();

    await updatePlanIdFromModal(view, 'plan-draft-override');

    expect(view.getByRole('button', { name: 'Edit Plan ID' })).toBeInTheDocument();

    await waitFor(() => {
      expect(view.getByText('plan-draft-override')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-SUB-001');
      expect(view.getByText('Merchant reference generated.')).toBeInTheDocument();
    });
  });

  test('does not restore merchant references across environment changes, reloads, or new drafts', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      [`GET /api/subscription/defaults?channel=${channel}`]: async () =>
        jsonResponse(
          createDefaultsResponse({
            form: createForm({
              commonValues: {
                merchantRef: 'merchant-reset-server',
              },
            }),
          }),
        ),
      'POST /api/subscription/merchant-ref': async () =>
        jsonResponse(createMerchantRefResponse('GENERATED-SUB-002')),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });
    await view.findByRole('button', { name: 'Generate' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-SUB-002');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: '產品' }));
    });

    await waitFor(() => {
      expect(view.getByText('環境: 產品')).toBeInTheDocument();
    });

    expectRequestBuilderFieldText(view, 'Merchant reference', '—');

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Reload defaults' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'New draft' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', '—');
    });
  });

  test('generation failures keep the previous merchant reference', async () => {
    let generateCalls = 0;

    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      'POST /api/subscription/merchant-ref': async () => {
        generateCalls += 1;

        if (generateCalls === 1) {
          return jsonResponse(createMerchantRefResponse('GENERATED-SUB-003'));
        }

        return textResponse('generator unavailable', {
          status: 500,
          statusText: 'Internal Server Error',
        });
      },
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-SUB-003');
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Generate' }));
    });

    await waitFor(() => {
      expect(view.getByText('generator unavailable')).toBeInTheDocument();
    });

    expectRequestBuilderFieldText(view, 'Merchant reference', 'GENERATED-SUB-003');
  });

  test('preview replaces the current merchant reference with the backend-generated value and create reuses it', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(
          createDefaultsResponse({
            form: createForm({
              commonValues: {
                merchantRef: 'subscription-preview-start',
              },
            }),
          }),
        ),
      'POST /api/subscription/preview': async (request) =>
        jsonResponse({
          request: {
            name: 'subscription:create:default',
            method: 'POST',
            url: 'https://gateway.example.test/subscription',
            headers: { Authorization: 'ApiKey ****-token' },
            payload: {
              merchant_ref: 'preview-generated-subscription',
            },
          },
        }),
      'POST /api/subscription/create': async (request) => {
        expect(request.body?.commonValues.merchantRef).toBe('preview-generated-subscription');

        return jsonResponse({
          requestName: 'subscription:create:default',
          ok: true,
          status: 200,
          request: {
            method: 'POST',
            url: 'https://gateway.example.test/subscription',
            payload: { merchant_ref: request.body?.commonValues.merchantRef },
          },
          response: { ok: true },
          durationMs: 8,
        });
      },
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });
    await view.findByText('Merchant reference', { exact: true });
    expectRequestBuilderFieldText(view, 'Merchant reference', '—');

    await updateApiKeyFromModal(view, 'typed-subscription-key');

    await updatePlanIdFromModal(view, 'plan-preview-override');

    await waitFor(() => {
      expect(view.getByText('typed-subscription-key')).toBeInTheDocument();
      expect(view.getByText('plan-preview-override')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    await waitFor(() => {
      expectRequestBuilderFieldText(view, 'Merchant reference', 'preview-generated-subscription');
    });
    expect(view.queryByText('Preview completed.')).toBeNull();
    expect(view.queryByText('subscription:preview:test')).toBeNull();
    expect(view.queryByText('https://gateway.example.test/subscription')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Send request' }));
    });

    await waitFor(() => {
      expect(view.getByText('Request sent successfully.')).toBeInTheDocument();
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === '/api/subscription/preview');
    const createCall = fetchRecords.find((record) => record.method === 'POST' && record.url === '/api/subscription/create');
    expect(previewCall?.body?.apiKey).toBe('typed-subscription-key');
    expect(previewCall?.body?.channelValues.subs_plan_id).toBe('plan-preview-override');
    expect(createCall?.body?.apiKey).toBe('typed-subscription-key');
    expect(createCall?.body?.channelValues.subs_plan_id).toBe('plan-preview-override');
  });

  test('cancels api key edits without applying the draft value', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      'POST /api/subscription/preview': async () =>
        jsonResponse({
          request: {
            name: 'subscription:create:default',
            method: 'POST',
            url: 'https://gateway.example.test/subscription',
            headers: { Authorization: 'ApiKey ****-token' },
            payload: {
              merchant_ref: 'preview-merchant',
            },
          },
        }),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });

    await updateApiKeyFromModal(view, 'cancelled-subscription-key', 'Cancel');

    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText('subscription-default-key')).toBeInTheDocument();
    expect(view.queryByText('cancelled-subscription-key')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === '/api/subscription/preview');
    expect(previewCall?.body?.apiKey).toBe('subscription-default-key');
  });

  test('updates the displayed plan id when the selected channel changes', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(
          createDefaultsResponse({
            availableChannels: ['southafrica_cards', 'rabbitLinePay'],
          }),
        ),
      'POST /api/subscription/preview': async () =>
        jsonResponse({
          request: {
            name: 'subscription:preview:test',
            method: 'POST',
            url: 'https://gateway.example.test/subscription',
            headers: {
              Authorization: 'ApiKey ****token',
            },
            payload: {
              merchant_ref: 'subscription-preview',
            },
          },
        }),
      'GET /api/subscription/defaults?channel=rabbitLinePay': async () =>
        jsonResponse(
          createDefaultsResponse({
            availableChannels: ['southafrica_cards', 'rabbitLinePay'],
            channel: 'rabbitLinePay',
            resolvedPlanId: 'plan-rabbit-linepay',
            form: createForm({
              channel: 'rabbitLinePay',
            }),
          }),
        ),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });
    expect(view.getByText('plan-default')).toBeInTheDocument();

    await updateApiKeyFromModal(view, 'typed-subscription-key');

    await selectRequestBuilderChannel(
      view,
      'rabbitLinePay',
      getSubscriptionChannelLabel('rabbitLinePay'),
    );

    await waitFor(() => {
      expect(view.getByText('plan-rabbit-linepay')).toBeInTheDocument();
    });

    expect(view.getByText('typed-subscription-key')).toBeInTheDocument();
    expect(view.queryByText('subscription-default-key')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === '/api/subscription/preview');
    expect(previewCall?.body?.apiKey).toBe('typed-subscription-key');
  });

  test('keeps the selected channel visible while channel defaults are still loading', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(
          createDefaultsResponse({
            availableChannels: ['southafrica_cards', 'rabbitLinePay'],
          }),
        ),
      'GET /api/subscription/defaults?channel=rabbitLinePay': async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return jsonResponse(
          createDefaultsResponse({
            availableChannels: ['southafrica_cards', 'rabbitLinePay'],
            channel: 'rabbitLinePay',
            resolvedPlanId: 'plan-rabbit-linepay',
            form: createForm({
              channel: 'rabbitLinePay',
            }),
          }),
        );
      },
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });

    await selectRequestBuilderChannel(
      view,
      'rabbitLinePay',
      getSubscriptionChannelLabel('rabbitLinePay'),
    );

    await waitFor(() => {
      expect(view.getByRole('button', { name: /Open channel selector/ })).toHaveTextContent(
        getSubscriptionChannelLabel('rabbitLinePay'),
      );
    });

    await waitFor(() => {
      expect(view.getByText('plan-rabbit-linepay')).toBeInTheDocument();
      expect(view.getByRole('button', { name: /Open channel selector/ })).toHaveTextContent(
        getSubscriptionChannelLabel('rabbitLinePay'),
      );
    });
  });

  test('updates the displayed plan id when the environment changes', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      [`GET /api/subscription/defaults?channel=${channel}`]: async () =>
        jsonResponse(
          createDefaultsResponse({
            apiKey: 'subscription-product-key',
            resolvedPlanId: 'plan-product-default',
          }),
        ),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });
    expect(view.getByText('plan-default')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: '產品' }));
    });

    await waitFor(() => {
      expect(view.getByText('plan-product-default')).toBeInTheDocument();
      expect(view.getByText('subscription-product-key')).toBeInTheDocument();
    });

    const productDefaultsCall = fetchRecords.find(
      (record) =>
        record.method === 'GET' &&
        record.url === `/api/subscription/defaults?channel=${channel}` &&
        record.headers.get(targetEnvironmentHeaderName) === 'product',
    );

    expect(productDefaultsCall).toBeDefined();
  });

  test('shows the exact missing-plan error and blocks request actions for the selected channel', async () => {
    const missingPlanMessage =
      'Missing subscription plan configuration for "rabbitLinePay". Expected env var: SUBSCRIPTION_PLAN_LINEPAY';

    setRouteHandlers({
      'GET /api/subscription/defaults': async () =>
        jsonResponse(
          createDefaultsResponse({
            availableChannels: ['southafrica_cards', 'rabbitLinePay'],
          }),
        ),
      'GET /api/subscription/defaults?channel=rabbitLinePay': async () =>
        jsonResponse(
          {
            ok: false,
            code: 'MISSING_SUBSCRIPTION_PLAN',
            message: missingPlanMessage,
          },
          { status: 400 },
        ),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });

    await selectRequestBuilderChannel(
      view,
      'rabbitLinePay',
      getSubscriptionChannelLabel('rabbitLinePay'),
    );

    await waitFor(() => {
      expect(view.getByRole('button', { name: /Open channel selector/ })).toHaveTextContent(
        getSubscriptionChannelLabel('rabbitLinePay'),
      );
      expect(view.getByRole('alert')).toHaveTextContent(missingPlanMessage);
    });

    expect(view.queryByRole('button', { name: 'Preview request' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Send request' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Save defaults' })).toBeNull();
    expect(view.getByRole('button', { name: 'Reload defaults' })).toBeInTheDocument();
    expect(view.getByRole('button', { name: 'New draft' })).toBeInTheDocument();
  });

  test('cancels plan id edits without applying the draft value', async () => {
    setRouteHandlers({
      'GET /api/subscription/defaults': async () => jsonResponse(createDefaultsResponse()),
      'POST /api/subscription/preview': async () =>
        jsonResponse({
          request: {
            name: 'subscription:create:default',
            method: 'POST',
            url: 'https://gateway.example.test/subscription',
            headers: { Authorization: 'ApiKey ****-token' },
            payload: {
              merchant_ref: 'preview-merchant',
            },
          },
        }),
    });

    const view = renderSubscriptionPage();

    await view.findByRole('heading', { name: 'Subscription' });

    await updatePlanIdFromModal(view, 'cancelled-plan-id', 'Cancel');

    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText('plan-default')).toBeInTheDocument();
    expect(view.queryByText('cancelled-plan-id')).toBeNull();

    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Preview request' }));
    });

    const previewCall = fetchRecords.find((record) => record.method === 'POST' && record.url === '/api/subscription/preview');
    expect(previewCall?.body?.channelValues.subs_plan_id).toBeUndefined();
  });
});
