import {
  JsonPanel,
  CheckoutUrlPanel,
  LoadingHero,
  OperatorThemeFrame,
  PageHero,
  ResultPanel,
  useOperatorTheme,
} from './pageChrome';
import { ApiKeyEditorTrigger, EditableSummaryFieldTrigger } from './ApiKeyEditorTrigger';
import { loadingLabels } from './helper/operatorShared';
import { getSubscriptionChannelLabel } from './helper/subscriptionChannelLabels';
import { subscriptionChannelSearchMetadata } from './helper/channelSearchMetadata';
import { RequestBuilderCard } from './requestBuilder';
export { normalizeCreateResult } from '../hooks/useSubscriptionOperator';
import { useSubscriptionOperator } from '../hooks/useSubscriptionOperator';

const pageTitle = 'Subscription';
const previewEmptyState = 'Run a preview to inspect the exact subscription request body, URL, and masked headers.';
const resultEmptyState = 'Send a subscription request to capture the raw response, status code, and diagnostics.';
const draftNotice =
  'Form state stays in memory only and resets on reload or new draft. Generated merchant references follow the same lifecycle.';

/**
 * Renders the subscription operator page for editing defaults, previewing payloads, and sending test requests.
 *
 * @returns The subscription test workbench page.
 */
export function SubscriptionPage() {
  const theme = useOperatorTheme();
  const {
    form,
    apiKey,
    commonSchema,
    channelSchema,
    channels,
    resolvedPlanId,
    canSubmit,
    hasMissingPlanConfig,
    preview,
    apiResult,
    loading,
    error,
    defaultsLogContext,
    previewLogContext,
    createLogContext,
    commonFieldOverrides,
    updateApiKey,
    updateCommonValue,
    updateChannelValue,
    onChannelChange,
    actions,
  } = useSubscriptionOperator(theme.mode);
  const draftPlanId =
    typeof form?.channelValues.subs_plan_id === 'string' ? form.channelValues.subs_plan_id : resolvedPlanId;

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
        scopeLabel="Subscription"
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
            channelLabel={getSubscriptionChannelLabel}
            channelSearchMetadata={subscriptionChannelSearchMetadata}
            channelDetail={(
              <ApiKeyEditorTrigger
                apiKey={apiKey}
                disabled={loading !== null}
                onConfirm={updateApiKey}
              />
            )}
            advancedDetail={(
              <EditableSummaryFieldTrigger
                label="Plan ID"
                value={draftPlanId}
                editLabel="Edit Plan ID"
                modalTitle="Edit Plan ID"
                modalDescription="Update the subscription plan id and confirm the change before applying it."
                inputId="subscription-plan-id-modal-input"
                disabled={loading !== null}
                onConfirm={(value) => updateChannelValue(['subs_plan_id'], value)}
              />
            )}
            commonSchema={commonSchema}
            commonValues={form.commonValues as Record<string, unknown>}
            onCommonValueChange={updateCommonValue}
            commonFieldOverrides={commonFieldOverrides}
            channelSchema={channelSchema}
            channelValues={form.channelValues}
            onChannelValueChange={updateChannelValue}
            loadingLabel={loading ? loadingLabels[loading] : 'Form ready'}
            disabled={loading !== null}
            actions={actions}
            footer={
              <>
                <p className="text-sm text-[color:var(--color-text-muted)]">{draftNotice}</p>
                {error ? (
                  <div
                    className="rounded-[18px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
                    role="alert"
                  >
                    {error}
                    {hasMissingPlanConfig && !canSubmit
                      ? ' Switch to a configured channel or fix the backend env before previewing or sending requests.'
                      : ''}
                  </div>
                ) : null}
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
          <CheckoutUrlPanel url={apiResult?.ok ? apiResult.checkoutUrl : undefined} />
          <div className="grid min-h-0 flex-1">
            <ResultPanel
              statusLabel={apiResult ? `${apiResult.action.toUpperCase()}${apiResult.status !== null ? ` Status ${apiResult.status}` : ''}` : null}
              message={apiResult?.message ?? null}
              details={apiResult?.details ?? null}
              ok={apiResult?.ok}
              raw={apiResult?.raw}
              emptyState={resultEmptyState}
              logContext={apiResult?.logContext ?? createLogContext}
              copyable
            />
          </div>
        </section>
      </section>
    </OperatorThemeFrame>
  );
}
