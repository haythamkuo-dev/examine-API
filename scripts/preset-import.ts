import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  DEPOSIT_CHANNEL_MANIFEST,
  getCliEnv,
  PAYOUT_CHANNEL_MANIFEST,
  SUBSCRIPTION_CHANNEL_MANIFEST,
} from '../src/core/env';
import {
  createPostgresDatabase,
  DatabaseConfigurationError,
  DatabaseConnectionError,
  requireDatabaseUrl,
} from '../src/core/database';
import { listMigrations } from '../src/core/databaseMigrations';
import {
  comparePresetImportParity,
  checksumPresetImportRow,
  createPresetImportSourceRows,
  getPresetImportTargetRows,
  type PresetImportCutoverState,
  type PresetImportManifestRow,
} from '../src/core/presetImport';
import { auditPresetData, type PresetAuditReport } from '../src/core/presetAudit';
import { reconcilePostgresPresetImport } from '../src/core/postgresPresetStorage';
import {
  loadDepositPresets,
  toDepositPersistentProjection,
} from '../src/deposit/presets';
import {
  loadPayoutPresets,
  toPayoutPersistentProjection,
} from '../src/payout/presets';
import {
  loadSubscriptionPresets,
  toSubscriptionPersistentProjection,
} from '../src/subscription/presets';

type PresetImportArguments = {
  sourceIdentity: string;
  sourceDirectory: string;
  targetIdentity: string;
  cutoverState: PresetImportCutoverState;
  artifactDirectory: string;
};

type SourceFileEvidence = {
  sourceFile: string;
  targetRow: string;
  readiness: PresetAuditReport['entries'][number]['status'];
  rawChecksum: string | null;
};

type PresetImportRunManifest = {
  schemaVersion: 1;
  runId: string;
  transactionStatus:
    | 'not-started'
    | 'in-progress'
    | 'pending-commit'
    | 'committed'
    | 'rolled-back'
    | 'failed';
  startedAt: string;
  finishedAt?: string;
  source: {
    identity: string;
    snapshotId: string;
    snapshotDirectory: string;
    contentChecksum: string;
    files: SourceFileEvidence[];
    audit: PresetAuditReport['summary'];
    auditComplete: boolean;
    projectionEnvironment: {
      depositSouthAfricaCardsProductNoChecksum: string;
      callbackUrlDepositChecksum: string;
      callbackUrlSubscriptionChecksum: string;
    };
    projectionChecksum?: string;
    codeRevision: string;
    projectionCodeChecksum: string;
    projectionCodeFiles: Array<{ path: string; checksum: string }>;
  };
  target: {
    identity: string;
    cutoverState: PresetImportCutoverState;
  };
  rowCount: number;
  targetRowCountBefore?: number;
  targetRowCountAfter?: number;
  results?: Record<'inserted' | 'no-op' | 'updated' | 'conflict', number>;
  parity?: ReturnType<typeof comparePresetImportParity>;
  rows?: PresetImportManifestRow[];
};

class PresetImportCommandError extends Error {}

const usage =
  'Usage: bun run scripts/preset-import.ts --source-id <identity> --source-dir <frozen-data-root> --target-id <database-identity> --cutover-state <pre-cutover|runtime> --artifact-dir <directory> --apply\n' +
  '       bun run scripts/preset-import.ts --show-target';

