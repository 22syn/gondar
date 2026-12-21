import { weinsteinStage } from '../src/utils/weinsteinStage.js';

const line = (n: number, from: number, step: number) => Array.from({ length: n }, (_, i) => from + i * step);

describe('weinsteinStage', () => {
    it('is null under 200 bars', () => {
        expect(weinsteinStage(line(199, 10, 1))).toBeNull();
    });
    it('steady advance is stage 2', () => {
        expect(weinsteinStage(line(300, 100, 1))).toBe(2);
    });
    it('steady decline is stage 4', () => {
        expect(weinsteinStage(line(300, 400, -1))).toBe(4);
    });
    it('a pullback under the 50-day that holds the 200-day is stage 3', () => {
        expect(weinsteinStage([...line(300, 100, 1), 340])).toBe(3);
    });
    it('price back above the 200-day while the 50-day is still under it is stage 1', () => {
        expect(weinsteinStage([...line(300, 400, -1), 400])).toBe(1);
    });
});
