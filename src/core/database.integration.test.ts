import type { SQL } from 'bun';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { DEPOSIT_CHANNELS, getCliEnv } from './env';
import {
  createPostgresDatabase,
  requireIntegrationDatabaseUrl,
  type PostgresDatabase,
} from './database';
import {
  listMigrations,
  runMigrations,
  type MigrationRunResult,
} from './databaseMigrations';
import { createDepositService } from '../deposit/service';
import {
  createSeedDepositPresets,
  toDepositDefaultsResponse,
  toDepositPersistentProjection,
  type DepositPresetStore,
} from '../deposit/presets';
import type { DepositFormValues } from '../domains/deposit';
import { resetAndMigrateIntegrationDatabase } from './integrationDatabase';
import {
  createPostgresPresetRepository,
  createPostgresPresetStorage,
  PresetStorageConflictError,
  PresetStorageDataError,
  reconcilePostgresPresetImport,
} from './postgresPresetStorage';
import type { PresetImportSourceRow } from './presetImport';
import {
  PresetStorageNotFoundError,
  type PersistentPresetChannelProjection,
  type PersistentPresetProjection,
  type PresetFeature,
} from './presetStorage';

const describeIntegration = process.env.INTEGRATION_DATABASE_URL ? describe : describe.skip;

type TimestampRow = {
  created_at: Date | string;
  updated_at: Date | string;
};

const timestampToMillis = (value: Date | string): number =>
  value instanceof Date ? value.getTime() : Date.parse(value);

const expectDatabaseOperationToReject = async (operation: Promise<unknown>): Promise<void> => {
  let rejected = false;
  try {
    await operation;
  } catch {
    rejected = true;
  }

  expect(rejected).toBe(true);
};

const insertPresetProjection = async <Channel extends string>(
  client: SQL,
  feature: PresetFeature,
  projection: PersistentPresetProjection<Channel>,
): Promise<void> => {
  await client.unsafe(
    'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb)',
    [feature, projection.commonValues],
  );

  const channelEntries = Object.entries(projection.channels) as Array<
    [Channel, PersistentPresetChannelProjection]
  >;
  for (const [channel, values] of channelEntries) {
    await client.unsafe(
      'insert into preset_store.preset_channels (feature, channel, channel_common_values, channel_values) values ($1, $2, $3::jsonb, $4::jsonb)',
      [feature, channel, values.channelCommonValues, values.channelValues],
    );
  }
};