const parseArguments = (args: string[]): PresetImportArguments | 'show-target' => {
  const normalizedArgs = args[0] === '--' ? args.slice(1) : args;
  if (normalizedArgs.length === 1 && normalizedArgs[0] === '--show-target') {
    return 'show-target';
  }

  const values = new Map<string, string>();
  let apply = false;
  for (let index = 0; index < normalizedArgs.length; index += 1) {
    const argument = normalizedArgs[index];
    if (argument === '--apply') {
      apply = true;
      continue;
    }

    if (
      argument !== '--source-id' &&
      argument !== '--source-dir' &&
      argument !== '--target-id' &&
      argument !== '--cutover-state' &&
      argument !== '--artifact-dir'
    ) {
      throw new PresetImportCommandError(usage);
    }

    const value = normalizedArgs[index + 1];
    if (!value || value.startsWith('--') || values.has(argument)) {
      throw new PresetImportCommandError(usage);
    }
    values.set(argument, value);
    index += 1;
  }

  const requiredValues = [
    '--source-id',
    '--source-dir',
    '--target-id',
    '--cutover-state',
    '--artifact-dir',
  ];
  if (!apply || requiredValues.some((key) => !values.get(key)?.trim())) {
    throw new PresetImportCommandError(usage);
  }

  const cutoverState = values.get('--cutover-state');
  if (cutoverState !== 'pre-cutover' && cutoverState !== 'runtime') {
    throw new PresetImportCommandError(usage);
  }

  return {
    sourceIdentity: values.get('--source-id')!,
    sourceDirectory: values.get('--source-dir')!,
    targetIdentity: values.get('--target-id')!,
    cutoverState,
    artifactDirectory: values.get('--artifact-dir')!,
  };
};

const checksum = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex');

const stringifyArtifact = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

const writeNewJson = async (filePath: string, value: unknown): Promise<void> => {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, stringifyArtifact(value), { encoding: 'utf8', flag: 'wx' });
};

const replaceJson = async (filePath: string, value: unknown): Promise<void> => {
  await mkdir(dirname(filePath), { recursive: true });
  const temporaryPath = filePath + '.' + randomUUID() + '.tmp';
  await writeFile(temporaryPath, stringifyArtifact(value), { encoding: 'utf8', flag: 'wx' });
  await rename(temporaryPath, filePath);
};

const databaseIdentityForUrl = (databaseUrl: string): string => {
  const url = new URL(databaseUrl);
  return ['postgres', url.hostname.toLowerCase(), url.port || '5432', url.pathname].join('|');
};

