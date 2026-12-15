---
name: manage-deposit-products
description: "Add or update Deposit product and channel presets from supplied request JSON or API examples in this repository."
---

# Manage Deposit Products

Use this skill when a user provides a new or changed Deposit product definition, request JSON, or API example. Follow the root `AGENTS.md` for project-wide architecture, permissions, testing, and completion requirements. Do not create or update design documents unless the user asks for one.

## Interpret the request

- Treat the supplied JSON as the expected **outbound request body**. Keep request fields such as `product_no`, `amount`, `return_url`, and `payment_order` at the root when the API example places them there; nest only fields the API nests, such as `payment_order.collect`.
- The repository stores editable product presets in a different internal format: channel files under `data/deposit/channels/` use `commonValues`, `schema`, and `values`. Map the supplied request into that format; do not replace the preset format with a raw request body.
- Decide whether the user wants a distinct selectable channel or a change to an existing channel. For a new `product_no` meant to coexist with current products, add a channel. Do not silently repoint an existing channel when that would change its product behavior.
- Use the user-provided display name. Derive a channel ID from the provider/product/currency pattern already used in the catalog and check for collisions. Ask only when the distinction between adding and replacing would materially change existing behavior.
- `merchant_ref` is generated per request by the existing flow. Do not persist an example value from the supplied JSON as a fixed reference.
- Map `product_no` to `commonValues.productNo`, `amount.amount` to `commonValues.amount`, and `amount.currency_code` to `commonValues.currencyCode`. Map product-specific request fields to preset `values` and expose editable fields through the matching `schema`.
- Reuse existing common fields and schemas. Before adding schema or defaults, inspect the closest channel and shared/family schema in `src/deposit/presets.ts`. If the request shape is already supported, reuse that schema or family base and change only this product's preset values. Add or extend schema fields only for fields the new product contract actually requires; do not duplicate common fields such as product number, amount, currency, or return URL in `channelValues`.
- Preserve a supplied product-specific `return_url` at channel scope so it does not change other products' shared callback URL. Inspect the current preset load/save behavior before changing this; if channel-scoped persistence is not supported, add the smallest compatible change and verify that saving it does not mutate the shared value.
- Do not invent provider-required fields or defaults. Reuse a matching product family only when its request contract supports the supplied fields; otherwise identify the missing requirement and ask the user.

## Implement the catalog change

Use the code discovery workflow required by root `AGENTS.md` (prefer codebase-memory graph tools, with targeted search as a fallback). Compare the request with the closest existing Deposit product and inspect its preset, payload builder, tests, labels, and search metadata.

For a new channel, update the applicable pieces together:

- `src/core/env.ts`: Deposit channel manifest and token class, following the provider's existing credential setup.
- `src/deposit/presets.ts`: field schema and seed defaults.
- `data/deposit/channels/<channel-id>.json`: persisted defaults in the repository's preset format.
- `src/domains/deposit.ts`: typed legacy template, if required by the `Record<DepositChannel, ...>` catalog.
- `web/pages/helper/depositChannelLabels.ts`: exact operator-facing label.
- `web/pages/helper/channelSearchMetadata.ts`: provider and product relation used for channel search. Update its approved mapping test when a provider/product relation is added.

For updates, avoid adding a duplicate channel and preserve unrelated presets. Do not change business logic in HTTP routes; keep request composition in the existing Deposit domain/form layers.

## Verify the behavior

Choose and run the gates required by root `AGENTS.md`. Add or update only tests tied to a concrete product risk. Typical risks are a preset producing the wrong root-level API payload, a channel-specific callback leaking into other channels, or a channel being absent from display/search. Use the lowest layer that proves each risk, and record `Risk → Test → Test layer` in the delivery summary. If a database integration gate is applicable, leave `bun run test:db` to the user or CI and remind them.

In the final summary, state the channel ID and display name, the mapped request fields, whether `merchant_ref` remains generated, the gates actually run and their results, and any remaining uncertainty or required decision.
