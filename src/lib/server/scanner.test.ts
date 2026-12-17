import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ DATABASE_URL: 'file::memory:' }));

import {
	discoverMoviesInDirectory,
	isJunkVideoFilename,
	ScanAbortedError,
	withTimeoutAndAbort
} from './discovery';
import { scoreRelinkCandidate } from './scanner';
import { isLocalhostAddress } from './security';

describe('isLocalhostAddress', () => {
	it('allows IPv4, IPv6, and IPv4-mapped localhost only', () => {
		expect(isLocalhostAddress('127.0.0.1')).toBe(true);
		expect(isLocalhostAddress('::1')).toBe(true);
		expect(isLocalhostAddress('::ffff:127.0.0.1')).toBe(true);
		expect(isLocalhostAddress('192.168.1.42')).toBe(false);
		expect(isLocalhostAddress('::ffff:192.168.1.42')).toBe(false);
		expect(isLocalhostAddress(undefined)).toBe(false);
	});
});

describe('isJunkVideoFilename', () => {
	it('identifies sample and trailer files', () => {
		expect(isJunkVideoFilename('movie-sample.mkv')).toBe(true);
		expect(isJunkVideoFilename('sample.mp4')).toBe(true);
		expect(isJunkVideoFilename('Inception.2010.Trailer.mp4')).toBe(true);
		expect(isJunkVideoFilename('Inception.2010.1080p.mkv')).toBe(false);
	});
});

describe('discoverMoviesInDirectory', () => {
	const tempDirs: string[] = [];

	afterEach(async () => {
		await Promise.all(tempDirs.map((d) => fs.rm(d, { recursive: true, force: true })));
		tempDirs.length = 0;
	});

	it('handles single-movie folders with folder.jpg, multi-part folders, and multi-movie folders', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moviecat-scan-'));
		tempDirs.push(root);

		// 1. Single-movie folder without year + folder.jpg + junk sample file
		const singleDir = path.join(root, 'Action', 'Mad Max Fury Road');
		await fs.mkdir(singleDir, { recursive: true });
		await fs.writeFile(path.join(singleDir, 'fury.road.mkv'), Buffer.alloc(1024));
		await fs.writeFile(path.join(singleDir, 'fury.road-sample.mkv'), Buffer.alloc(1024));
		await fs.writeFile(path.join(singleDir, 'tiny.mp4'), Buffer.alloc(10));
		await fs.writeFile(path.join(singleDir, 'folder.jpg'), Buffer.from('jpgdata'));

		// 2. Multi-part single movie folder (CD1 / CD2)
		const multiPartDir = path.join(root, 'Lord of the Rings (2001)');
		await fs.mkdir(multiPartDir, { recursive: true });
		await fs.writeFile(path.join(multiPartDir, 'lotr.cd1.avi'), Buffer.alloc(1024));
		await fs.writeFile(path.join(multiPartDir, 'lotr.cd2.avi'), Buffer.alloc(1024));

		// 3. Multi-movie folder (distinct movies parsed from filename)
		const multiMovieDir = path.join(root, 'Assorted Sci-Fi');
		await fs.mkdir(multiMovieDir, { recursive: true });
		await fs.writeFile(path.join(multiMovieDir, '1917 (2019).mp4'), Buffer.alloc(1024));
		await fs.writeFile(
			path.join(multiMovieDir, 'Blade Runner 2049 (2017).mkv'),
			Buffer.alloc(1024)
		);

		const discovered = await discoverMoviesInDirectory(root, { minSizeBytes: 500 });
		expect(discovered).toHaveLength(4);

		const fury = discovered.find((m) => m.parsedTitle === 'Mad Max Fury Road');
		expect(fury).toBeDefined();
		expect(fury?.parsedYear).toBeNull();
		expect(fury?.files).toHaveLength(1);
		expect(fury?.localFolderJpgPath).toBe(path.join(singleDir, 'folder.jpg'));

		const lotr = discovered.find((m) => m.parsedTitle === 'Lord of the Rings');
		expect(lotr).toBeDefined();
		expect(lotr?.parsedYear).toBe(2001);
		expect(lotr?.files).toHaveLength(2);
		expect(lotr?.isMultiMovieFile).toBe(false);

		const m1917 = discovered.find((m) => m.parsedTitle === '1917');
		expect(m1917?.parsedYear).toBe(2019);
		expect(m1917?.isMultiMovieFile).toBe(true);

		const br = discovered.find((m) => m.parsedTitle === 'Blade Runner 2049');
		expect(br?.parsedYear).toBe(2017);
		expect(br?.isMultiMovieFile).toBe(true);
	});

	it('discovers both loose root video files and all movie subfolders in mixed directories', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moviecat-mixed-'));
		tempDirs.push(root);

		// Loose movie file directly in root alongside subfolders
		await fs.writeFile(
			path.join(root, 'Fatal Contact (2006) BRRIP Dual Audio [Hindi-English].mkv'),
			Buffer.alloc(1024)
		);

		// Movie subfolder with Subs auxiliary directory
		const crashDir = path.join(root, 'Crash (2004) Hindi');
		await fs.mkdir(path.join(crashDir, 'Subs'), { recursive: true });
		await fs.writeFile(path.join(crashDir, 'Crash.2004.mkv'), Buffer.alloc(1024));
		await fs.writeFile(path.join(crashDir, 'Subs', 'English.srt'), Buffer.from('subs'));

		// Numbered movie subfolder without year in folder name, but year in filename
		const xmenDir = path.join(root, '1. X-Men 1080p Hindi');
		await fs.mkdir(xmenDir, { recursive: true });
		await fs.writeFile(path.join(xmenDir, 'X-Men (2000) 1080p.mkv'), Buffer.alloc(1024));

		// Duology collection folder with two distinct movie files
		const redDir = path.join(root, 'RED (DUOLOGY) 720p Blu-Ray');
		await fs.mkdir(redDir, { recursive: true });
		await fs.writeFile(path.join(redDir, 'RED (2010).mkv'), Buffer.alloc(1024));
		await fs.writeFile(path.join(redDir, 'RED 2 (2013).mkv'), Buffer.alloc(1024));

		const discovered = await discoverMoviesInDirectory(root, { minSizeBytes: 500 });
		expect(discovered).toHaveLength(5);

		const fatal = discovered.find((m) => m.parsedTitle === 'Fatal Contact');
		expect(fatal?.parsedYear).toBe(2006);
		expect(fatal?.isMultiMovieFile).toBe(true);

		const crash = discovered.find((m) => m.parsedTitle === 'Crash');
		expect(crash?.parsedYear).toBe(2004);
		expect(crash?.isMultiMovieFile).toBe(false);

		const xmen = discovered.find((m) => m.parsedTitle === 'X-Men');
		expect(xmen?.parsedYear).toBe(2000);
		expect(xmen?.isMultiMovieFile).toBe(false);

		expect(discovered.find((m) => m.parsedTitle === 'RED')?.parsedYear).toBe(2010);
		expect(discovered.find((m) => m.parsedTitle === 'RED 2')?.parsedYear).toBe(2013);
	});
});