const readGitRevision = async (): Promise<string> => {
  const process = Bun.spawn(['git', 'rev-parse', 'HEAD'], {
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const [revision, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    process.exited,
  ]);
  if (exitCode !== 0 || !revision.trim()) {
    throw new PresetImportCommandError('Could not record the code revision for the import manifest.');
  }

  return revision.trim();
};

const readProjectionCodeEvidence = async (
  projectDirectory: string,
): Promise<{ checksum: string; files: Array<{ path: string; checksum: string }> }> => {
  const paths = [
    'src/core/env.ts',
    'src/core/presetStorage.ts',
    'src/core/presetImport.ts',
    'src/core/postgresPresetStorage.ts',
    'src/deposit/presets.ts',
    'src/payout/presets.ts',
    'src/subscription/presets.ts',
  ];
  const files = await Promise.all(paths.map(async (path) => ({
    path,
    checksum: checksum(await readFile(resolve(projectDirectory, path))),
  })));

  return {
    checksum: checksum(JSON.stringify(files)),
    files,
  };
};

const readSourceFileEvidence = async (
  snapshotDirectory: string,
  audit: PresetAuditReport,
): Promise<SourceFileEvidence[]> => Promise.all(audit.entries.map(async (entry) => {
  try {
    const contents = await readFile(join(snapshotDirectory, entry.sourceFile));
    return {
      sourceFile: entry.sourceFile,
      targetRow: entry.targetRow,
      readiness: entry.status,
      rawChecksum: checksum(contents),
    };
  } catch {
    return {
      sourceFile: entry.sourceFile,
      targetRow: entry.targetRow,
      readiness: entry.status,
      rawChecksum: null,
    };
  }
}));

const isPathNotFoundError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';

const resolvePathForComparison = async (path: string): Promise<string> => {
  const absolutePath = resolve(path);
  try {
    return await realpath(absolutePath);
  } catch (error) {
    if (!isPathNotFoundError(error)) {
      throw error;
    }

    let existingPathStats: Awaited<ReturnType<typeof lstat>> | undefined;
    try {
      existingPathStats = await lstat(absolutePath);
    } catch (lstatError) {
      if (!isPathNotFoundError(lstatError)) {
        throw lstatError;
      }
    }

    if (existingPathStats) {
      if (existingPathStats.isSymbolicLink()) {
        throw new PresetImportCommandError(
          'The artifact directory contains a symbolic link that cannot be resolved.',
        );
      }
      throw error;
    }

    const parentPath = dirname(absolutePath);
    if (parentPath === absolutePath) {
      throw error;
    }

    return join(
      await resolvePathForComparison(parentPath),
      basename(absolutePath),
    );
  }
};

const assertSnapshotPathsAreSeparate = async (
  sourceDirectory: string,
  artifactDirectory: string,
): Promise<void> => {
  const [resolvedSourceDirectory, resolvedArtifactDirectory] = await Promise.all([
    realpath(sourceDirectory),
    resolvePathForComparison(artifactDirectory),
  ]);
  const relativeArtifactPath = relative(resolvedSourceDirectory, resolvedArtifactDirectory);
  const artifactIsInsideSource = relativeArtifactPath === '' || (
    relativeArtifactPath !== '..' &&
    !relativeArtifactPath.startsWith('..' + sep) &&
    !isAbsolute(relativeArtifactPath)
  );
  if (artifactIsInsideSource) {
    throw new PresetImportCommandError(
      'The artifact directory must be outside the source directory so the frozen source cannot include its own outputs.',
    );
  }
};

const assertMigrationsAreApplied = async (
  database: Awaited<ReturnType<typeof createPostgresDatabase>>,
): Promise<void> => {
  const migrations = await listMigrations();
  const appliedRows = await database.sql.unsafe<{ version: string }[]>(
    'select version from preset_store.schema_migrations order by version',
  );
  const expected = migrations.map((migration) => migration.version);
  const actual = appliedRows.map((row) => row.version);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new PresetImportCommandError(
      'The target database migration history does not match the repository. Apply and verify migrations before importing presets.',
    );
  }
};

const createRunId = (): string =>
  new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID();

const createResultCounts = (
  rows: readonly PresetImportManifestRow[],
): Record<'inserted' | 'no-op' | 'updated' | 'conflict', number> => {
  const counts = { inserted: 0, 'no-op': 0, updated: 0, conflict: 0 };
  for (const row of rows) {
    counts[row.result] += 1;
  }
  return counts;
};

const safeFailureMessage = (error: unknown): string => {
  if (
    error instanceof PresetImportCommandError ||
    error instanceof DatabaseConfigurationError ||
    error instanceof DatabaseConnectionError
  ) {
    return error.message;
  }

  return 'Preset import failed. See the run artifacts and database logs; connection credentials were omitted.';
};

