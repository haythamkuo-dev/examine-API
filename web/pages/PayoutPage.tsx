import {
  JsonPanel,
  CheckoutUrlPanel,
  LoadingHero,
  OperatorThemeFrame,
  PageHero,
  ResultPanel,
  useOperatorTheme,
} from './pageChrome';
import { ApiKeyEditorTrigger } from './ApiKeyEditorTrigger';
import { loadingLabels } from './helper/operatorShared';
import { getPayoutChannelLabel } from './helper/payoutChannelLabels';
import { payoutChannelSearchMetadata } from './helper/channelSearchMetadata';
import {
  RequestBuilderCard,
} from './requestBuilder';
export { normalizeCreateResult, shouldHidePayoutField } from '../hooks/usePayoutOperator';
import { usePayoutOperator } from '../hooks/usePayoutOperator';

const pageTitle = 'Payout';
const previewEmptyState = 'Run a preview to inspect the exact request body, URL, and masked headers.';
const resultEmptyState = 'Send a request to capture the raw response, status code, and diagnostics.';
const draftNotice =
  'Form state stays in memory only and resets on reload or new draft. Generated merchant references follow the same lifecycle.';

/**
 * Renders the payout operator page for editing defaults, previewing payloads, and sending payout tests.
 *
 * @returns The payout test workbench page.
 */
export function PayoutPage() {
  const theme = useOperatorTheme();
  const {
    form,
    apiKey,
    commonSchema,
    channelSchema,
    channels,
    preview,
    result,
    loading,
    error,
    defaultsLogContext,
    previewLogContext,
    createLogContext,
    commonFieldOverrides,
    channelFieldOverrides,
    visibilityResolver,
    updateApiKey,
    updateCommonValue,
    updateChannelValue,
    onChannelChange,
    actions,
  } = usePayoutOperator(theme.mode);

  if (!form) {
    return (
      <OperatorThemeFrame>
        <LoadingHero
          title={pageTitle}
          message={loading === 'defaults' ? 'Loading server-side defaults for the selected channel.' : error || 'Unable to load defaults.'}
          isLoading={loading === 'defaults'}
          environmentLabel={theme.environmentLabel}
          targetLabel={defaultsLogContext.targetLabel}
        />
      </OperatorThemeFrame>
    );
  }

  return (
    <OperatorThemeFrame>
      <PageHero
        title={pageTitle}
        scopeLabel="Payout"
        environmentLabel={theme.environmentLabel}
        environmentMode={theme.mode}
        onEnvironmentChange={theme.setMode}
      />

      <section className="flex flex-col gap-6 sm:flex-row">
        <form
          className="sm:w-2/5 sm:min-w-[280px] sm:max-w-[460px] sm:shrink-0"
          onSubmit={(event) => event.preventDefault()}
        >
          <RequestBuilderCard
            channels={channels}
            selectedChannel={form.channel}
            onChannelChange={onChannelChange}
            channelLabel={getPayoutChannelLabel}
            channelSearchMetadata={payoutChannelSearchMetadata}
            channelDetail={(
              <ApiKeyEditorTrigger
                apiKey={apiKey}
                disabled={loading !== null}
                onConfirm={updateApiKey}
              />
            )}
            commonSchema={commonSchema}
            commonValues={form.commonValues as Record<string, unknown>}
            onCommonValueChange={updateCommonValue}
            commonFieldOverrides={commonFieldOverrides}
            channelFieldOverrides={channelFieldOverrides}
            channelSchema={channelSchema}
            channelValues={form.channelValues}
            onChannelValueChange={updateChannelValue}
            loadingLabel={loading ? loadingLabels[loading] : 'Form ready'}
            disabled={loading !== null}
            actions={actions}
            visibilityResolver={visibilityResolver}
            footer={
              <>
                <p className="text-sm text-[color:var(--color-text-muted)]">{draftNotice}</p>
                {error ? <p className="text-sm text-[color:var(--color-text-muted)]">{error}</p> : null}
              </>
            }
          />
        </form>

        <section className="flex min-w-0 flex-1 flex-col gap-6">
          <JsonPanel
            title="Request preview"
            body={preview ? { payload: preview.request.payload } : null}
            emptyState={previewEmptyState}
            logContext={previewLogContext}
            copyable
          />
          <CheckoutUrlPanel url={result?.ok ? result.checkoutUrl : undefined} />
          <div className="grid min-h-0 flex-1">
            <ResultPanel
              statusLabel={
                result
                  ? `${result.action.toUpperCase()}${result.status !== null ? ` Status ${result.status}` : ''}`
                  : null
              }
              message={result?.message ?? null}
              details={result?.details ?? null}
              ok={result?.ok}
              raw={result?.raw}
              emptyState={resultEmptyState}
              logContext={result?.logContext ?? createLogContext}
              copyable
            />
          </div>
        </section>
      </section>
    </OperatorThemeFrame>
  );
}