describe('scoreRelinkCandidate', () => {
	it('scores exact file name + size matches highest and rejects unrelated movies', () => {
		const candidate = {
			matchKey: 'e:\\cinema\\inception (2010)',
			originalTitle: 'Inception (2010)',
			parsedTitle: 'Inception',
			parsedYear: 2010,
			localFolderPath: 'E:\\Cinema\\Inception (2010)',
			isMultiMovieFile: false,
			localFolderJpgPath: null,
			files: [
				{
					fileName: 'Inception.2010.1080p.mkv',
					filePath: 'E:\\Cinema\\Inception (2010)\\Inception.2010.1080p.mkv',
					extension: '.mkv',
					sizeBytes: 2_500_000_000,
					partIndex: 0
				}
			]
		};

		const matchingMovie = {
			id: 'm1',
			folderId: 'f1',
			isMissing: true,
			originalTitle: 'Inception (2010)',
			parsedTitle: 'Inception',
			parsedYear: 2010,
			title: 'Inception',
			year: 2010
		};

		const exactScore = scoreRelinkCandidate(candidate, matchingMovie, [
			{
				fileName: 'Inception.2010.1080p.mkv',
				filePath: 'D:\\Old\\Inception (2010)\\Inception.2010.1080p.mkv',
				sizeBytes: 2_500_000_000,
				extension: '.mkv'
			}
		]);
		expect(exactScore).toBe(100);

		const renamedFolderScore = scoreRelinkCandidate(
			{ ...candidate, originalTitle: 'Inception 2010' },
			matchingMovie,
			[
				{
					fileName: 'different.mkv',
					filePath: 'D:\\Old\\Inception (2010)\\different.mkv',
					sizeBytes: 1_000_000_000,
					extension: '.mkv'
				}
			]
		);
		expect(renamedFolderScore).toBeGreaterThanOrEqual(65);

		const unrelatedScore = scoreRelinkCandidate(
			candidate,
			{
				id: 'm2',
				folderId: 'f1',
				isMissing: true,
				originalTitle: 'Interstellar (2014)',
				parsedTitle: 'Interstellar',
				parsedYear: 2014,
				title: 'Interstellar',
				year: 2014
			},
			[
				{
					fileName: 'Interstellar.2014.mkv',
					filePath: 'D:\\Old\\Interstellar (2014)\\Interstellar.2014.mkv',
					sizeBytes: 3_000_000_000,
					extension: '.mkv'
				}
			]
		);
		expect(unrelatedScore).toBe(0);
	});
});

describe('withTimeoutAndAbort', () => {
	it('rejects with timeout error when filesystem call stalls and rejects with ScanAbortedError when cancelled', async () => {
		const neverResolving = new Promise<string>(() => {});
		await expect(
			withTimeoutAndAbort(neverResolving, 25, undefined, 'Timed out accessing drive')
		).rejects.toThrow('Timed out accessing drive');

		const controller = new AbortController();
		const pending = withTimeoutAndAbort(neverResolving, 5000, controller.signal);
		controller.abort();
		await expect(pending).rejects.toBeInstanceOf(ScanAbortedError);
	});
});
