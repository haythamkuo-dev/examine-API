import { describe, expect, test } from 'bun:test';
import {
  checksumPresetImportRow,
  comparePresetImportParity,
  createPresetImportSourceRows,
  planPresetImport,
  type PresetImportSourceRow,
  type PresetImportTargetRow,
} from './presetImport';

const feature = 'deposit' as const;
const channel = 'sample-channel';
const channelTarget = 'preset_channels:' + feature + ':' + channel;
const setTarget = 'preset_sets:' + feature;

const readyAuditEntries = [
  {
    feature,
    sourceFile: 'deposit/common.json',
    targetRow: setTarget,
    status: 'ready' as const,
  },
  {
    feature,
    sourceFile: 'deposit/channels/sample-channel.json',
    targetRow: channelTarget,
    status: 'ready' as const,
  },
];

const createSourceRows = (): PresetImportSourceRow[] => [
  {
    feature,
    targetRow: setTarget,
    sourceFile: 'deposit/common.json',
    readiness: 'ready',
    values: {
      commonValues: { returnUrl: 'https://merchant.example/return' },
    },
  },
  {
    feature,
    channel,
    targetRow: channelTarget,
    sourceFile: 'deposit/channels/sample-channel.json',
    readiness: 'ready',
    values: {
      channelCommonValues: { productNo: 'PRODUCT-1' },
      channelValues: { payment_order: { merchant_ref: 'fixed-template-value' } },
    },
  },
];

const createTargetRows = (): PresetImportTargetRow[] => [
  {
    targetRow: setTarget,
    values: { commonValues: { returnUrl: 'https://old.example/return' } },
  },
  {
    targetRow: channelTarget,
    values: {
      channelCommonValues: { productNo: 'PRODUCT-1' },
      channelValues: { payment_order: { merchant_ref: 'fixed-template-value' } },
    },
  },
];

describe('preset import source normalization', () => {
  test('removes only top-level runtime merchant references from persistent rows', () => {
    const rows = createPresetImportSourceRows({
      feature,
      projection: {
        commonValues: {
          returnUrl: 'https://merchant.example/return',
          merchantRef: 'transient-common-value',
        },
        channels: {
          [channel]: {
            channelCommonValues: { merchantReference: 'transient-channel-common-value' },
            channelValues: {
              merchantRef: 'transient-channel-payload-value',
              payment_order: { merchant_ref: 'fixed-template-value' },
            },
          },
        },
      },
      channels: [{ channel, auditTarget: channelTarget }],
      auditEntries: readyAuditEntries,
    });

    expect(rows[0]?.values).toEqual({
      commonValues: { returnUrl: 'https://merchant.example/return' },
    });
    expect(rows[1]?.values).toEqual({
      channelCommonValues: {},
      channelValues: {
        payment_order: { merchant_ref: 'fixed-template-value' },
      },
    });
  });

  test('checksums do not depend on JSON object key order', () => {
    const first = { commonValues: { returnUrl: 'url', nested: { a: 1, b: 2 } } };
    const second = { commonValues: { nested: { b: 2, a: 1 }, returnUrl: 'url' } };

    expect(checksumPresetImportRow(first)).toBe(checksumPresetImportRow(second));
  });
});

describe('preset import planning', () => {
  test('marks identical rows as no-op and divergent rows for pre-cutover reconciliation', () => {
    const rows = planPresetImport(createSourceRows(), createTargetRows(), 'pre-cutover');

    expect(rows.map((row) => row.result)).toEqual(['updated', 'no-op']);
    expect(rows[0]?.difference.keysByColumn.commonValues).toEqual(['returnUrl']);
    expect(rows[1]?.difference.columns).toEqual([]);
  });

  test('records divergent runtime rows as conflicts and leaves missing rows additive', () => {
    const rows = planPresetImport(
      [
        createSourceRows()[0]!,
        {
          feature,
          channel: 'new-channel',
          targetRow: 'preset_channels:' + feature + ':new-channel',
          sourceFile: 'deposit/channels/new-channel.json',
          readiness: 'deferred',
          values: { channelCommonValues: {}, channelValues: {} },
        },
      ],
      createTargetRows(),
      'runtime',
    );

    expect(rows.map((row) => row.result)).toEqual(['conflict', 'inserted']);
    expect(rows[1]?.readiness).toBe('deferred');
    expect(rows[0]?.resultReason).toContain('left it unchanged');
  });

  test('reports incomplete parity when a target row still has a legacy merchant reference', () => {
    const sourceRows = createSourceRows();
    const targetRows = createTargetRows();
    targetRows[0]!.values.commonValues = {
      returnUrl: 'https://merchant.example/return',
      merchantRef: 'legacy-persistent-value',
    };

    const plan = planPresetImport(sourceRows, targetRows, 'runtime');
    const parity = comparePresetImportParity(sourceRows, targetRows);

    expect(plan[0]?.result).toBe('conflict');
    expect(plan[0]?.transientKeyRemovalRequired).toBe(true);
    expect(parity.complete).toBe(false);
    expect(parity.mismatches[0]?.transientKeyRemovalRequired).toBe(true);
  });

  test('reports target-only rows without deleting them during import planning', () => {
    const extraTargetRow = {
      targetRow: 'preset_channels:' + feature + ':legacy-channel',
      values: { channelCommonValues: {}, channelValues: {} },
    };
    const parity = comparePresetImportParity(createSourceRows(), [
      ...createTargetRows(),
      extraTargetRow,
    ]);

    expect(parity.complete).toBe(false);
    expect(parity.unexpectedTargetRows).toEqual([
      {
        targetRow: extraTargetRow.targetRow,
        targetChecksum: checksumPresetImportRow(extraTargetRow.values),
        reason: 'Target contains a row without a source manifest entry; the importer left it unchanged.',
      },
    ]);
  });

  test('rejects invalid source readiness before producing an import plan', () => {
    const invalidSourceRows = createSourceRows();
    invalidSourceRows[0]!.readiness = 'invalid';

    expect(() => planPresetImport(invalidSourceRows, [], 'pre-cutover')).toThrow(
      'Invalid preset source cannot be imported',
    );
  });
});

