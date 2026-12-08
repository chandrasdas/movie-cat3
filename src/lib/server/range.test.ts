import { describe, expect, it } from 'vitest';
import { parseByteRangeHeader } from './range';

describe('parseByteRangeHeader', () => {
	it('parses open-ended, bounded, and suffix byte ranges', () => {
		expect(parseByteRangeHeader('bytes=0-1023', 10000)).toEqual({ start: 0, end: 1023 });
		expect(parseByteRangeHeader('bytes=500-', 1000)).toEqual({ start: 500, end: 999 });
		expect(parseByteRangeHeader('bytes=500-99999', 1000)).toEqual({ start: 500, end: 999 });
		expect(parseByteRangeHeader('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
		expect(parseByteRangeHeader('bytes=2000-3000', 1000)).toBe('unsatisfiable');
		expect(parseByteRangeHeader('bytes=500-100', 1000)).toBe('unsatisfiable');
		expect(parseByteRangeHeader('invalid', 1000)).toBeNull();
	});
});
