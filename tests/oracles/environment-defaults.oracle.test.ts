/// <reference lib="dom" />

import { act, fireEvent, render, within } from '@testing-library/react';
import fc from 'fast-check';
import React from 'react';
import { oracleProperty, differs, pass } from '@tanstack/oracles';
import { AppThemeProvider, useAppTheme } from '../../web/pages/pageChrome';
import { DepositPage } from '../../web/pages/DepositPage';
import { PayoutPage } from '../../web/pages/PayoutPage';
import { ModalProvider } from '../../web/pages/utils/modal';
import { DEPOSIT_CHANNELS, PAYOUT_CHANNELS } from '../../src/core/env';
import { targetEnvironmentHeaderName } from '../../src/core/targetEnvironment';

type PageKind = 'deposit' | 'payout';
type EnvironmentMode = 'local' | 'product';

interface History {
  page: PageKind;
  initialMode: EnvironmentMode;
  channelIndex: number;
}

interface FieldObservation {
  label: string;
  value: string | null;
}

interface BundleObservation {
  commonField: FieldObservation | null;
  channelField: FieldObservation | null;
  apiKey: string | null;
}

interface Model {
  newerBundle: BundleObservation;
}

interface StaleFirstSnapshot {
  bundle: BundleObservation;
  selectedMode: EnvironmentMode | null;
  sendRequestEnabled: boolean;
}

interface CreateRequestObservation {
  mode: EnvironmentMode | null;
  apiKey: string | null;
}

interface StaleFirstModel {
  whileNewerPending: StaleFirstSnapshot;
  currentBundle: BundleObservation;
  currentCreateRequest: CreateRequestObservation;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

interface DefaultsRequest {
  mode: EnvironmentMode;
  response: Deferred<Response>;
}

interface DefaultsHarness {
  page: ReturnType<typeof render>;
  requests: DefaultsRequest[];
  createRequests: CreateRequestObservation[];
  resolveRequest: (index: number) => Promise<void>;
  clickEnvironment: (mode: EnvironmentMode) => Promise<void>;
  clickSendRequest: () => Promise<void>;
  dispose: () => void;
}

const lawId = 'environment-defaults.newer-applied-bundle-survives-older-response';
const newerAppliedState = 'newer defaults bundle applied before older response';
const staleFirstLawId = 'environment-defaults.older-response-cannot-enable-stale-first-submit';
const staleFirstState = 'older response arrived while newer environment defaults were pending';
const environmentModes: ReadonlyArray<EnvironmentMode> = ['local', 'product'];

const historyArbitrary = fc.record({
  page: fc.constantFrom<PageKind>('deposit', 'payout'),
  initialMode: fc.constantFrom<EnvironmentMode>('local', 'product'),
  channelIndex: fc.integer({
    min: 0,
    max: Math.max(DEPOSIT_CHANNELS.length, PAYOUT_CHANNELS.length) - 1,
  }),
});

const otherMode = (mode: EnvironmentMode): EnvironmentMode =>
  mode === 'local' ? 'product' : 'local';

const channelFor = (history: History): string => {
  const channels = history.page === 'deposit' ? DEPOSIT_CHANNELS : PAYOUT_CHANNELS;
  const channel = channels[history.channelIndex % channels.length];

  if (!channel) {
    throw new Error(`No ${history.page} channels are available for this history.`);
  }

  return channel;
};

const bundleFor = (page: PageKind, mode: EnvironmentMode): BundleObservation => {
  const marker = `${page}-${mode}`;

  return {
    commonField: {
      label: `${marker}-common-schema`,
      value: `${marker}-common-form`,
    },
    channelField: {
      label: `${marker}-channel-schema`,
      value: `${marker}-channel-form`,
    },
    apiKey: `${marker}-key`,
  };
};

const defaultsResponseFor = (history: History, mode: EnvironmentMode) => {
  const marker = `${history.page}-${mode}`;

  return {
    apiKey: `${marker}-key`,
    availableChannels: [channelFor(history)],
    channel: channelFor(history),
    commonSchema: {
      commonMarker: {
        kind: 'text',
        label: `${marker}-common-schema`,
        required: false,
      },
    },
    channelSchema: {
      channelMarker: {
        kind: 'text',
        label: `${marker}-channel-schema`,
        required: false,
      },
    },
    form: {
      channel: channelFor(history),
      commonValues: { commonMarker: `${marker}-common-form` },
      channelValues: { channelMarker: `${marker}-channel-form` },
    },
  };
};

const deferred = <T,>(): Deferred<T> => {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });

  return { promise, resolve: resolvePromise };
};

