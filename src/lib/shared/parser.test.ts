import { describe, expect, it } from 'vitest';
import { detectMultiPart, parseTitleAndYear } from './parser';
import { normalizeGenres } from './genres';
import { truncateSynopsis } from './types';

describe('parseTitleAndYear', () => {
	it('prioritizes year in parentheses for numeric titles', () => {
		expect(parseTitleAndYear('1917 (2019)')).toEqual({ title: '1917', year: 2019 });
		expect(parseTitleAndYear('Blade Runner 2049 (2017)')).toEqual({
			title: 'Blade Runner 2049',
			year: 2017
		});
		expect(parseTitleAndYear('2001 A Space Odyssey (1968) [1080p]')).toEqual({
			title: '2001 A Space Odyssey',
			year: 1968
		});
	});

	it('extracts last valid year in dot-separated scene names', () => {
		expect(parseTitleAndYear('1917.2019.1080p.BluRay.x264')).toEqual({
			title: '1917',
			year: 2019
		});
		expect(parseTitleAndYear('The.Matrix.1999.1080p.WEB-DL')).toEqual({
			title: 'The Matrix',
			year: 1999
		});
	});

	it('keeps numeric title intact when no release year exists', () => {
		expect(parseTitleAndYear('1917')).toEqual({ title: '1917', year: null });
		expect(parseTitleAndYear('Blade Runner 2049')).toEqual({
			title: 'Blade Runner 2049',
			year: null
		});
	});

	it('parses numbered folders, standalone years, and noisy release tags cleanly', () => {
		expect(parseTitleAndYear('1. X-Men 1080p Hindi')).toEqual({ title: 'X-Men', year: null });
		expect(
			parseTitleAndYear(
				'The Chronicles of Riddick 2004 BRRip 720p [Dual Audio][Eng Hindi]Current_HD'
			)
		).toEqual({
			title: 'The Chronicles of Riddick',
			year: 2004
		});
		expect(parseTitleAndYear('Transporter 3 2008 Hindi aud cam')).toEqual({
			title: 'Transporter 3',
			year: 2008
		});
		expect(
			parseTitleAndYear(
				'The Quiet (2005) UNRATED 720p HDTV-Rip x264 [Dual-Audio] [Hindi-English] Lokioddin (PimpRG)'
			)
		).toEqual({
			title: 'The Quiet',
			year: 2005
		});
	});
});

describe('detectMultiPart', () => {
	it('detects CD1/CD2 and Part 1/Part 2 markers', () => {
		expect(detectMultiPart('Lord.of.the.Rings.CD1')).toEqual({
			isPart: true,
			baseName: 'lord of the rings',
			partNumber: 1
		});
		expect(detectMultiPart('Dune Part 2')).toEqual({
			isPart: true,
			baseName: 'dune',
			partNumber: 2
		});
		expect(detectMultiPart('Inception (2010)')).toEqual({
			isPart: false,
			baseName: 'inception (2010)',
			partNumber: 0
		});
	});
});

describe('normalizeGenres', () => {
	it('splits combined genres and maps synonyms to canonical names', () => {
		expect(normalizeGenres('Sci-Fi & Fantasy, Anime / Suspense')).toEqual([
			'Sci-Fi',
			'Fantasy',
			'Animation',
			'Thriller'
		]);
		expect(normalizeGenres(['Science Fiction', 'Animated', 'Action and Adventure'])).toEqual([
			'Sci-Fi',
			'Animation',
			'Action',
			'Adventure'
		]);
	});
});

describe('truncateSynopsis', () => {
	it('truncates long text at a word boundary with ellipsis', () => {
		expect(truncateSynopsis('Short plot.', 50)).toBe('Short plot.');
		const longText =
			'Ethan Hunt and his IMF team are blamed for a bombing of the Kremlin and must go rogue to clear their organization.';
		const result = truncateSynopsis(longText, 60);
		expect(result.endsWith('...')).toBe(true);
		expect(result.length).toBeLessThanOrEqual(63);
	});
});
