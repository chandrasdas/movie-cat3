export interface ParsedTitleResult {
	title: string;
	year: number | null;
}

export interface MultiPartInfo {
	isPart: boolean;
	baseName: string;
	partNumber: number;
}

const JUNK_TAGS_PATTERN =
	/\b(2160p|1080p|720p|480p|360p|4k|8k|uhd|hdr10\+?|hdr|dv|dolby\s*vision|bluray|blu-ray|bdrip|brrip|web-dl|webdl|webrip|web|hdrip|hdtv(?:[\s._-]*rip)?|dvdrip|dvdscr|cam|aud(?:[\s._-]*cam)?|ts|tc|remux|proper|repack|extended|unrated|theatrical|directors?\s*cut|ultimate\s*edition|imax|x264|x265|h\.?264|h\.?265|hevc|av1|xvid|divx|aac|ac3|eac3|dts(?:-hd)?|truehd|atmos|flac|mp3|10bit|8bit|5\.1|7\.1|2\.0|yify|yts|rarbg|sparks|geckos|fgt|evo|amiable|ntb|playnow|nf|amzn|dsnp|hmax|atvp|dual[\s._-]*audio|multi|subbed|dubbed|hc|eng|hindi|ita|spa|fre)\b/gi;

const PART_SUFFIX_PATTERN =
	/(?:^|[\s._-])(?:cd|disc|disk|dvd|part|pt)[\s._-]*0*(\d+)(?=[\s._-]*$)/i;

function isValidMovieYear(year: number): boolean {
	const maxYear = new Date().getFullYear() + 1;
	return Number.isInteger(year) && year >= 1888 && year <= maxYear;
}

function cleanTitleText(raw: string): string {
	return raw
		.replace(/^\s*\d{1,3}[.)]\s+/, '')
		.replace(/[._]+/g, ' ')
		.replace(JUNK_TAGS_PATTERN, ' ')
		.replace(/\[[^\]]*\]/g, ' ')
		.replace(/\{[^}]*\}/g, ' ')
		.replace(/\(\s*\)/g, ' ')
		.replace(/[\s\-–—:]+$/g, '')
		.replace(/^[\s\-–—:]+/g, '')
		.replace(/\s{2,}/g, ' ')
		.trim();
}

/**
 * Extracts the last valid 4-digit year (1888-present), prioritizing years in parentheses/brackets,
 * so titles containing numbers (e.g., "1917 (2019)", "Blade Runner 2049 (2017)") parse accurately.
 */
export function parseTitleAndYear(rawName: string): ParsedTitleResult {
	const trimmed = rawName.trim();
	if (!trimmed) return { title: 'Untitled', year: null };

	// 1. Prioritize years inside parentheses () or brackets []
	const parenRegex = /[([](18[89]\d|19\d\d|20\d\d)[)\]]/g;
	let lastParenMatch: { year: number; index: number; length: number } | null = null;
	let match: RegExpExecArray | null;

	while ((match = parenRegex.exec(trimmed)) !== null) {
		const candidate = Number.parseInt(match[1], 10);
		if (isValidMovieYear(candidate)) {
			lastParenMatch = {
				year: candidate,
				index: match.index,
				length: match[0].length
			};
		}
	}

	if (lastParenMatch) {
		const before = trimmed.slice(0, lastParenMatch.index);
		const after = trimmed.slice(lastParenMatch.index + lastParenMatch.length);
		const cleanedBefore = cleanTitleText(before);
		const cleanedAfter = cleanTitleText(after);
		const title = cleanedBefore || cleanedAfter || cleanTitleText(trimmed);
		return {
			title: title || trimmed,
			year: lastParenMatch.year
		};
	}

	// 2. Otherwise check standalone 4-digit years separated by whitespace, dots, underscores, or hyphens
	const looseYearRegex = /(?:^|[\s._-])(18[89]\d|19\d\d|20\d\d)(?=[\s._-]|$)/g;
	const candidates: Array<{ year: number; start: number; end: number }> = [];

	while ((match = looseYearRegex.exec(trimmed)) !== null) {
		const candidate = Number.parseInt(match[1], 10);
		if (isValidMovieYear(candidate)) {
			const yearOffset = match[0].indexOf(match[1]);
			const start = match.index + yearOffset;
			candidates.push({
				year: candidate,
				start,
				end: start + 4
			});
		}
	}

	if (candidates.length > 0) {
		// Pick the last valid year that still leaves a non-empty title before it
		for (let i = candidates.length - 1; i >= 0; i--) {
			const c = candidates[i];
			const before = cleanTitleText(trimmed.slice(0, c.start));
			if (before.length > 0) {
				return {
					title: before,
					year: c.year
				};
			}
		}
	}

	// 3. Fallback: no valid release year found (e.g., "1917", "Blade Runner 2049")
	const cleaned = cleanTitleText(trimmed);
	return {
		title: cleaned || trimmed,
		year: null
	};
}

/**
 * Checks whether a filename (without extension) ends with a multi-part marker like CD1, Part 2, Disc 1.
 */
export function detectMultiPart(stem: string): MultiPartInfo {
	const cleaned = stem.trim();
	const match = PART_SUFFIX_PATTERN.exec(cleaned);
	if (!match) {
		return { isPart: false, baseName: cleaned.toLowerCase(), partNumber: 0 };
	}

	const partNumber = Number.parseInt(match[1], 10);
	const baseName = cleaned
		.slice(0, match.index)
		.replace(/[._\-\s]+/g, ' ')
		.trim()
		.toLowerCase();

	return {
		isPart: true,
		baseName,
		partNumber: Number.isFinite(partNumber) ? partNumber : 0
	};
}