function InitialModeSeeder({ mode }: { mode: EnvironmentMode }) {
  const { setEnvironmentMode } = useAppTheme();

  return React.createElement(
    'button',
    { type: 'button', onClick: () => setEnvironmentMode(mode) },
    'Set initial environment',
  );
}

const seedInitialMode = async (mode: EnvironmentMode): Promise<void> => {
  if (mode === 'local') {
    return;
  }

  const seeder = render(
    React.createElement(
      AppThemeProvider,
      null,
      React.createElement(InitialModeSeeder, { mode }),
    ),
  );

  await act(async () => {
    fireEvent.click(seeder.getByRole('button', { name: 'Set initial environment' }));
  });
  seeder.unmount();
}

const pageElementFor = (page: PageKind): React.ReactElement =>
  page === 'deposit' ? React.createElement(DepositPage) : React.createElement(PayoutPage);

const modeButtonName = (mode: EnvironmentMode): string =>
  mode === 'local' ? '沙盒' : '產品';

const readSelectedMode = (container: HTMLElement): EnvironmentMode | null => {
  const group = within(container).getByRole('group', {
    name: 'Operator environment mode',
  });
  const selected = [...group.querySelectorAll('button')].find(
    (button) => button.getAttribute('aria-pressed') === 'true',
  );
  const selectedName = selected?.textContent?.trim();

  if (selectedName === modeButtonName('local')) {
    return 'local';
  }

  if (selectedName === modeButtonName('product')) {
    return 'product';
  }

  return null;
};

const inputValue = (element: HTMLElement | null): string | null => {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value;
  }

  return null;
};

const readBundle = (
  container: HTMLElement,
  page: PageKind,
): BundleObservation => {
  const view = within(container);
  let commonField: FieldObservation | null = null;
  let channelField: FieldObservation | null = null;
  let apiKey: string | null = null;

  for (const mode of environmentModes) {
    const marker = `${page}-${mode}`;
    const commonLabel = `${marker}-common-schema`;
    const channelLabel = `${marker}-channel-schema`;
    const commonInput = view.queryByRole('textbox', { name: commonLabel });
    const channelInput = view.queryByRole('textbox', { name: channelLabel });

    if (commonInput) {
      commonField = { label: commonLabel, value: inputValue(commonInput) };
    }

    if (channelInput) {
      channelField = { label: channelLabel, value: inputValue(channelInput) };
    }

    const candidateApiKey = `${marker}-key`;
    if (view.queryByText(candidateApiKey, { exact: true })) {
      apiKey = candidateApiKey;
    }
  }

  return { commonField, channelField, apiKey };
};

