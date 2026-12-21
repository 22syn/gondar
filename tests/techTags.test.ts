import { techTags } from '../src/utils/techTags.js';

/** 80 flat bars at 100 on volume 1000, then the given [close, volume] bars. */
function series(...tail: Array<[number, number]>) {
    const closes = [...Array(80).fill(100), ...tail.map((t) => t[0])];
    const volumes = [...Array(80).fill(1000), ...tail.map((t) => t[1])];
    return { closes, highs: [...closes], volumes };
}
const run = (s: ReturnType<typeof series>) => techTags(s.closes, s.highs, s.volumes);

describe('techTags', () => {
    it('is empty for a short series', () => {
        expect(techTags([1, 2], [1, 2], [1, 2])).toEqual([]);
    });
    it('is empty when the last bar has no volume', () => {
        expect(run(series([110, 0]))).toEqual([]);
    });
    it('tags a reclaim of both averages on volume', () => {
        expect(run(series([90, 1000], [110, 2000]))).toEqual(expect.arrayContaining(['reclaim21', 'reclaim50']));
    });
    it('does not tag a reclaim on ordinary volume', () => {
        expect(run(series([90, 1000], [110, 1100]))).toEqual(['pocketPivot']); // no reclaim
    });
    it('tags a loss of both averages on volume', () => {
        expect(run(series([110, 1000], [90, 2000]))).toEqual(['lost21', 'lost50']);
    });
    it('tags a pocket pivot only above the largest recent down-day volume', () => {
        expect(run(series([99, 1500], [101, 1600]))).toContain('pocketPivot');
        expect(run(series([99, 1500], [101, 1400]))).not.toContain('pocketPivot');
    });
    it('tags distribution near the high after five down days on rising volume', () => {
        const tail: Array<[number, number]> = [];
        for (let i = 0; i < 5; i++) tail.push([100.5, 1000], [100, 1100]);
        expect(run(series(...tail))).toContain('distribution');
        expect(run(series(...tail.slice(0, 8)))).not.toContain('distribution');
    });
});