const runImport = async (options: PresetImportArguments): Promise<void> => {
  const projectDirectory = process.cwd();
  const sourceDirectory = resolve(projectDirectory, options.sourceDirectory);
  const artifactDirectory = resolve(projectDirectory, options.artifactDirectory);
  const sourceStats = await stat(sourceDirectory);
  if (!sourceStats.isDirectory()) {
    throw new PresetImportCommandError('The source directory must contain the frozen feature data directories.');
  }
  await assertSnapshotPathsAreSeparate(sourceDirectory, artifactDirectory);

  const runId = createRunId();
  const runDirectory = join(artifactDirectory, runId);
  const sourceSnapshotDirectory = join(runDirectory, 'source-data');
  const manifestPath = join(runDirectory, 'manifest.json');
  let manifest: PresetImportRunManifest | null = null;
  let database: Awaited<ReturnType<typeof createPostgresDatabase>> | null = null;
  let transactionStarted = false;

  try {
    await mkdir(artifactDirectory, { recursive: true });
    await mkdir(runDirectory, { recursive: false });
    await cp(sourceDirectory, sourceSnapshotDirectory, {
      recursive: true,
      force: false,
      errorOnExist: true,
    });

    const audit = await auditPresetData({ dataDirPath: sourceSnapshotDirectory });
    const sourceFiles = await readSourceFileEvidence(sourceSnapshotDirectory, audit);
    const env = getCliEnv();
    const projectionEnvironment = {
      depositSouthAfricaCardsProductNoChecksum: checksum(env.depositSouthAfricaCardsProductNo || ''),
      callbackUrlDepositChecksum: checksum(env.callbackUrlDeposit || ''),
      callbackUrlSubscriptionChecksum: checksum(env.callbackUrlSubscription || ''),
    };
    const sourceContentChecksum = checksum(
      JSON.stringify(sourceFiles.map(({ sourceFile, rawChecksum }) => [sourceFile, rawChecksum])),
    );
    const projectionCode = await readProjectionCodeEvidence(projectDirectory);
    manifest = {
      schemaVersion: 1,
      runId,
      transactionStatus: 'not-started',
      startedAt: new Date().toISOString(),
      source: {
        identity: options.sourceIdentity,
        snapshotId: options.sourceIdentity + '@' + sourceContentChecksum,
        snapshotDirectory: sourceSnapshotDirectory,
        contentChecksum: sourceContentChecksum,
        files: sourceFiles,
        audit: audit.summary,
        auditComplete: audit.complete,
        projectionEnvironment,
        codeRevision: await readGitRevision(),
        projectionCodeChecksum: projectionCode.checksum,
        projectionCodeFiles: projectionCode.files,
      },
      target: {
        identity: options.targetIdentity,
        cutoverState: options.cutoverState,
      },
      rowCount: audit.entries.length,
    };
    await writeNewJson(join(runDirectory, 'source-snapshot.json'), manifest.source);
    await writeNewJson(join(runDirectory, 'audit.json'), audit);

    if (audit.summary.invalid > 0) {
      await writeNewJson(join(runDirectory, 'preflight.json'), {
        status: 'blocked',
        reason: 'Source audit found invalid preset JSON.',
        readiness: audit.summary,
      });
      throw new PresetImportCommandError('Source audit found invalid preset JSON; no database rows were changed.');
    }

    const makeId = (prefix: string): string => prefix + '-' + randomUUID();
    const [depositStore, payoutStore, subscriptionStore] = await Promise.all([
      loadDepositPresets({
        dirPath: join(sourceSnapshotDirectory, 'deposit'),
        env,
        makeId,
      }),
      loadPayoutPresets({
        dirPath: join(sourceSnapshotDirectory, 'payout'),
        makeId,
      }),
      loadSubscriptionPresets({
        dirPath: join(sourceSnapshotDirectory, 'subscription'),
        env,
        makeId,
      }),
    ]);
    const sourceRows = [
      ...createPresetImportSourceRows({
        feature: 'deposit',
        projection: toDepositPersistentProjection(depositStore),
        channels: DEPOSIT_CHANNEL_MANIFEST,
        auditEntries: audit.entries,
      }),
      ...createPresetImportSourceRows({
        feature: 'payout',
        projection: toPayoutPersistentProjection(payoutStore),
        channels: PAYOUT_CHANNEL_MANIFEST,
        auditEntries: audit.entries,
      }),
      ...createPresetImportSourceRows({
        feature: 'subscription',
        projection: toSubscriptionPersistentProjection(subscriptionStore),
        channels: SUBSCRIPTION_CHANNEL_MANIFEST,
        auditEntries: audit.entries,
      }),
    ];
    manifest.rowCount = sourceRows.length;
    manifest.source.projectionChecksum = checksum(
      JSON.stringify(sourceRows.map((row) => [
        row.targetRow,
        checksumPresetImportRow(row.values),
      ])),
    );

    const databaseUrl = requireDatabaseUrl();
    const resolvedTargetIdentity = databaseIdentityForUrl(databaseUrl);
    if (resolvedTargetIdentity !== options.targetIdentity) {
      throw new PresetImportCommandError(
        'The configured DATABASE_URL does not match --target-id. Use --show-target to inspect the configured database identity.',
      );
    }

    database = await createPostgresDatabase({ url: databaseUrl });
    await assertMigrationsAreApplied(database);

    const result = await reconcilePostgresPresetImport({
      client: database.sql,
      sourceRows,
      cutoverState: options.cutoverState,
      beforeWrite: async (before, plan) => {
        transactionStarted = true;
        await writeNewJson(join(runDirectory, 'target-before.json'), before);
        manifest = {
          ...manifest!,
          transactionStatus: 'in-progress',
          targetRowCountBefore: getPresetImportTargetRows(before).length,
          rows: plan,
        };
        await writeNewJson(manifestPath, manifest);
      },
      beforeCommit: async (transactionResult) => {
        await writeNewJson(join(runDirectory, 'target-after.json'), transactionResult.after);
        manifest = {
          ...manifest!,
          transactionStatus: 'pending-commit',
          targetRowCountBefore: getPresetImportTargetRows(transactionResult.before).length,
          targetRowCountAfter: getPresetImportTargetRows(transactionResult.after).length,
          results: createResultCounts(transactionResult.rows),
          parity: transactionResult.parity,
          rows: transactionResult.rows,
        };
        await replaceJson(manifestPath, manifest);
      },
    });

    manifest = {
      ...manifest,
      transactionStatus: 'committed',
      finishedAt: new Date().toISOString(),
      targetRowCountBefore: getPresetImportTargetRows(result.before).length,
      targetRowCountAfter: getPresetImportTargetRows(result.after).length,
      results: createResultCounts(result.rows),
      parity: result.parity,
      rows: result.rows,
    };
    await replaceJson(manifestPath, manifest);
    await writeNewJson(join(runDirectory, 'result.json'), {
      transactionStatus: manifest.transactionStatus,
      targetIdentity: manifest.target.identity,
      cutoverState: manifest.target.cutoverState,
      parity: manifest.parity,
      readiness: manifest.source.audit,
      results: manifest.results,
    });

    console.log('Preset import transaction committed.');
    console.log('Target: ' + options.targetIdentity + ' (' + options.cutoverState + ')');
    console.log('Parity: ' + (result.parity.complete ? 'passed' : 'incomplete'));
    console.log('Readiness: ' + (audit.complete ? 'complete' : 'deferred data remains'));
    console.log('Manifest: ' + manifestPath);
    if (!result.parity.complete) {
      process.exitCode = 2;
    }
  } catch (error) {
    if (manifest) {
      const committed = manifest.transactionStatus === 'committed';
      const rolledBack = !committed && transactionStarted;
      const failureStatus = committed ? 'committed' : rolledBack ? 'rolled-back' : 'failed';
      manifest = {
        ...manifest,
        transactionStatus: failureStatus,
        ...(committed ? { finishedAt: new Date().toISOString() } : {}),
      };
      await replaceJson(manifestPath, manifest).catch(() => undefined);
      await writeNewJson(join(runDirectory, 'failure.json'), {
        transactionStatus: failureStatus,
        message: safeFailureMessage(error),
      }).catch(() => undefined);
    }
    throw error;
  } finally {
    await database?.close();
  }
};

const main = async (): Promise<void> => {
  const options = parseArguments(process.argv.slice(2));
  if (options === 'show-target') {
    console.log(databaseIdentityForUrl(requireDatabaseUrl()));
    return;
  }

  await runImport(options);
};

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(safeFailureMessage(error));
    process.exitCode = 1;
  });
}