const readStaleFirstSnapshot = (
  container: HTMLElement,
  page: PageKind,
): StaleFirstSnapshot => {
  const view = within(container);
  const sendRequest = view.getByRole('button', { name: 'Send request' });

  return {
    bundle: readBundle(container, page),
    selectedMode: readSelectedMode(container),
    sendRequestEnabled: !sendRequest.hasAttribute('disabled'),
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFieldObservation = (value: unknown): value is FieldObservation => {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.label === 'string' &&
    (typeof value.value === 'string' || value.value === null)
  );
};

const isBundleObservation = (value: unknown): value is BundleObservation => {
  if (!isRecord(value)) {
    return false;
  }

  return (
    (value.commonField === null || isFieldObservation(value.commonField)) &&
    (value.channelField === null || isFieldObservation(value.channelField)) &&
    (typeof value.apiKey === 'string' || value.apiKey === null)
  );
};

const bundleAt = (
  observations: ReadonlyArray<{ checkpoint: string; value: unknown }>,
  checkpoint: string,
): BundleObservation | undefined => {
  const value = observations.find((observation) => observation.checkpoint === checkpoint)?.value;

  return isBundleObservation(value) ? value : undefined;
};

const isSameBundle = (actual: unknown, expected: BundleObservation): boolean =>
  JSON.stringify(actual) === JSON.stringify(expected);

const openDefaultsHarness = async (history: History): Promise<DefaultsHarness> => {
  const originalFetch = globalThis.fetch;
  const requests: DefaultsRequest[] = [];
  const createRequests: CreateRequestObservation[] = [];
  let unmount: () => void = () => {};
  let disposed = false;
  window.localStorage.clear();

  const dispose = (): void => {
    if (disposed) {
      return;
    }

    disposed = true;
    unmount();
    globalThis.fetch = originalFetch;
    window.localStorage.clear();
  };

  try {
    await seedInitialMode(history.initialMode);

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const modeHeader = new Headers(init?.headers).get(targetEnvironmentHeaderName);
      if (init?.method?.toUpperCase() === 'POST') {
        let body: unknown = null;
        if (typeof init.body === 'string') {
          try {
            body = JSON.parse(init.body) as unknown;
          } catch {
            body = null;
          }
        }

        createRequests.push({
          mode: modeHeader === 'local' || modeHeader === 'product' ? modeHeader : null,
          apiKey: isRecord(body) && typeof body.apiKey === 'string' ? body.apiKey : null,
        });
        return new Response(
          JSON.stringify({ ok: true, status: 201, response: { accepted: true } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (modeHeader !== 'local' && modeHeader !== 'product') {
        throw new Error(`Defaults request has an unexpected environment header: ${modeHeader}.`);
      }

      const response = deferred<Response>();
      requests.push({ mode: modeHeader, response });
      return response.promise;
    }) as typeof globalThis.fetch;

    const page = render(
      React.createElement(
        AppThemeProvider,
        null,
        React.createElement(ModalProvider, null, pageElementFor(history.page)),
      ),
    );
    unmount = page.unmount;

    const requestAt = (index: number): DefaultsRequest => {
      const request = requests[index];
      if (!request) {
        throw new Error(`Expected defaults request ${index}, but it did not start.`);
      }

      return request;
    };
    const resolveRequest = async (index: number): Promise<void> => {
      const request = requestAt(index);
      await act(async () => {
        request.response.resolve(
          new Response(JSON.stringify(defaultsResponseFor(history, request.mode)), {
            headers: { 'Content-Type': 'application/json' },
          }),
        );
        await request.response.promise;
      });
    };
    const clickEnvironment = async (mode: EnvironmentMode): Promise<void> => {
      const group = within(page.container).getByRole('group', {
        name: 'Operator environment mode',
      });
      await act(async () => {
        fireEvent.click(within(group).getByRole('button', { name: modeButtonName(mode) }));
      });
    };
    const clickSendRequest = async (): Promise<void> => {
      await act(async () => {
        fireEvent.click(page.getByRole('button', { name: 'Send request' }));
      });
    };

    await resolveRequest(0);
    await act(async () => {
      fireEvent.click(page.getByRole('button', { name: 'More fields' }));
    });

    return {
      page,
      requests,
      createRequests,
      resolveRequest,
      clickEnvironment,
      clickSendRequest,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

const oracleDriver = async (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const harness = await openDefaultsHarness(history);
  try {
    await harness.clickEnvironment(otherMode(history.initialMode));
    await harness.clickEnvironment(history.initialMode);

    const expectedRequestModes = [
      history.initialMode,
      otherMode(history.initialMode),
      history.initialMode,
    ];
    if (
      harness.requests.length !== expectedRequestModes.length ||
      expectedRequestModes.some((mode, index) => harness.requests[index]?.mode !== mode)
    ) {
      throw new Error('The page did not start the expected environment defaults requests.');
    }

    await harness.resolveRequest(2);
    const afterNewerResponse = readBundle(harness.page.container, history.page);
    observe('after newer response', afterNewerResponse);
    if (isSameBundle(afterNewerResponse, bundleFor(history.page, history.initialMode))) {
      observe('reach', newerAppliedState);
    }

    await harness.resolveRequest(1);
    observe('after older response', readBundle(harness.page.container, history.page));
  } finally {
    harness.dispose();
  }
};

const staleFirstOracleDriver = async (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const harness = await openDefaultsHarness(history);
  try {
    await harness.clickEnvironment(otherMode(history.initialMode));
    await harness.clickEnvironment(history.initialMode);

    const expectedRequestModes = [
      history.initialMode,
      otherMode(history.initialMode),
      history.initialMode,
    ];
    if (
      harness.requests.length !== expectedRequestModes.length ||
      expectedRequestModes.some((mode, index) => harness.requests[index]?.mode !== mode)
    ) {
      throw new Error('The page did not start the expected environment defaults requests.');
    }

    await harness.resolveRequest(1);
    observe('reach', staleFirstState);
    observe(
      'older response while newer pending',
      readStaleFirstSnapshot(harness.page.container, history.page),
    );

    await harness.resolveRequest(2);
    observe('after newest response', readBundle(harness.page.container, history.page));
    await harness.clickSendRequest();
    observe('request after newest response', harness.createRequests.at(-1) ?? null);
  } finally {
    harness.dispose();
  }
};

const constructedHistory = (
  name: string,
  page: PageKind,
  initialMode: EnvironmentMode,
  enters = newerAppliedState,
) => ({
  name,
  enters: [enters],
  bases: 1,
  build: (base: History): History => ({
    ...base,
    page,
    initialMode,
    channelIndex: 0,
  }),
});

oracleProperty<History, Model>({
  id: lawId,
  law: {
    statement:
      'If a newer environment response has applied, any older response arriving afterward must not change the form, common schema, channel schema, or API key.',
    authority:
      'Decision by haytham (GitHub login haythamkuo-dev), 2026-12-16, confirming the narrow law for the reported environment-switch race.',
    limits:
      'This law starts after the newer response is visibly applied; it does not cover an older response arriving while the newer response is still pending. The UI fixture observes one common field, one channel field, and the API key on deposit and payout pages, across both environment directions and available channels. It does not cover request failures, channel changes, or other pages.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 25,
    fixedSeeds: [20261216],
    constructed: [
      constructedHistory('deposit local after newer', 'deposit', 'local'),
      constructedHistory('deposit product after newer', 'deposit', 'product'),
      constructedHistory('payout local after newer', 'payout', 'local'),
      constructedHistory('payout product after newer', 'payout', 'product'),
    ],
    states: [newerAppliedState],
  },
  model: (history): Model => ({
    newerBundle: bundleFor(history.page, history.initialMode),
  }),
  driver: oracleDriver,
  reached: (_history, observations, expected) => {
    const afterNewer = bundleAt(observations, 'after newer response');
    return afterNewer && isSameBundle(afterNewer, expected.newerBundle)
      ? [newerAppliedState]
      : [];
  },
  check: (_history, observations, expected) => {
    const afterNewer = bundleAt(observations, 'after newer response');
    const afterOlder = bundleAt(observations, 'after older response');
    if (
      !afterNewer ||
      !afterOlder ||
      !isSameBundle(afterNewer, expected.newerBundle)
    ) {
      return pass;
    }

    return (
      differs(
        'after older response',
        lawId,
        afterOlder,
        expected.newerBundle,
        'older response changed the defaults bundle after the newer response was applied',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'older bundle replaces the applied newer bundle',
      law: lawId,
      difference: 'older response changed the defaults bundle',
      history: { constructed: 'deposit local after newer' },
      corrupt: (observations, history) => {
        const olderIndex = observations.findIndex(
          (observation) => observation.checkpoint === 'after older response',
        );
        if (olderIndex < 0) {
          return undefined;
        }

        return observations.map((observation, index) =>
          index === olderIndex
            ? {
                ...observation,
                value: bundleFor(history.page, otherMode(history.initialMode)),
              }
            : observation,
        );
      },
    },
  ],
  owns: [
    'web/hooks/useDepositOperator.ts#loadDefaults',
    'web/hooks/usePayoutOperator.ts#loadDefaults',
  ],
  timeout: 30_000,
});

oracleProperty<History, StaleFirstModel>({
  id: staleFirstLawId,
  law: {
    statement:
      'While the newest selected-environment defaults request is pending, an older response must not replace the current bundle or enable Send request; after the newest response applies, a create request must use that environment’s API key.',
    authority:
      'Decision by haytham (GitHub login haythamkuo-dev), 2026-12-16, confirming a stale-first law for the reported environment-switch race.',
    limits:
      'This law covers the older response arriving while the latest request for the selected environment is pending, followed by a create request on deposit and payout pages in both environment directions. It does not cover failed latest requests, channel changes, or other pages.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 25,
    fixedSeeds: [20261217],
    constructed: [
      constructedHistory('deposit local stale first', 'deposit', 'local', staleFirstState),
      constructedHistory('deposit product stale first', 'deposit', 'product', staleFirstState),
      constructedHistory('payout local stale first', 'payout', 'local', staleFirstState),
      constructedHistory('payout product stale first', 'payout', 'product', staleFirstState),
    ],
    states: [staleFirstState],
  },
  model: (history): StaleFirstModel => ({
    whileNewerPending: {
      bundle: bundleFor(history.page, history.initialMode),
      selectedMode: history.initialMode,
      sendRequestEnabled: false,
    },
    currentBundle: bundleFor(history.page, history.initialMode),
    currentCreateRequest: {
      mode: history.initialMode,
      apiKey: bundleFor(history.page, history.initialMode).apiKey,
    },
  }),
  driver: staleFirstOracleDriver,
  reached: (_history, observations) =>
    observations.some(
      (observation) =>
        observation.checkpoint === 'reach' && observation.value === staleFirstState,
    )
      ? [staleFirstState]
      : [],
  check: (_history, observations, expected) => {
    const whilePending = observations.find(
      (observation) => observation.checkpoint === 'older response while newer pending',
    )?.value;
    const afterNewest = bundleAt(observations, 'after newest response');
    const createRequest = observations.find(
      (observation) => observation.checkpoint === 'request after newest response',
    )?.value;

    return (
      differs(
        'older response while newer pending',
        staleFirstLawId,
        whilePending,
        expected.whileNewerPending,
        'older response replaced the current bundle or enabled sending while newer defaults were pending',
      ) ??
      differs(
        'after newest response',
        staleFirstLawId,
        afterNewest,
        expected.currentBundle,
        'newest response did not apply the current environment bundle',
      ) ??
      differs(
        'request after newest response',
        staleFirstLawId,
        createRequest,
        expected.currentCreateRequest,
        'create request did not use the selected environment and its API key',
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'older bundle replaces defaults and enables send while current request is pending',
      law: staleFirstLawId,
      difference: 'older response replaced the current bundle or enabled sending',
      history: { constructed: 'deposit local stale first' },
      corrupt: (observations, history) => {
        const pendingIndex = observations.findIndex(
          (observation) => observation.checkpoint === 'older response while newer pending',
        );
        if (pendingIndex < 0) {
          return undefined;
        }

        const otherBundle = bundleFor(history.page, otherMode(history.initialMode));
        return observations.map((observation, index) =>
          index === pendingIndex
            ? {
                ...observation,
                value: {
                  bundle: otherBundle,
                  selectedMode: history.initialMode,
                  sendRequestEnabled: true,
                },
              }
            : observation,
        );
      },
    },
  ],
  owns: [
    'web/hooks/useDepositOperator.ts#loadDefaults',
    'web/hooks/usePayoutOperator.ts#loadDefaults',
  ],
  timeout: 30_000,
});
