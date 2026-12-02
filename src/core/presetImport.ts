import { createHash } from 'node:crypto';
import {
  stripTransientMerchantReferenceKeys,
  type PersistentPresetProjection,
  type PresetFeature,
} from './presetStorage';
import type { BackendChannelManifestEntry } from './env';
import type { PresetAuditEntry, PresetAuditStatus } from './presetAudit';

export type PresetImportCutoverState = 'pre-cutover' | 'runtime';
export type PresetImportResult = 'inserted' | 'no-op' | 'updated' | 'conflict';

export type PresetImportRowValues = {
  commonValues?: Record<string, unknown>;
  channelCommonValues?: Record<string, unknown>;
  channelValues?: Record<string, unknown>;
};

export type PresetImportSourceRow = {
  feature: PresetFeature;
  channel?: string;
  targetRow: string;
  sourceFile: string;
  readiness: PresetAuditStatus;
  values: PresetImportRowValues;
  error?: string;
};

export type PresetImportTargetRow = {
  targetRow: string;
  values: PresetImportRowValues;
  createdAt?: string;
  updatedAt?: string;
};

export type PresetImportDifference = {
  columns: string[];
  keysByColumn: Record<string, string[]>;
};

export type PresetImportManifestRow = PresetImportSourceRow & {
  sourceChecksum: string;
  targetChecksumBefore: string | null;
  targetChecksumAfter: string | null;
  transientKeyRemovalRequired: boolean;
  difference: PresetImportDifference;
  result: PresetImportResult;
  resultReason?: string;
};

export type PresetImportDatabaseSet = {
  feature: PresetFeature;
  commonValues: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type PresetImportDatabaseChannel = {
  feature: PresetFeature;
  channel: string;
  channelCommonValues: Record<string, unknown>;
  channelValues: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type PresetImportDatabaseSnapshot = {
  capturedAt: string;
  presetSets: PresetImportDatabaseSet[];
  presetChannels: PresetImportDatabaseChannel[];
};

export type PresetImportParity = {
  complete: boolean;
  mismatches: Array<{
    targetRow: string;
    sourceChecksum: string;
    targetChecksum: string | null;
    transientKeyRemovalRequired: boolean;
    reason: string;
  }>;
  unexpectedTargetRows: Array<{
    targetRow: string;
    targetChecksum: string;
    reason: string;
  }>;
};

const canonicalizeJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
        .map(([key, entry]) => [key, canonicalizeJsonValue(entry)]),
    );
  }

  return value;
};

const canonicalJsonStringify = (value: unknown): string => {
  const result = JSON.stringify(canonicalizeJsonValue(value));
  if (typeof result !== 'string') {
    throw new TypeError('Preset projection cannot be represented as JSON.');
  }

  return result;
};

const canonicalizeRowValues = (values: PresetImportRowValues): PresetImportRowValues => {
  const normalized: PresetImportRowValues = {};
  if (values.commonValues !== undefined) {
    normalized.commonValues = stripTransientMerchantReferenceKeys(values.commonValues);
  }
  if (values.channelCommonValues !== undefined) {
    normalized.channelCommonValues = stripTransientMerchantReferenceKeys(
      values.channelCommonValues,
    );
  }
  if (values.channelValues !== undefined) {
    normalized.channelValues = stripTransientMerchantReferenceKeys(values.channelValues);
  }

  return normalized;
};

const hasTransientMerchantReference = (values: PresetImportRowValues): boolean =>
  canonicalJsonStringify(values) !== canonicalJsonStringify(canonicalizeRowValues(values));

/**
 * Creates the feature and channel source rows that the importer will reconcile.
 *
 * @param feature Feature represented by the normalized projection.
 * @param projection Loader-normalized persistent projection for the feature.
 * @param channels Code-owned channel manifest for the feature.
 * @param auditEntries Audit inventory for the frozen JSON snapshot.
 * @returns Source rows with manifest identity, readiness, and transient merchant values removed.
 * @throws {TypeError} When a projection row does not match the source audit inventory.
 */