describeIntegration('PostgreSQL migration lifecycle', () => {
  let database: PostgresDatabase | null = null;
  let initialMigration: MigrationRunResult | null = null;

  beforeAll(async () => {
    database = await createPostgresDatabase({
      url: requireIntegrationDatabaseUrl(),
    });
    initialMigration = await resetAndMigrateIntegrationDatabase(database);
  });

  beforeEach(async () => {
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    await database.sql.unsafe(
      'truncate table preset_store.preset_channels, preset_store.preset_sets',
    );
  });

  afterAll(async () => {
    await database?.close();
    database = null;
  });

  test('records fresh migration history and makes repeated application a no-op', async () => {
    expect(database).not.toBeNull();
    expect(initialMigration).not.toBeNull();
    if (!database || !initialMigration) {
      throw new Error('Integration database was not initialized.');
    }

    const migrations = await listMigrations();
    const repeated = await runMigrations(database.sql);
    const historyRows = await database.sql.unsafe<{ version: string }[]>(
      'select version from preset_store.schema_migrations order by version',
    );

    expect(initialMigration.applied).toEqual(migrations.map((migration) => migration.version));
    expect(repeated.applied).toEqual([]);
    expect(repeated.skipped).toEqual(migrations.map((migration) => migration.version));
    expect(historyRows.map((row) => row.version)).toEqual(initialMigration.history);
  });

  test('enforces feature, foreign-key, and top-level JSON object constraints', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const representativeChannel = DEPOSIT_CHANNELS[0];
    await database.sql.unsafe(
      'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb)',
      ['deposit', {}],
    );
    await database.sql.unsafe(
      'insert into preset_store.preset_channels (feature, channel, channel_common_values, channel_values) values ($1, $2, $3::jsonb, $4::jsonb)',
      ['deposit', representativeChannel, {}, {}],
    );

    await expectDatabaseOperationToReject(
      database.sql.unsafe(
        'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb)',
        ['unknown-feature', {}],
      ),
    );
    await expectDatabaseOperationToReject(
      database.sql.unsafe(
        'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb)',
        ['payout', []],
      ),
    );
    await expectDatabaseOperationToReject(
      database.sql.unsafe(
        'insert into preset_store.preset_channels (feature, channel, channel_common_values, channel_values) values ($1, $2, $3::jsonb, $4::jsonb)',
        ['subscription', 'orphan', {}, {}],
      ),
    );
  });

  test('keeps created_at immutable and refreshes updated_at on database updates', async () => {
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const insertedRows = await database.sql.unsafe<TimestampRow[]>(
      'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb) returning created_at, updated_at',
      ['deposit', {}],
    );
    const inserted = insertedRows[0];
    if (!inserted) {
      throw new Error('Timestamp insert did not return a row.');
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    const updatedRows = await database.sql.unsafe<TimestampRow[]>(
      'update preset_store.preset_sets set common_values = $1::jsonb, created_at = $2::timestamptz where feature = $3 returning created_at, updated_at',
      [{ returnUrl: 'https://example.invalid' }, '2000-01-01T00:00:00.000Z', 'deposit'],
    );
    const updated = updatedRows[0];
    if (!updated) {
      throw new Error('Timestamp update did not return a row.');
    }

    expect(timestampToMillis(updated.created_at)).toBe(timestampToMillis(inserted.created_at));
    expect(timestampToMillis(updated.updated_at)).toBeGreaterThan(
      timestampToMillis(inserted.updated_at),
    );
  });

  test('rejects a missing feature row or an incomplete channel projection', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const repository = createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary', 'secondary'] as const,
    });
    const missingFeatureError = await repository.load().catch((error: unknown) => error);
    expect(missingFeatureError).toBeInstanceOf(PresetStorageNotFoundError);
    expect(missingFeatureError).toMatchObject({
      kind: 'not_found',
      resource: 'preset_sets:deposit',
    });

    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: {},
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: {},
        },
      },
    });
    const missingChannelError = await repository.load().catch((error: unknown) => error);
    expect(missingChannelError).toBeInstanceOf(PresetStorageNotFoundError);
    expect(missingChannelError).toMatchObject({
      kind: 'not_found',
      resource: 'preset_channels:deposit:secondary',
    });
  });

  test('loads a complete projection and saves it with row timestamps', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/original' },
      channels: {
        primary: {
          channelCommonValues: { productNo: 'DEP-PRIMARY-USD' },
          channelValues: { payment_order: { merchant_ref: 'fixed-provider-template' } },
        },
      },
    });

    const repository = createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    });
    const initial = await repository.load();
    const featureUpdatedAt = initial.timestamps.feature?.updatedAt;
    const channelUpdatedAt = initial.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }

    const saved = await repository.save({
      channel: 'primary',
      projection: {
        commonValues: {
          returnUrl: 'https://merchant.example/return',
        },
        channels: {
          primary: {
            channelCommonValues: {
              productNo: 'DEP-PRIMARY-USD',
            },
            channelValues: {
              payment_order: {
                merchant_ref: 'fixed-provider-template',
              },
            },
          },
        },
      },
      expected: {
        channel: 'primary',
        featureUpdatedAt,
        channelUpdatedAt,
      },
    });

    expect(saved.projection.commonValues).toEqual({
      returnUrl: 'https://merchant.example/return',
    });
    expect(saved.projection.channels.primary.channelCommonValues).toEqual({
      productNo: 'DEP-PRIMARY-USD',
    });
    expect(saved.timestamps.feature).not.toBeNull();
    expect(saved.timestamps.channels.primary).not.toBeNull();
  });

  test('does not save when an expected channel row disappears after load', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    type TestChannel = 'primary' | 'secondary';
    type TestInput = { returnUrl: string };
    type TestProjection = PersistentPresetProjection<TestChannel>;
    const initialProjection: TestProjection = {
      commonValues: { returnUrl: 'https://merchant.example/original' },
      channels: {
        primary: { channelCommonValues: {}, channelValues: { value: 'primary' } },
        secondary: { channelCommonValues: {}, channelValues: { value: 'secondary' } },
      },
    };
    await insertPresetProjection(database.sql, 'deposit', initialProjection);

    const storage = createPostgresPresetStorage<TestChannel, TestInput, TestProjection>({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary', 'secondary'],
      fromPersistentProjection: (projection) => projection,
      applyInput: (current, input) => ({
        ...current,
        commonValues: { ...current.commonValues, returnUrl: input.returnUrl },
      }),
      toPersistentProjection: (projection) => projection,
    });
    const initial = await storage.load();
    const featureUpdatedAt = initial.timestamps.feature?.updatedAt;
    const channelUpdatedAt = initial.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }

    await database.sql.unsafe(
      'delete from preset_store.preset_channels where feature = $1 and channel = $2',
      ['deposit', 'secondary'],
    );
    await expect(
      storage.save({
        channel: 'primary',
        values: { returnUrl: 'https://merchant.example/should-not-save' },
        expected: { channel: 'primary', featureUpdatedAt, channelUpdatedAt },
      }),
    ).rejects.toBeInstanceOf(PresetStorageNotFoundError);

    const rows = await database.sql.unsafe<{ common_values: Record<string, unknown> }[]>(
      'select common_values from preset_store.preset_sets where feature = $1',
      ['deposit'],
    );
    expect(rows[0]?.common_values).toEqual(initialProjection.commonValues);
  });

  test('rejects repository saves without existing row timestamps and creates no rows', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const repository = createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    });
    await expect(
      repository.save({
        channel: 'primary',
        projection: {
          commonValues: { returnUrl: 'https://merchant.example/return' },
          channels: {
            primary: {
              channelCommonValues: { productNo: 'DEP-PRIMARY-USD' },
              channelValues: { value: 'saved' },
            },
          },
        },
        expected: {
          channel: 'primary',
          featureUpdatedAt: null,
          channelUpdatedAt: null,
        },
      }),
    ).rejects.toBeInstanceOf(PresetStorageDataError);

    const rows = await database.sql.unsafe<{ row_count: string }[]>(
      `select (
         (select count(*) from preset_store.preset_sets) +
         (select count(*) from preset_store.preset_channels)
       )::text as row_count`,
    );
    expect(Number(rows[0]?.row_count)).toBe(0);
  });

  test('returns the committed save snapshot without a post-commit reload', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }
    const initializedDatabase = database;
    await insertPresetProjection(initializedDatabase.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/original' },
      channels: {
        primary: {
          channelCommonValues: { productNo: 'DEP-PRIMARY-USD' },
          channelValues: { payment_order: { merchant_ref: 'fixed-provider-template' } },
        },
      },
    });
    const initial = await createPostgresPresetRepository({
      client: initializedDatabase.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    }).load();
    const featureUpdatedAt = initial.timestamps.feature?.updatedAt;
    const channelUpdatedAt = initial.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }

    let beginCalls = 0;
    const unavailableAfterCommitClient = {
      begin: <T>(
        callback: SQL.TransactionContextCallback<T>,
      ): Promise<SQL.ContextCallbackResult<T>> => {
        beginCalls += 1;
        if (beginCalls > 1) {
          return Promise.reject(new Error('Simulated post-commit database outage.'));
        }

        return initializedDatabase.sql.begin(callback);
      },
    } as unknown as SQL;
    const repository = createPostgresPresetRepository({
      client: unavailableAfterCommitClient,
      feature: 'deposit',
      channels: ['primary'] as const,
    });

    const saved = await repository.save({
      channel: 'primary',
      projection: {
        commonValues: {
          returnUrl: 'https://merchant.example/return',
        },
        channels: {
          primary: {
            channelCommonValues: {
              productNo: 'DEP-PRIMARY-USD',
            },
            channelValues: {
              payment_order: {
                merchant_ref: 'fixed-provider-template',
              },
            },
          },
        },
      },
      expected: {
        channel: 'primary',
        featureUpdatedAt,
        channelUpdatedAt,
      },
    });

    expect(beginCalls).toBe(1);
    expect(saved.projection).toEqual({
      commonValues: {
        returnUrl: 'https://merchant.example/return',
      },
      channels: {
        primary: {
          channelCommonValues: {
            productNo: 'DEP-PRIMARY-USD',
          },
          channelValues: {
            payment_order: {
              merchant_ref: 'fixed-provider-template',
            },
          },
        },
      },
    });

    const persisted = await createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    }).load();
    expect(persisted.projection).toEqual(saved.projection);
  });

  test('loads a consistent snapshot when a concurrent writer commits between row reads', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }
    const initializedDatabase = database;

    await database.sql.unsafe(
      'insert into preset_store.preset_sets (feature, common_values) values ($1, $2::jsonb)',
      ['deposit', { returnUrl: 'https://merchant.example/before' }],
    );
    await database.sql.unsafe(
      'insert into preset_store.preset_channels (feature, channel, channel_common_values, channel_values) values ($1, $2, $3::jsonb, $4::jsonb)',
      ['deposit', 'primary', {}, { productNo: 'BEFORE' }],
    );

    let writerCommitted = false;
    const controlledClient = {
      begin: <T>(
        callback: SQL.TransactionContextCallback<T>,
      ): Promise<SQL.ContextCallbackResult<T>> =>
        initializedDatabase.sql.begin(async (transaction) => {
          const controlledTransaction = new Proxy(transaction, {
            get(target, property, receiver) {
              if (property !== 'unsafe') {
                return Reflect.get(target, property, receiver);
              }

              return async (query: string, values?: unknown[]) => {
                const rows = await target.unsafe(query, values);
                if (!writerCommitted && query.includes('from preset_store.preset_sets')) {
                  writerCommitted = true;
                  await initializedDatabase.sql.begin(async (writer) => {
                    await writer.unsafe(
                      'update preset_store.preset_sets set common_values = $1::jsonb where feature = $2',
                      [{ returnUrl: 'https://merchant.example/after' }, 'deposit'],
                    );
                    await writer.unsafe(
                      'update preset_store.preset_channels set channel_values = $1::jsonb where feature = $2 and channel = $3',
                      [{ productNo: 'AFTER' }, 'deposit', 'primary'],
                    );
                  });
                }
                return rows;
              };
            },
          });

          return callback(controlledTransaction);
        }),
    } as unknown as SQL;

    const repository = createPostgresPresetRepository({
      client: controlledClient,
      feature: 'deposit',
      channels: ['primary'] as const,
    });
    const snapshot = await repository.load();

    expect(writerCommitted).toBe(true);
    expect(snapshot.projection).toEqual({
      commonValues: {
        returnUrl: 'https://merchant.example/before',
      },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: {
            productNo: 'BEFORE',
          },
        },
      },
    });

    const latest = await createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    }).load();
    expect(latest.projection).toEqual({
      commonValues: {
        returnUrl: 'https://merchant.example/after',
      },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: {
            productNo: 'AFTER',
          },
        },
      },
    });
  });

  test('rejects a stale save and keeps the latest projection intact', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const repository = createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    });
    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/first' },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: { productNo: 'FIRST' },
        },
      },
    });
    const staleSnapshot = await repository.load();
    const staleFeatureUpdatedAt = staleSnapshot.timestamps.feature?.updatedAt;
    const staleChannelUpdatedAt = staleSnapshot.timestamps.channels.primary?.updatedAt;
    if (!staleFeatureUpdatedAt || !staleChannelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }

    const latest = await repository.save({
      channel: 'primary',
      projection: {
        commonValues: { returnUrl: 'https://merchant.example/latest' },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: { productNo: 'LATEST' },
          },
        },
      },
      expected: {
        channel: 'primary',
        featureUpdatedAt: staleFeatureUpdatedAt,
        channelUpdatedAt: staleChannelUpdatedAt,
      },
    });

    await expect(
      repository.save({
        channel: 'primary',
        projection: {
          commonValues: { returnUrl: 'https://merchant.example/stale' },
          channels: {
            primary: {
              channelCommonValues: {},
              channelValues: { productNo: 'STALE' },
            },
          },
        },
        expected: {
          channel: 'primary',
          featureUpdatedAt: staleFeatureUpdatedAt,
          channelUpdatedAt: staleChannelUpdatedAt,
        },
      }),
    ).rejects.toBeInstanceOf(PresetStorageConflictError);

    const afterConflict = await repository.load();
    expect(afterConflict.projection).toEqual(latest.projection);
    expect(afterConflict.timestamps.feature?.createdAt).toBe(
      latest.timestamps.feature?.createdAt,
    );
  });

  test('rolls back the feature row when the channel write conflicts', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const repository = createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'] as const,
    });
    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/original' },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: { productNo: 'ORIGINAL' },
        },
      },
    });
    const current = await repository.load();
    const featureUpdatedAt = current.timestamps.feature?.updatedAt;
    const channelUpdatedAt = current.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    await database.sql.unsafe(
      'update preset_store.preset_channels set channel_values = $1::jsonb where feature = $2 and channel = $3',
      [{ productNo: 'CONCURRENT' }, 'deposit', 'primary'],
    );

    await expect(
      repository.save({
        channel: 'primary',
        projection: {
          commonValues: { returnUrl: 'https://merchant.example/should-rollback' },
          channels: {
            primary: {
              channelCommonValues: {},
              channelValues: { productNo: 'SHOULD-ROLLBACK' },
            },
          },
        },
        expected: {
          channel: 'primary',
          featureUpdatedAt,
          channelUpdatedAt,
        },
      }),
    ).rejects.toBeInstanceOf(PresetStorageConflictError);

    const afterRollback = await repository.load();
    expect(afterRollback.projection.commonValues).toEqual(current.projection.commonValues);
    expect(afterRollback.projection.channels.primary.channelValues).toEqual({
      productNo: 'CONCURRENT',
    });
    expect(afterRollback.timestamps.feature?.updatedAt).toBe(
      current.timestamps.feature?.updatedAt,
    );
  });

  test('keeps merchant references out of the PostgreSQL projection', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    type TestChannel = 'primary';
    type TestValues = {
      merchantRef?: string;
      returnUrl: string;
      channelValue: string;
    };
    type TestPresets = {
      common: { values: { returnUrl: string; merchantRef?: string } };
      channels: { primary: { value: string } };
    };

    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/initial' },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: {
            payment_order: { merchant_ref: 'fixed-template' },
            value: 'initial',
          },
        },
      },
    });

    const storage = createPostgresPresetStorage<TestChannel, TestValues, TestPresets>({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'],
      fromPersistentProjection: (projection) => {
        const returnUrl = projection.commonValues.returnUrl;
        const value = projection.channels.primary.channelValues.value;
        if (typeof returnUrl !== 'string' || typeof value !== 'string') {
          throw new PresetStorageDataError('The persisted primary preset is incomplete.');
        }

        return {
          common: { values: { returnUrl } },
          channels: { primary: { value } },
        };
      },
      applyInput: (current, input) => ({
        common: {
          values: {
            ...current.common.values,
            returnUrl: input.values.returnUrl,
            merchantRef: input.values.merchantRef,
          },
        },
        channels: {
          primary: {
            value: input.values.channelValue,
          },
        },
      }),
      toPersistentProjection: (presets) => ({
        commonValues: {
          returnUrl: presets.common.values.returnUrl,
          merchantRef: presets.common.values.merchantRef,
        },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: {
              merchantRef: 'top-level-transient',
              payment_order: { merchant_ref: 'fixed-template' },
              value: presets.channels.primary.value,
            },
          },
        },
      }),
    });

    const initial = await storage.load();
    const featureUpdatedAt = initial.timestamps.feature?.updatedAt;
    const channelUpdatedAt = initial.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }
    const missingExpectedInput = {
      channel: 'primary' as const,
      values: {
        merchantRef: 'transient',
        returnUrl: 'https://merchant.example/return',
        channelValue: 'saved',
      },
    } as unknown as Parameters<typeof storage.save>[0];
    await expect(
      storage.save(missingExpectedInput),
    ).rejects.toBeInstanceOf(PresetStorageDataError);

    const saved = await storage.save({
      channel: 'primary',
      values: {
        merchantRef: 'transient',
        returnUrl: 'https://merchant.example/return',
        channelValue: 'saved',
      },
      expected: {
        channel: 'primary',
        featureUpdatedAt,
        channelUpdatedAt,
      },
    });

    expect(saved.projection.commonValues).not.toHaveProperty('merchantRef');
    expect(saved.projection.channels.primary.channelValues).not.toHaveProperty(
      'merchantRef',
    );
    expect(saved.projection.channels.primary.channelValues).toHaveProperty(
      'payment_order.merchant_ref',
    );
  });

  test('passes the PostgreSQL snapshot timestamps through the deposit service save contract', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const env = getCliEnv(process.env);
    const makeId = (prefix: string): string => `${prefix}integration-test`;
    const schemaTemplate = createSeedDepositPresets(env, makeId);
    const initialProjection = toDepositPersistentProjection(schemaTemplate);
    await insertPresetProjection(database.sql, 'deposit', initialProjection);

    const storage = createPostgresPresetStorage<
      (typeof DEPOSIT_CHANNELS)[number],
      DepositFormValues,
      DepositPresetStore
    >({
      client: database.sql,
      feature: 'deposit',
      channels: DEPOSIT_CHANNELS,
      fromPersistentProjection: (projection) => ({
        common: {
          ...schemaTemplate.common,
          values: projection.commonValues as DepositPresetStore['common']['values'],
        },
        channels: Object.fromEntries(
          DEPOSIT_CHANNELS.map((channel) => [
            channel,
            {
              ...schemaTemplate.channels[channel],
              commonValues: projection.channels[channel].channelCommonValues,
              values: projection.channels[channel].channelValues,
            },
          ]),
        ) as DepositPresetStore['channels'],
      }),
      applyInput: (current, input) => {
        const currentChannel = current.channels[input.channel];

        return {
          ...current,
          common: {
            ...current.common,
            values: {
              ...current.common.values,
              returnUrl: input.values.commonValues.returnUrl,
            },
          },
          channels: {
            ...current.channels,
            [input.channel]: {
              ...currentChannel,
              commonValues: {
                ...currentChannel.commonValues,
                productNo: input.values.commonValues.productNo,
                amount: input.values.commonValues.amount,
                currencyCode: input.values.commonValues.currencyCode,
              },
              values: input.values.channelValues,
            },
          },
        };
      },
      toPersistentProjection: toDepositPersistentProjection,
    });

    const service = createDepositService({
      getEnvForTarget: () => env,
      storage,
      makeId,
      logger: {
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
    });
    const initialForm = toDepositDefaultsResponse(
      'southafrica_cards',
      env,
      schemaTemplate,
    ).form;
    const firstValues: DepositFormValues = {
      ...initialForm,
      commonValues: {
        ...initialForm.commonValues,
        returnUrl: 'https://merchant.example/first',
      },
    };
    const secondValues: DepositFormValues = {
      ...firstValues,
      commonValues: {
        ...firstValues.commonValues,
        returnUrl: 'https://merchant.example/second',
      },
    };

    await expect(
      service.saveDefaultsForTarget('southafrica_cards', firstValues, 'local'),
    ).resolves.toMatchObject({
      ok: true,
      form: { commonValues: { returnUrl: 'https://merchant.example/first' } },
    });
    await expect(
      service.saveDefaultsForTarget('southafrica_cards', secondValues, 'local'),
    ).resolves.toMatchObject({
      ok: true,
      form: { commonValues: { returnUrl: 'https://merchant.example/second' } },
    });

    const persisted = await createPostgresPresetRepository({
      client: database.sql,
      feature: 'deposit',
      channels: DEPOSIT_CHANNELS,
    }).load();
    expect(persisted.projection.commonValues).toEqual({
      returnUrl: 'https://merchant.example/second',
    });
  });

  test('rejects incomplete persistent values instead of filling them from seed defaults', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    type TestChannel = 'primary';
    type TestValues = {
      returnUrl: string;
      channelValue: string;
    };
    type TestPresets = {
      common: { values: { returnUrl: string } };
      channels: { primary: { value: string } };
    };

    await insertPresetProjection(database.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/persisted' },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: {},
        },
      },
    });

    const storage = createPostgresPresetStorage<TestChannel, TestValues, TestPresets>({
      client: database.sql,
      feature: 'deposit',
      channels: ['primary'],
      fromPersistentProjection: (projection) => {
        const returnUrl = projection.commonValues.returnUrl;
        const channelValue = projection.channels.primary.channelValues.value;
        if (typeof returnUrl !== 'string' || typeof channelValue !== 'string') {
          throw new PresetStorageDataError('The persisted primary preset is incomplete.');
        }

        return {
          common: { values: { returnUrl } },
          channels: { primary: { value: channelValue } },
        };
      },
      applyInput: (current, input) => ({
        common: {
          values: {
            ...current.common.values,
            returnUrl: input.values.returnUrl,
          },
        },
        channels: {
          primary: {
            value: input.values.channelValue,
          },
        },
      }),
      toPersistentProjection: (presets) => ({
        commonValues: {
          returnUrl: presets.common.values.returnUrl,
        },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: { value: presets.channels.primary.value },
          },
        },
      }),
    });

    await expect(storage.load()).rejects.toBeInstanceOf(PresetStorageDataError);
  });

  test('hydrates the storage result before repository commit', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }
    const initializedDatabase = database;
    await insertPresetProjection(initializedDatabase.sql, 'deposit', {
      commonValues: { returnUrl: 'https://merchant.example/original' },
      channels: {
        primary: {
          channelCommonValues: {},
          channelValues: { value: 'original' },
        },
      },
    });

    type TestChannel = 'primary';
    type TestValues = {
      returnUrl: string;
      channelValue: string;
    };
    type TestPresets = {
      common: { values: { returnUrl: string } };
      channels: { primary: { value: string } };
    };

    let transactionCalls = 0;
    let writeCommitted = false;
    const controlledClient = {
      begin: <T>(
        callback: SQL.TransactionContextCallback<T>,
      ): Promise<SQL.ContextCallbackResult<T>> => {
        transactionCalls += 1;
        return initializedDatabase.sql.begin(callback).then((result) => {
          if (transactionCalls === 2) {
            writeCommitted = true;
          }
          return result;
        });
      },
    } as unknown as SQL;
    const storage = createPostgresPresetStorage<TestChannel, TestValues, TestPresets>({
      client: controlledClient,
      feature: 'deposit',
      channels: ['primary'],
      fromPersistentProjection: (projection) => {
        if (writeCommitted) {
          throw new Error('Simulated post-commit hydration failure.');
        }

        const returnUrl = projection.commonValues.returnUrl;
        const channelValue = projection.channels.primary.channelValues.value;
        if (typeof returnUrl !== 'string' || typeof channelValue !== 'string') {
          throw new PresetStorageDataError('The persisted primary preset is incomplete.');
        }

        return {
          common: { values: { returnUrl } },
          channels: { primary: { value: channelValue } },
        };
      },
      applyInput: (current, input) => ({
        common: {
          values: {
            ...current.common.values,
            returnUrl: input.values.returnUrl,
          },
        },
        channels: {
          primary: {
            value: input.values.channelValue,
          },
        },
      }),
      toPersistentProjection: (presets) => ({
        commonValues: {
          returnUrl: presets.common.values.returnUrl,
        },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: { value: presets.channels.primary.value },
          },
        },
      }),
    });

    const initial = await storage.load();
    const featureUpdatedAt = initial.timestamps.feature?.updatedAt;
    const channelUpdatedAt = initial.timestamps.channels.primary?.updatedAt;
    if (!featureUpdatedAt || !channelUpdatedAt) {
      throw new Error('Imported preset rows must include concurrency timestamps.');
    }
    transactionCalls = 0;
    writeCommitted = false;

    const saved = await storage.save({
      channel: 'primary',
      values: {
        returnUrl: 'https://merchant.example/return',
        channelValue: 'saved',
      },
      expected: {
        channel: 'primary',
        featureUpdatedAt,
        channelUpdatedAt,
      },
    });

    expect(writeCommitted).toBe(true);
    expect(saved.presets).toEqual({
      common: {
        values: { returnUrl: 'https://merchant.example/return' },
      },
      channels: {
        primary: { value: 'saved' },
      },
    });
  });

  test('closes the pool after repository use and rejects later repository queries', async () => {
    expect.hasAssertions();
    let lifecycleDatabase: PostgresDatabase | null = null;

    try {
      lifecycleDatabase = await createPostgresDatabase({
        url: requireIntegrationDatabaseUrl(),
        max: 1,
      });
      const repository = createPostgresPresetRepository({
        client: lifecycleDatabase.sql,
        feature: 'deposit',
        channels: ['primary'] as const,
      });

      await insertPresetProjection(lifecycleDatabase.sql, 'deposit', {
        commonValues: { returnUrl: 'https://merchant.example/lifecycle' },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: { value: 'lifecycle' },
          },
        },
      });

      const initial = await repository.load();
      expect(initial.projection).toEqual({
        commonValues: { returnUrl: 'https://merchant.example/lifecycle' },
        channels: {
          primary: {
            channelCommonValues: {},
            channelValues: { value: 'lifecycle' },
          },
        },
      });

      await lifecycleDatabase.close();
      await lifecycleDatabase.close();
      await expectDatabaseOperationToReject(repository.load());
    } finally {
      await lifecycleDatabase?.close();
    }
  });

  test('imports loader projections idempotently and respects the target cutover state', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const channel = DEPOSIT_CHANNELS[0]!;
    const sourceRows: PresetImportSourceRow[] = [
      {
        feature: 'deposit',
        targetRow: 'preset_sets:deposit',
        sourceFile: 'deposit/common.json',
        readiness: 'ready',
        values: {
          commonValues: {
            returnUrl: 'https://merchant.example/return',
            merchantRef: 'legacy-runtime-value',
          },
        },
      },
      {
        feature: 'deposit',
        channel,
        targetRow: 'preset_channels:deposit:' + channel,
        sourceFile: 'deposit/channels/' + channel + '.json',
        readiness: 'ready',
        values: {
          channelCommonValues: { productNo: 'PRODUCT-1' },
          channelValues: {
            payment_order: { merchant_ref: 'fixed-template-value' },
          },
        },
      },
    ];

    const first = await reconcilePostgresPresetImport({
      client: database.sql,
      sourceRows,
      cutoverState: 'pre-cutover',
    });
    expect(first.rows.map((row) => row.result)).toEqual(['inserted', 'inserted']);
    expect(first.parity.complete).toBe(true);
    expect(first.after.presetSets[0]?.commonValues).toEqual({
      returnUrl: 'https://merchant.example/return',
    });
    expect(first.after.presetChannels[0]?.channelValues).toEqual({
      payment_order: { merchant_ref: 'fixed-template-value' },
    });

    const second = await reconcilePostgresPresetImport({
      client: database.sql,
      sourceRows,
      cutoverState: 'pre-cutover',
    });
    expect(second.rows.map((row) => row.result)).toEqual(['no-op', 'no-op']);
    expect(second.before.presetSets[0]?.updatedAt).toBe(second.after.presetSets[0]?.updatedAt);
    expect(second.before.presetChannels[0]?.updatedAt).toBe(
      second.after.presetChannels[0]?.updatedAt,
    );

    const changedSourceRows = sourceRows.map((row) => row.targetRow === 'preset_sets:deposit'
      ? {
          ...row,
          values: { commonValues: { returnUrl: 'https://merchant.example/updated' } },
        }
      : row);
    const runtimeResult = await reconcilePostgresPresetImport({
      client: database.sql,
      sourceRows: changedSourceRows,
      cutoverState: 'runtime',
    });
    expect(runtimeResult.rows.map((row) => row.result)).toEqual(['conflict', 'no-op']);
    expect(runtimeResult.after.presetSets[0]?.commonValues).toEqual({
      returnUrl: 'https://merchant.example/return',
    });

    const reconciled = await reconcilePostgresPresetImport({
      client: database.sql,
      sourceRows: changedSourceRows,
      cutoverState: 'pre-cutover',
    });
    expect(reconciled.rows.map((row) => row.result)).toEqual(['updated', 'no-op']);
    expect(reconciled.parity.complete).toBe(true);
    expect(reconciled.after.presetSets[0]?.commonValues).toEqual({
      returnUrl: 'https://merchant.example/updated',
    });
  });

  test('rolls back every imported row when the pre-commit audit fails', async () => {
    expect.hasAssertions();
    expect(database).not.toBeNull();
    if (!database) {
      throw new Error('Integration database was not initialized.');
    }

    const sourceRows: PresetImportSourceRow[] = [
      {
        feature: 'deposit',
        targetRow: 'preset_sets:deposit',
        sourceFile: 'deposit/common.json',
        readiness: 'ready',
        values: { commonValues: { returnUrl: 'https://merchant.example/return' } },
      },
      {
        feature: 'deposit',
        channel: 'primary',
        targetRow: 'preset_channels:deposit:primary',
        sourceFile: 'deposit/channels/primary.json',
        readiness: 'ready',
        values: {
          channelCommonValues: {},
          channelValues: { value: 'source' },
        },
      },
    ];

    await expectDatabaseOperationToReject(
      reconcilePostgresPresetImport({
        client: database.sql,
        sourceRows,
        cutoverState: 'pre-cutover',
        beforeCommit: async () => {
          throw new Error('Simulated artifact write failure.');
        },
      }),
    );

    const remainingRows = await database.sql.unsafe<{ row_count: string }[]>(
      `select (
         (select count(*) from preset_store.preset_sets) +
         (select count(*) from preset_store.preset_channels)
       )::text as row_count`,
    );
    expect(Number(remainingRows[0]?.row_count)).toBe(0);
  });
});
