jest.mock('p-limit', () => () => (fn: () => Promise<unknown>) => fn());
jest.mock('../src/config/index.js', () => ({ config: {} }));
import { buildSignalSeries, SERIES_BARS } from '../src/lean/signalSeries';

const bars = (n: number, price = 10) => ({
    dates: Array.from({ length: n }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)),
    opens: Array(n).fill(price), highs: Array(n).fill(price + 1), lows: Array(n).fill(price - 1),
    closes: Array(n).fill(price), volumes: Array(n).fill(100),
});

describe('buildSignalSeries', () => {
    it('drops bars after the scan date', () => {
        const s = buildSignalSeries('AAA', bars(10), '2024-01-07')!;
        expect(s.d.at(-1)).toBe('2024-01-07');
        expect([s.o, s.h, s.l, s.c, s.v].every((a) => a.length === 7)).toBe(true);
    });

    it('keeps only the last bars', () => {
        expect(buildSignalSeries('AAA', bars(SERIES_BARS + 50), '2030-01-01')!.d).toHaveLength(SERIES_BARS);
    });

    it('returns null when every bar is after the scan date', () => {
        expect(buildSignalSeries('AAA', bars(3), '2023-01-01')).toBeNull();
    });

    it('does not change the input arrays', () => {
        const input = bars(5);
        input.closes[4] = 1000;
        buildSignalSeries('AAA.TA', input, '2030-01-01');
        expect(input.closes[0]).toBe(10);
    });
});
