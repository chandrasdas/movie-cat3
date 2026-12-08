import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverMoviesInDirectory, isJunkVideoFilename } from './discovery';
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
});
