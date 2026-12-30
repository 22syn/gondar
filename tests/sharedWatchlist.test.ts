import { jest } from '@jest/globals';
import {
    extractSymbols,
    extractEntries,
    extractName,
    assertAllowedUrl,
    fetchSharedWatchlist,
} from '../src/services/sharedWatchlist.js';
import logger from '../src/utils/logger.js';

const FIXTURE =
    '<script>window.initData = {"name":"Semis",' +
    '"symbols":["###SEMI - CAP","NASDAQ:NVDA","NASDAQ:AMD","KRX:000660","NYSE:BRK.B"],' +
    '"x":1};</script>';

describe('extractSymbols', () => {
    it('returns the symbols and drops section headers', () => {
        expect(extractSymbols(FIXTURE)).toEqual([
            'NASDAQ:NVDA',
            'NASDAQ:AMD',
            'KRX:000660',
            'NYSE:BRK.B',
        ]);
    });

    it('throws when symbols are absent', () => {
        expect(() => extractSymbols('<html>nope</html>')).toThrow(/could not find symbols/i);
    });
});

describe('extractName', () => {
    it('reads the watchlist name that precedes the symbols array', () => {
        expect(extractName(FIXTURE)).toBe('Semis');
    });

    it('returns null when no name is present', () => {
        expect(extractName('<html>nope</html>')).toBeNull();
    });
});

describe('assertAllowedUrl', () => {
    it('allows https tradingview.com and subdomains', () => {
        expect(() => assertAllowedUrl('https://www.tradingview.com/watchlists/123/')).not.toThrow();
        expect(() => assertAllowedUrl('https://tradingview.com/watchlists/123/')).not.toThrow();
    });

    it('rejects non-tradingview hosts', () => {
        expect(() => assertAllowedUrl('https://evil.com/x')).toThrow(/non-TradingView/i);
    });

    it('rejects a lookalike host that only ends with the domain as a substring', () => {
        expect(() => assertAllowedUrl('https://tradingview.com.evil.com/x')).toThrow(/non-TradingView/i);
    });

    it('rejects non-https schemes and SSRF vectors', () => {
        expect(() => assertAllowedUrl('http://www.tradingview.com/x')).toThrow(/non-TradingView/i);
        expect(() => assertAllowedUrl('file:///etc/passwd')).toThrow(/non-TradingView/i);
        expect(() => assertAllowedUrl('http://localhost/x')).toThrow(/non-TradingView/i);
    });

    it('rejects a malformed URL', () => {
        expect(() => assertAllowedUrl('not a url')).toThrow(/invalid URL/i);
    });
});

describe('extractEntries', () => {
    it('tags each symbol with its section and strips invisible characters', () => {
        const html = `"symbols":["NYSE:A","###\u2064CYBER","NASDAQ:B","NASDAQ:C","###IT","NYSE:D"]`;
        expect(extractEntries(html)).toEqual([
            { symbol: 'NYSE:A', section: '' },
            { symbol: 'NASDAQ:B', section: 'CYBER' },
            { symbol: 'NASDAQ:C', section: 'CYBER' },
            { symbol: 'NYSE:D', section: 'IT' },
        ]);
    });
});

describe('no list URL or content in logs and errors', () => {
    const SECRET = 'https://www.tradingview.com/watchlists/999999/';
    const realFetch = global.fetch;
    let logged: unknown[] = [];

    beforeEach(() => {
        logged = [];
        for (const level of ['info', 'warn', 'error'] as const) {
            jest.spyOn(logger, level).mockImplementation(((...args: unknown[]) => {
                logged.push(...args);
                return logger;
            }) as never);
        }
    });
    afterEach(() => {
        global.fetch = realFetch;
        jest.restoreAllMocks();
    });

    const failureOf = async (url: string): Promise<string> => {
        const message = await fetchSharedWatchlist(url).then(
            () => 'resolved',
            (e: Error) => e.message,
        );
        return [message, ...logged.map(String)].join('\n');
    };

    it('omits the URL when the fetch throws', async () => {
        global.fetch = jest.fn(async () => {
            throw new TypeError(`cannot request ${SECRET}`);
        }) as unknown as typeof fetch;
        const out = await failureOf(SECRET);
        expect(out).toMatch(/after 2 attempts/);
        expect(out).not.toContain('999999');
    }, 10_000);

    it('omits the URL on a non-OK status', async () => {
        global.fetch = jest.fn(async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
        const out = await failureOf(SECRET);
        expect(out).toMatch(/HTTP 404/);
        expect(out).not.toContain('999999');
    });

    it('omits a refused or invalid URL', async () => {
        expect(await failureOf('https://evil.com/999999')).not.toContain('999999');
        expect(await failureOf('999999 not a url')).not.toContain('999999');
    });

    it('does not quote the page when the symbols array is broken JSON', () => {
        let message = '';
        try {
            extractEntries('"symbols":[SECRET999999]');
        } catch (e) {
            message = (e as Error).message;
        }
        expect(message).toMatch(/malformed symbols array/);
        expect(message).not.toContain('999999');
    });
});