export const createPresetImportSourceRows = <Channel extends string>(options: {
  feature: PresetFeature;
  projection: PersistentPresetProjection<Channel>;
  channels: readonly Pick<BackendChannelManifestEntry<Channel>, 'channel' | 'auditTarget'>[];
  auditEntries: readonly PresetAuditEntry[];
}): PresetImportSourceRow[] => {
  const { feature, projection, channels, auditEntries } = options;
  const auditByTarget = new Map(
    auditEntries
      .filter((entry) => entry.feature === feature)
      .map((entry) => [entry.targetRow, entry] as const),
  );
  const usedTargets = new Set<string>();
  const rows: PresetImportSourceRow[] = [];

  const addRow = (
    targetRow: string,
    channel: string | undefined,
    values: PresetImportRowValues,
  ): void => {
    const entry = auditByTarget.get(targetRow);
    if (!entry || usedTargets.has(targetRow)) {
      throw new TypeError('Preset projection does not match the source audit inventory: ' + targetRow);
    }
    usedTargets.add(targetRow);
    rows.push({
      feature,
      ...(channel === undefined ? {} : { channel }),
      targetRow,
      sourceFile: entry.sourceFile,
      readiness: entry.status,
      values: canonicalizeRowValues(values),
      ...(entry.error ? { error: entry.error } : {}),
    });
  };

  addRow('preset_sets:' + feature, undefined, {
    commonValues: projection.commonValues,
  });

  for (const manifestEntry of channels) {
    const channelProjection = projection.channels[manifestEntry.channel];
    if (!channelProjection) {
      throw new TypeError(
        'Preset projection is missing code-owned channel ' + manifestEntry.channel + '.',
      );
    }

    addRow(manifestEntry.auditTarget, manifestEntry.channel, {
      channelCommonValues: channelProjection.channelCommonValues,
      channelValues: channelProjection.channelValues,
    });
  }

  if (usedTargets.size !== auditByTarget.size) {
    throw new TypeError('Preset source audit inventory contains rows outside the code-owned manifest.');
  }

  return rows;
};

/**
 * Calculates a stable SHA-256 checksum for one persistent preset row projection.
 *
 * @param values Persistent JSONB columns for one preset row.
 * @returns A hexadecimal SHA-256 checksum that is independent of object key order.
 * @throws {TypeError} When the row cannot be represented as JSON.
 */
export const checksumPresetImportRow = (values: PresetImportRowValues): string =>
  createHash('sha256').update(canonicalJsonStringify(canonicalizeRowValues(values))).digest('hex');

const valueAtColumn = (
  values: PresetImportRowValues,
  column: string,
): Record<string, unknown> => {
  const value = values[column as keyof PresetImportRowValues];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
};

const createDifference = (
  source: PresetImportRowValues,
  target: PresetImportRowValues | undefined,
): PresetImportDifference => {
  if (!target) {
    const columns = Object.keys(source).sort();
    return {
      columns,
      keysByColumn: Object.fromEntries(
        columns.map((column) => [column, Object.keys(valueAtColumn(source, column)).sort()]),
      ),
    };
  }

  const columns = [...new Set([...Object.keys(source), ...Object.keys(target)])].sort();
  const keysByColumn: Record<string, string[]> = {};
  for (const column of columns) {
    const sourceValues = valueAtColumn(source, column);
    const targetValues = valueAtColumn(target, column);
    const keys = [...new Set([...Object.keys(sourceValues), ...Object.keys(targetValues)])]
      .filter((key) => {
        const sourceValue = sourceValues[key];
        const targetValue = targetValues[key];
        if (sourceValue === undefined || targetValue === undefined) {
          return sourceValue !== targetValue;
        }
        return canonicalJsonStringify(sourceValue) !== canonicalJsonStringify(targetValue);
      })
      .sort();
    if (keys.length > 0) {
      keysByColumn[column] = keys;
    }
  }

  return {
    columns: Object.keys(keysByColumn).sort(),
    keysByColumn,
  };
};

/**
 * Plans row-level insert, no-op, update, and conflict results against one target snapshot.
 *
 * @param sourceRows Loader-normalized rows to import.
 * @param targetRows Existing rows captured from PostgreSQL before the transaction writes.
 * @param cutoverState State recorded for this specific target database.
 * @returns An auditable row plan with source, target, and difference checksums.
 * @throws {TypeError} When source row identities are duplicated or invalid rows are present.
 */
