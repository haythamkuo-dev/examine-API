import { describe, expect, test } from 'bun:test';
import { auditPresetData } from './presetAudit';
import { DEPOSIT_CHANNEL_MANIFEST, PAYOUT_CHANNEL_MANIFEST, SUBSCRIPTION_CHANNEL_MANIFEST } from './env';

describe('preset audit', () => {
  test('reports valid JCB sources as ready and malformed JCB sources as invalid', async () => {
    expect.hasAssertions();
    const manifests = [
      ...DEPOSIT_CHANNEL_MANIFEST,
      ...PAYOUT_CHANNEL_MANIFEST,
      ...SUBSCRIPTION_CHANNEL_MANIFEST,
    ];
    const commonPresetFileCount = 3;

    const validReport = await auditPresetData({
      dataDirPath: '/tmp/examine-api-audit',
      readFileText: async () => '{}',
    });

    expect(validReport.summary).toEqual({
      ready: commonPresetFileCount + manifests.length,
      deferred: 0,
      invalid: 0,
    });
    expect(validReport.complete).toBe(true);
    expect(validReport.entries.filter((entry) => entry.sourceFile.includes('JCB-'))).toEqual([
      expect.objectContaining({
        sourceFile: 'deposit/channels/JCB-USD.json',
        targetRow: 'preset_channels:deposit:JCB-USD',
        status: 'ready',
      }),
      expect.objectContaining({
        sourceFile: 'deposit/channels/JCB-JPY.json',
        targetRow: 'preset_channels:deposit:JCB-JPY',
        status: 'ready',
      }),
    ]);

    const invalidReport = await auditPresetData({
      dataDirPath: '/tmp/examine-api-audit',
      readFileText: async (filePath) => {
        if (filePath.endsWith('JCB-JPY.json') || filePath.endsWith('JCB-USD.json')) {
          throw new SyntaxError('JSON Parse error: Expected }');
        }

        return '{}';
      },
    });

    expect(invalidReport.summary).toEqual({
      ready: commonPresetFileCount + manifests.length - 2,
      deferred: 0,
      invalid: 2,
    });
    expect(invalidReport.complete).toBe(false);
    expect(invalidReport.entries.filter((entry) => entry.sourceFile.includes('JCB-'))).toEqual([
      expect.objectContaining({
        sourceFile: 'deposit/channels/JCB-USD.json',
        targetRow: 'preset_channels:deposit:JCB-USD',
        status: 'invalid',
        error: 'JSON Parse error: Expected }',
      }),
      expect.objectContaining({
        sourceFile: 'deposit/channels/JCB-JPY.json',
        targetRow: 'preset_channels:deposit:JCB-JPY',
        status: 'invalid',
        error: 'JSON Parse error: Expected }',
      }),
    ]);
  });

  test('marks non-deferred unreadable sources as invalid', async () => {
    expect.hasAssertions();

    const report = await auditPresetData({
      dataDirPath: '/tmp/examine-api-audit',
      readFileText: async (filePath) => {
        if (filePath.endsWith('deposit/common.json')) {
          throw new SyntaxError('invalid preset');
        }

        return '{}';
      },
    });

    expect(report.complete).toBe(false);
    expect(report.summary.invalid).toBe(1);
    expect(report.entries).toContainEqual({
      feature: 'deposit',
      sourceFile: 'deposit/common.json',
      targetRow: 'preset_sets:deposit',
      status: 'invalid',
      error: 'invalid preset',
    });
  });

  test('marks non-object JSON sources as invalid', async () => {
    expect.hasAssertions();

    for (const rawText of ['[]', 'null', '"preset"']) {
      const report = await auditPresetData({
        dataDirPath: '/tmp/examine-api-audit',
        readFileText: async (filePath) =>
          filePath.endsWith('deposit/common.json') ? rawText : '{}',
      });

      expect(report.complete).toBe(false);
      expect(report.summary.invalid).toBe(1);
      expect(report.entries).toContainEqual({
        feature: 'deposit',
        sourceFile: 'deposit/common.json',
        targetRow: 'preset_sets:deposit',
        status: 'invalid',
        error: 'Preset JSON must be a top-level object',
      });
    }
  });
});
