import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gateRegime, hasEnoughCoverage, isStale, reportD1Writes } from '../src/lean/scanHealth.js';
import { evaluateMomentumSetup } from '../src/utils/setup.js';
import type { StockData } from '../src/types/index.js';

describe('hasEnoughCoverage', () => {
    it('blocks at 89% and passes at 90%', () => {
        expect(hasEnoughCoverage(89, 100)).toBe(false);
        expect(hasEnoughCoverage(90, 100)).toBe(true);
        expect(hasEnoughCoverage(645, 717)).toBe(false); // 89.96%
        expect(hasEnoughCoverage(646, 717)).toBe(true);
    });

    it('blocks an empty watchlist', () => {
        expect(hasEnoughCoverage(0, 0)).toBe(false);
    });
});

describe('isStale', () => {
    it('is stale when the last bar is from another day, or nothing traded that day', () => {
        expect(isStale({ lastBarDate: '2026-12-14', lastBarVolume: 500 }, '2026-12-14')).toBe(false);
        expect(isStale({ lastBarDate: '2026-12-07', lastBarVolume: 500 }, '2026-12-14')).toBe(true);
        expect(isStale({ lastBarDate: '2026-12-14', lastBarVolume: 0 }, '2026-12-14')).toBe(true);
    });

    it('a stale ticker is excluded but still counts as fetched', () => {
        const charts = Array.from({ length: 10 }, (_, i) => ({
            lastBarDate: i < 5 ? '2026-12-07' : '2026-12-14', lastBarVolume: 500,
        }));
        expect(charts.filter((c) => !isStale(c, '2026-12-14'))).toHaveLength(5);
        expect(hasEnoughCoverage(charts.length, 10)).toBe(true);
    });
});

describe('gateRegime', () => {
    it('an unknown regime gets the strict 3.0 threshold, not the bull 2.0', () => {
        const rvolPass = (rvol: number, regime: 'bull' | 'bear' | null) =>
            evaluateMomentumSetup({ projectedRvol: rvol } as StockData, { regime: gateRegime(regime) }).criteria.rvolPass;
        expect(rvolPass(2.9, null)).toBe(false);
        expect(rvolPass(3.0, null)).toBe(true);
        expect(rvolPass(2.9, 'bull')).toBe(true);
        expect(rvolPass(2.9, 'bear')).toBe(false);
    });
});

describe('reportD1Writes', () => {
    const saved = process.env.GITHUB_OUTPUT;
    let file: string;
    beforeEach(() => {
        file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'scan-health-')), 'output');
        fs.writeFileSync(file, 'earlier=1\n');
        process.env.GITHUB_OUTPUT = file;
    });
    afterEach(() => {
        fs.rmSync(path.dirname(file), { recursive: true });
        if (saved === undefined) delete process.env.GITHUB_OUTPUT;
        else process.env.GITHUB_OUTPUT = saved;
    });

    it('appends d1_write_failed=true when any ingest returned false', () => {
        reportD1Writes([true, false, true]);
        expect(fs.readFileSync(file, 'utf8')).toBe('earlier=1\nd1_write_failed=true\n');
    });

    it('writes nothing when every ingest succeeded', () => {
        reportD1Writes([true, true, true]);
        expect(fs.readFileSync(file, 'utf8')).toBe('earlier=1\n');
    });

    it('does not throw outside GitHub Actions', () => {
        delete process.env.GITHUB_OUTPUT;
        expect(() => reportD1Writes([false])).not.toThrow();
    });
});