export const planPresetImport = (
  sourceRows: readonly PresetImportSourceRow[],
  targetRows: readonly PresetImportTargetRow[],
  cutoverState: PresetImportCutoverState,
): PresetImportManifestRow[] => {
  const targetByRow = new Map(targetRows.map((row) => [row.targetRow, row] as const));
  const seen = new Set<string>();

  return sourceRows.map((source) => {
    if (seen.has(source.targetRow)) {
      throw new TypeError('Preset import contains a duplicate target row: ' + source.targetRow);
    }
    seen.add(source.targetRow);
    if (source.readiness === 'invalid') {
      throw new TypeError('Invalid preset source cannot be imported: ' + source.sourceFile);
    }

    const normalizedSource = {
      ...source,
      values: canonicalizeRowValues(source.values),
    };
    const target = targetByRow.get(source.targetRow);
    const sourceChecksum = checksumPresetImportRow(normalizedSource.values);
    const targetChecksumBefore = target ? checksumPresetImportRow(target.values) : null;
    const equal = targetChecksumBefore === sourceChecksum;
    const transientKeyRemovalRequired = target !== undefined && hasTransientMerchantReference(target.values);
    const result: PresetImportResult = !target
      ? 'inserted'
      : equal && !transientKeyRemovalRequired
        ? 'no-op'
        : cutoverState === 'pre-cutover'
          ? 'updated'
          : 'conflict';
    const resultReason = result === 'conflict'
      ? transientKeyRemovalRequired
        ? 'Existing runtime row contains a transient merchant reference; the importer left it unchanged.'
        : 'Existing runtime row differs from this source snapshot; the importer left it unchanged.'
      : undefined;

    return {
      ...normalizedSource,
      sourceChecksum,
      targetChecksumBefore,
      targetChecksumAfter: targetChecksumBefore,
      transientKeyRemovalRequired,
      difference: createDifference(normalizedSource.values, target?.values),
      result,
      ...(resultReason ? { resultReason } : {}),
    };
  });
};

/**
 * Converts a PostgreSQL export into the comparable row projections used by the importer.
 *
 * @param snapshot Preset tables captured from PostgreSQL.
 * @returns All exported rows without timestamps or database-only metadata.
 * @throws {TypeError} When the snapshot cannot be converted to row projections.
 */
export const getPresetImportTargetRows = (
  snapshot: PresetImportDatabaseSnapshot,
): PresetImportTargetRow[] => [
  ...snapshot.presetSets.map((row) => ({
    targetRow: 'preset_sets:' + row.feature,
    values: { commonValues: row.commonValues },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  })),
  ...snapshot.presetChannels.map((row) => ({
    targetRow: 'preset_channels:' + row.feature + ':' + row.channel,
    values: {
      channelCommonValues: row.channelCommonValues,
      channelValues: row.channelValues,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  })),
];

/**
 * Checks that every source row has the same persistent projection in the target export.
 *
 * @param sourceRows Loader-normalized source rows.
 * @param targetRows Rows from the post-import PostgreSQL export.
 * @returns Parity status and checksums for every mismatch.
 * @throws {TypeError} When a source or target row cannot be represented as JSON.
 */
export const comparePresetImportParity = (
  sourceRows: readonly PresetImportSourceRow[],
  targetRows: readonly PresetImportTargetRow[],
): PresetImportParity => {
  const targetByRow = new Map(targetRows.map((row) => [row.targetRow, row] as const));
  const sourceTargets = new Set(sourceRows.map((row) => row.targetRow));
  const mismatches = sourceRows.flatMap((source) => {
    const target = targetByRow.get(source.targetRow);
    const sourceChecksum = checksumPresetImportRow(source.values);
    const targetChecksum = target ? checksumPresetImportRow(target.values) : null;
    const transientKeyRemovalRequired = target !== undefined && hasTransientMerchantReference(target.values);
    return source.readiness === 'invalid' || sourceChecksum !== targetChecksum || transientKeyRemovalRequired
      ? [{
          targetRow: source.targetRow,
          sourceChecksum,
          targetChecksum,
          transientKeyRemovalRequired,
          reason: source.readiness === 'invalid'
            ? 'Source row failed preset readiness validation.'
            : transientKeyRemovalRequired
              ? 'Target row contains a transient merchant reference.'
              : 'Target persistent projection differs from the source.',
        }]
      : [];
  });
  const unexpectedTargetRows = targetRows
    .filter((target) => !sourceTargets.has(target.targetRow))
    .map((target) => ({
      targetRow: target.targetRow,
      targetChecksum: checksumPresetImportRow(target.values),
      reason: 'Target contains a row without a source manifest entry; the importer left it unchanged.',
    }));

  return {
    complete: mismatches.length === 0 && unexpectedTargetRows.length === 0,
    mismatches,
    unexpectedTargetRows,
  };
};

