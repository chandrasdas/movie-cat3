import { and, eq, isNull } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import { movies, profiles, settings } from './db/schema';
import { getActiveProfileId } from './profiles';
import { downloadAndCacheImage } from './cache';
import { normalizeGenres } from '#lib/shared/genres';
import type { SearchMatchResult, SettingsDto } from '#lib/shared/types';

const WIKIPEDIA_USER_AGENT =
	'MovieCatLocal/1.0 (https://localhost; offline-friendly local movie catalog)';
const POLITE_DELAY_MS = 450;

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
	url: string,
	init: RequestInit = {},
	maxRetries = 3
): Promise<Response> {
	let attempt = 0;
	while (true) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 12000);
		try {
			const res = await fetch(url, {
				...init,
				signal: controller.signal
			});
			clearTimeout(timeout);

			if (res.status === 429 && attempt < maxRetries) {
				const retryAfterHeader = res.headers.get('retry-after');
				const retrySeconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN;
				const backoffMs =
					Number.isFinite(retrySeconds) && retrySeconds > 0
						? Math.min(retrySeconds * 1000, 15000)
						: 1500 * Math.pow(2, attempt);
				attempt++;
				await sleep(backoffMs);
				continue;
			}
			return res;
		} catch (err) {
			clearTimeout(timeout);
			if (attempt < maxRetries) {
				attempt++;
				await sleep(1000 * attempt);
				continue;
			}
			throw err;
		}
	}
}

export async function getSetting(key: string): Promise<string | null> {
	await ensureDatabaseReady();
	const rows = await db.select().from(settings).where(eq(settings.key, key));
	return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
	await ensureDatabaseReady();
	await db.insert(settings).values({ key, value }).onConflictDoUpdate({
		target: settings.key,
		set: { value }
	});
}

function getTodayDateString(): string {
	return new Date().toISOString().slice(0, 10);
}

export async function isOmdbRateLimitedToday(): Promise<{
	limited: boolean;
	message: string | null;
}> {
	const date = await getSetting('omdbRateLimitedDate');
	const message = await getSetting('omdbRateLimitedMessage');
	if (date === getTodayDateString()) {
		return {
			limited: true,
			message: message ?? 'OMDb daily free limit (1,000/day) reached. Paused until tomorrow.'
		};
	}
	return { limited: false, message: null };
}

export async function markOmdbRateLimited(message: string): Promise<void> {
	await setSetting('omdbRateLimitedDate', getTodayDateString());
	await setSetting('omdbRateLimitedMessage', message);
}

export async function clearOmdbRateLimit(): Promise<void> {
	await setSetting('omdbRateLimitedDate', '');
	await setSetting('omdbRateLimitedMessage', '');
}

export async function getEffectiveOmdbApiKey(profileId?: string): Promise<string> {
	await ensureDatabaseReady();
	const targetProfileId = profileId ?? (await getActiveProfileId());
	const profileRows = await db
		.select({ omdbApiKey: profiles.omdbApiKey })
		.from(profiles)
		.where(eq(profiles.id, targetProfileId));
	const profileKey = profileRows[0]?.omdbApiKey?.trim();
	if (profileKey) return profileKey;
	return ((await getSetting('omdbApiKey')) ?? '').trim();
}

export async function getSettingsSummary(): Promise<SettingsDto> {
	await ensureDatabaseReady();
	const activeProfileId = await getActiveProfileId();
	const apiKey = await getEffectiveOmdbApiKey(activeProfileId);
	const { limited, message } = await isOmdbRateLimitedToday();
	const missingRows = await db
		.select({ id: movies.id })
		.from(movies)
		.where(and(eq(movies.profileId, activeProfileId), isNull(movies.rating)));
	const missingRatingsCount = missingRows.length;

	const masked =
		apiKey.length > 4
			? `${'*'.repeat(Math.max(4, apiKey.length - 4))}${apiKey.slice(-4)}`
			: apiKey
				? '****'
				: '';

	return {
		omdbApiKeyConfigured: apiKey.trim().length > 0,
		omdbApiKeyMasked: masked,
		omdbRateLimited: limited,
		omdbRateLimitedMessage: message,
		missingRatingsCount
	};
}

function splitPeopleList(raw: string | undefined | null): string[] {
	if (!raw || raw === 'N/A') return [];
	return raw
		.split(',')
		.map((s) => s.trim())
		.filter((s) => s.length > 0 && s.toLowerCase() !== 'n/a');
}

function parseRuntimeMinutes(raw: string | undefined | null): number | null {
	if (!raw || raw === 'N/A') return null;
	const match = /(\d+)/.exec(raw);
	if (!match) return null;
	const mins = Number.parseInt(match[1], 10);
	return Number.isFinite(mins) && mins > 0 ? mins : null;
}

function parseYearNumber(raw: string | number | undefined | null): number | null {
	if (typeof raw === 'number') {
		return raw >= 1888 && raw <= new Date().getFullYear() + 2 ? raw : null;
	}
	if (!raw || raw === 'N/A') return null;
	const match = /(18[89]\d|19\d\d|20\d\d)/.exec(String(raw));
	return match ? Number.parseInt(match[1], 10) : null;
}

interface OmdbDetailResponse {
	Response: 'True' | 'False';
	Error?: string;
	Title?: string;
	Year?: string;
	Rated?: string;
	Runtime?: string;
	Genre?: string;
	Director?: string;
	Actors?: string;
	Plot?: string;
	Language?: string;
	Poster?: string;
	imdbRating?: string;
	imdbID?: string;
}

interface OmdbResultWrapper {
	result: SearchMatchResult | null;
	rateLimited: boolean;
	rateLimitMessage?: string;
}

async function lookupOmdbSingle(
	title: string,
	year: number | null,
	apiKey: string
): Promise<OmdbResultWrapper> {
	const params = new URLSearchParams({
		apikey: apiKey,
		t: title,
		type: 'movie',
		plot: 'full'
	});
	if (year) params.set('y', String(year));

	try {
		const res = await fetchWithRetry(`https://www.omdbapi.com/?${params.toString()}`);
		if (res.status === 429 || res.status === 401) {
			const msg =
				res.status === 429
					? 'OMDb HTTP 429 rate limit reached. Paused OMDb lookups.'
					: 'OMDb API key rejected or daily limit reached.';
			await markOmdbRateLimited(msg);
			return { result: null, rateLimited: true, rateLimitMessage: msg };
		}

		const data = (await res.json()) as OmdbDetailResponse;
		if (data.Response === 'False') {
			const errLower = (data.Error ?? '').toLowerCase();
			if (errLower.includes('limit')) {
				const msg = `OMDb: ${data.Error ?? 'Request limit reached'}`;
				await markOmdbRateLimited(msg);
				return { result: null, rateLimited: true, rateLimitMessage: msg };
			}
			return { result: null, rateLimited: false };
		}

		const parsedRating =
			data.imdbRating && data.imdbRating !== 'N/A'
				? Number.parseFloat(data.imdbRating)
				: Number.NaN;
		const rating = Number.isFinite(parsedRating) ? parsedRating : null;
		const imdbId = data.imdbID && data.imdbID !== 'N/A' ? data.imdbID : null;

		return {
			rateLimited: false,
			result: {
				source: 'OMDb',
				title: data.Title ?? title,
				year: parseYearNumber(data.Year) ?? year,
				rating,
				imdbId,
				imdbUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/` : null,
				wikiUrl: null,
				runtimeMinutes: parseRuntimeMinutes(data.Runtime),
				contentRating: data.Rated && data.Rated !== 'N/A' ? data.Rated : null,
				language:
					data.Language && data.Language !== 'N/A' ? data.Language.split(',')[0].trim() : null,
				synopsis: data.Plot && data.Plot !== 'N/A' ? data.Plot : null,
				genres: normalizeGenres(data.Genre),
				directors: splitPeopleList(data.Director),
				cast: splitPeopleList(data.Actors),
				posterUrl: data.Poster && data.Poster !== 'N/A' ? data.Poster : null,
				trailerUrl: null
			}
		};
	} catch {
		return { result: null, rateLimited: false };
	}
}

export async function searchOmdbList(
	title: string,
	year: number | null,
	apiKey: string
): Promise<OmdbResultWrapper & { results: SearchMatchResult[] }> {
	const params = new URLSearchParams({
		apikey: apiKey,
		s: title,
		type: 'movie'
	});
	if (year) params.set('y', String(year));

	try {
		const res = await fetchWithRetry(`https://www.omdbapi.com/?${params.toString()}`);
		if (res.status === 429 || res.status === 401) {
			const msg = 'OMDb rate/quota limit reached.';
			await markOmdbRateLimited(msg);
			return { result: null, results: [], rateLimited: true, rateLimitMessage: msg };
		}
		const data = (await res.json()) as {
			Response: 'True' | 'False';
			Error?: string;
			Search?: Array<{ Title: string; Year: string; imdbID: string; Poster: string }>;
		};

		if (data.Response === 'False') {
			if ((data.Error ?? '').toLowerCase().includes('limit')) {
				const msg = `OMDb: ${data.Error}`;
				await markOmdbRateLimited(msg);
				return { result: null, results: [], rateLimited: true, rateLimitMessage: msg };
			}
			return { result: null, results: [], rateLimited: false };
		}

		const top = (data.Search ?? []).slice(0, 4);
		const detailed: SearchMatchResult[] = [];
		for (const item of top) {
			await sleep(200);
			const idParams = new URLSearchParams({
				apikey: apiKey,
				i: item.imdbID,
				plot: 'short'
			});
			const detailRes = await fetchWithRetry(`https://www.omdbapi.com/?${idParams.toString()}`);
			const d = (await detailRes.json()) as OmdbDetailResponse;
			if (d.Response === 'True') {
				const parsedRating =
					d.imdbRating && d.imdbRating !== 'N/A' ? Number.parseFloat(d.imdbRating) : Number.NaN;
				detailed.push({
					source: 'OMDb',
					title: d.Title ?? item.Title,
					year: parseYearNumber(d.Year) ?? parseYearNumber(item.Year),
					rating: Number.isFinite(parsedRating) ? parsedRating : null,
					imdbId: item.imdbID,
					imdbUrl: `https://www.imdb.com/title/${item.imdbID}/`,
					wikiUrl: null,
					runtimeMinutes: parseRuntimeMinutes(d.Runtime),
					contentRating: d.Rated && d.Rated !== 'N/A' ? d.Rated : null,
					language: d.Language && d.Language !== 'N/A' ? d.Language.split(',')[0].trim() : null,
					synopsis: d.Plot && d.Plot !== 'N/A' ? d.Plot : null,
					genres: normalizeGenres(d.Genre),
					directors: splitPeopleList(d.Director),
					cast: splitPeopleList(d.Actors),
					posterUrl: d.Poster && d.Poster !== 'N/A' ? d.Poster : null,
					trailerUrl: null
				});
			}
		}

		return { result: detailed[0] ?? null, results: detailed, rateLimited: false };
	} catch {
		return { result: null, results: [], rateLimited: false };
	}
}

function cleanWikiWikitextValue(raw: string): string[] {
	return raw
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
		.replace(/<ref[^>]*\/>/gi, '')
		.replace(/\{\{(?:ubl|plainlist|unbulleted list|flatlist|hlist)\|?/gi, '')
		.replace(/\}\}/g, '')
		.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
		.split(/\n|\*|,|<br\s*\/?>|\|/i)
		.map((s) => s.replace(/^[•*\s[\]]+|[[\]\s]+$/g, '').trim())
		.filter((s) => s.length > 1 && !s.startsWith('http') && !/^\d+$/.test(s));
}

function extractInfoboxField(wikitext: string, fieldNames: string[]): string | null {
	for (const field of fieldNames) {
		const regex = new RegExp(
			`\\|\\s*${field}\\s*=\\s*([\\s\\S]*?)(?=\\n\\s*\\|\\s*[a-z_]+\\s*=|\\n\\}\\})`,
			'i'
		);
		const match = regex.exec(wikitext);
		if (match && match[1].trim()) {
			return match[1].trim();
		}
	}
	return null;
}

function extractGenreKeywordsFromText(text: string): string[] {
	const candidates = [
		'Science Fiction',
		'Sci-Fi',
		'Action',
		'Adventure',
		'Animation',
		'Animated',
		'Comedy',
		'Crime',
		'Documentary',
		'Drama',
		'Family',
		'Fantasy',
		'Horror',
		'Musical',
		'Mystery',
		'Romance',
		'Romantic',
		'Thriller',
		'Suspense',
		'War',
		'Western',
		'Biography',
		'Biographical',
		'History',
		'Historical',
		'Superhero'
	];
	const found: string[] = [];
	const firstSentence = text.split('.')[0] ?? '';
	for (const keyword of candidates) {
		const regex = new RegExp(`\\b${keyword}\\b`, 'i');
		if (regex.test(firstSentence)) {
			found.push(keyword);
		}
	}
	return normalizeGenres(found);
}

export function isNonFilmSubject(description: string, extractFirst: string): boolean {
	const desc = description.toLowerCase();
	const lead = extractFirst.toLowerCase();

	if (
		/\b(filmmaker|film director|film producer|film actor|film actress|film critic|film editor|film composer|actor|actress|screenwriter|playwright|novelist|musician|singer|composer|youtuber|character|soundtrack|video game|novel|comic)\b/.test(
			desc
		)
	) {
		return true;
	}

	if (
		/\((?:[^)]*\b(?:born|died)\b[^)]*)\)/.test(lead) ||
		/\bis an?\s+(?:[\w-]+\s+){0,3}(?:filmmaker|director|actor|actress|producer|screenwriter|author|composer)\b/.test(
			lead
		)
	) {
		return true;
	}

	return false;
}

async function fetchWikipediaSummaryByTitle(
	pageTitle: string,
	fallbackYear: number | null
): Promise<(SearchMatchResult & { hasFilmInfobox: boolean }) | null> {
	const encoded = encodeURIComponent(pageTitle.replace(/ /g, '_'));
	const summaryRes = await fetchWithRetry(
		`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`,
		{
			headers: {
				'User-Agent': WIKIPEDIA_USER_AGENT,
				Accept: 'application/json'
			}
		}
	);
	if (!summaryRes.ok) return null;

	const summary = (await summaryRes.json()) as {
		type?: string;
		title?: string;
		extract?: string;
		description?: string;
		thumbnail?: { source?: string };
		originalimage?: { source?: string };
		content_urls?: { desktop?: { page?: string } };
	};

	if (summary.type === 'disambiguation' || !summary.extract) return null;

	const descLower = (summary.description ?? '').toLowerCase();
	const extractFirst = summary.extract.slice(0, 260);
	const extractLower = extractFirst.toLowerCase();

	if (isNonFilmSubject(descLower, extractFirst)) {
		return null;
	}

	const looksLikeFilm =
		/\b(film|movie)\b/.test(descLower) ||
		/\bis an?\s+(?:\d{4}\s+)?(?:[\w-]+\s+){0,5}\b(?:film|movie|documentary)\b/.test(extractLower) ||
		/\bdirected by\b/.test(extractLower);

	if (!looksLikeFilm) return null;

	let directors: string[] = [];
	let cast: string[] = [];
	let runtimeMinutes: number | null = null;
	let language: string | null = null;
	let hasFilmInfobox = false;

	// Extract director & starring from lead summary sentence if present
	const dirSentence =
		/directed by\s+([^.,;()]+?)(?:\s+and\s+([^.,;()]+?))?(?:[.,;]|written|starring|from)/i.exec(
			summary.extract
		);
	if (dirSentence) {
		if (dirSentence[1]) directors.push(dirSentence[1].trim());
		if (dirSentence[2]) directors.push(dirSentence[2].trim());
	}

	// Fetch infobox wikitext for richer director/cast/runtime/language & infobox verification
	try {
		const revParams = new URLSearchParams({
			action: 'query',
			titles: summary.title ?? pageTitle,
			prop: 'revisions',
			rvprop: 'content',
			rvsection: '0',
			format: 'json',
			origin: '*'
		});
		const revRes = await fetchWithRetry(
			`https://en.wikipedia.org/w/api.php?${revParams.toString()}`,
			{ headers: { 'User-Agent': WIKIPEDIA_USER_AGENT } }
		);
		if (revRes.ok) {
			const revData = (await revRes.json()) as {
				query?: { pages?: Record<string, { revisions?: Array<{ '*': string }> }> };
			};
			const pages = revData.query?.pages ?? {};
			const firstPage = Object.values(pages)[0];
			const wikitext = firstPage?.revisions?.[0]?.['*'] ?? '';
			if (wikitext) {
				if (/\{\{\s*Infobox\s+(?:person|writer|actor|musical artist|biography)/i.test(wikitext)) {
					return null;
				}
				hasFilmInfobox = /\{\{\s*Infobox\s+(?:film|television film|short film|animated)/i.test(
					wikitext
				);
				const dirRaw = extractInfoboxField(wikitext, ['director']);
				if (dirRaw) {
					const parsed = cleanWikiWikitextValue(dirRaw);
					if (parsed.length > 0) directors = parsed.slice(0, 4);
				}
				const starRaw = extractInfoboxField(wikitext, ['starring']);
				if (starRaw) {
					cast = cleanWikiWikitextValue(starRaw).slice(0, 8);
				}
				const runtimeRaw = extractInfoboxField(wikitext, ['runtime']);
				if (runtimeRaw) {
					runtimeMinutes = parseRuntimeMinutes(runtimeRaw);
				}
				const langRaw = extractInfoboxField(wikitext, ['language']);
				if (langRaw) {
					const langs = cleanWikiWikitextValue(langRaw);
					if (langs[0]) language = langs[0];
				}
			}
		}
	} catch {
		// Ignore wikitext fetch failure; summary still usable
	}

	const yearInDesc =
		parseYearNumber(summary.description) ?? parseYearNumber(summary.extract.slice(0, 140));
	const cleanTitle = (summary.title ?? pageTitle).replace(/\s*\([^)]*film[^)]*\)\s*$/i, '').trim();

	return {
		source: 'Wikipedia',
		title: cleanTitle,
		year: yearInDesc ?? fallbackYear,
		rating: null,
		imdbId: null,
		imdbUrl: null,
		wikiUrl: summary.content_urls?.desktop?.page ?? null,
		runtimeMinutes,
		contentRating: null,
		language,
		synopsis: summary.extract,
		genres: extractGenreKeywordsFromText(summary.extract),
		directors,
		cast,
		posterUrl: summary.originalimage?.source ?? summary.thumbnail?.source ?? null,
		trailerUrl: null,
		hasFilmInfobox
	};
}

export async function lookupWikipedia(
	title: string,
	year: number | null
): Promise<SearchMatchResult[]> {
	const directCandidates: string[] = [];
	if (year) directCandidates.push(`${title} (${year} film)`);
	directCandidates.push(`${title} (film)`);
	directCandidates.push(title);

	const results: Array<SearchMatchResult & { hasFilmInfobox: boolean }> = [];
	const seenUrls = new Set<string>();

	const addResult = (item: (SearchMatchResult & { hasFilmInfobox: boolean }) | null) => {
		if (!item) return;
		const key = item.wikiUrl ?? item.title;
		if (!seenUrls.has(key)) {
			seenUrls.add(key);
			results.push(item);
		}
	};

	for (const pageTitle of directCandidates) {
		try {
			const direct = await fetchWikipediaSummaryByTitle(pageTitle, year);
			addResult(direct);
			if (results.length >= 2) break;
		} catch {
			// Continue trying next direct title
		}
	}

	if (results.length === 0) {
		// Clean dashes/colons so MediaWiki srsearch does not treat " - " as an operator or fail on shorthand
		const cleanSearchBase = title
			.replace(/\s*[-–—:]+\s*/g, ' ')
			.replace(/\s{2,}/g, ' ')
			.trim();
		const searchQueries: string[] = [
			year ? `${cleanSearchBase} ${year} film` : `${cleanSearchBase} film`
		];
		// If title had a separator (e.g. "MI - Ghost Protocol"), also try the subtitle part
		const sepParts = title
			.split(/\s*[-–—:]+\s*/)
			.map((s) => s.trim())
			.filter(Boolean);
		if (sepParts.length > 1) {
			const tail = sepParts.slice(1).join(' ');
			searchQueries.push(year ? `${tail} ${year} film` : `${tail} film`);
		}

		for (const srsearch of searchQueries) {
			try {
				const searchParams = new URLSearchParams({
					action: 'query',
					list: 'search',
					srsearch,
					srlimit: '5',
					format: 'json',
					origin: '*'
				});
				const searchRes = await fetchWithRetry(
					`https://en.wikipedia.org/w/api.php?${searchParams.toString()}`,
					{ headers: { 'User-Agent': WIKIPEDIA_USER_AGENT } }
				);
				if (searchRes.ok) {
					const searchJson = (await searchRes.json()) as {
						query?: { search?: Array<{ title: string }> };
					};
					for (const item of searchJson.query?.search ?? []) {
						const found = await fetchWikipediaSummaryByTitle(item.title, year);
						addResult(found);
						if (results.length >= 4) break;
					}
				}
				if (results.length > 0) break;
			} catch {
				// Continue trying next search query
			}
		}
	}

	if (year) {
		results.sort((a, b) => {
			const scoreA =
				(a.hasFilmInfobox ? 5 : 0) +
				(a.year === year ? 6 : a.year && Math.abs(a.year - year) <= 1 ? 2 : -4);
			const scoreB =
				(b.hasFilmInfobox ? 5 : 0) +
				(b.year === year ? 6 : b.year && Math.abs(b.year - year) <= 1 ? 2 : -4);
			return scoreB - scoreA;
		});
	}

	return results.slice(0, 3).map((r) => {
		const { hasFilmInfobox: _ignored, ...clean } = r;
		void _ignored;
		return clean;
	});
}

export async function lookupItunes(
	title: string,
	year: number | null
): Promise<SearchMatchResult[]> {
	try {
		const term = year ? `${title} ${year}` : title;
		const params = new URLSearchParams({
			term,
			media: 'movie',
			entity: 'movie',
			limit: '6'
		});
		const res = await fetchWithRetry(`https://itunes.apple.com/search?${params.toString()}`);
		if (!res.ok) return [];

		const data = (await res.json()) as {
			results?: Array<{
				trackName?: string;
				artistName?: string;
				releaseDate?: string;
				primaryGenreName?: string;
				longDescription?: string;
				shortDescription?: string;
				artworkUrl100?: string;
				trackTimeMillis?: number;
				contentAdvisoryRating?: string;
				previewUrl?: string;
			}>;
		};

		const mapped: SearchMatchResult[] = (data.results ?? [])
			.filter((item) => Boolean(item.trackName))
			.map((item) => {
				const releaseYear = parseYearNumber(item.releaseDate);
				const highResArt = item.artworkUrl100
					? item.artworkUrl100.replace(/100x100bb/i, '800x800bb')
					: null;
				const runtimeMinutes = item.trackTimeMillis
					? Math.round(item.trackTimeMillis / 60000)
					: null;
				return {
					source: 'iTunes' as const,
					title: item.trackName ?? title,
					year: releaseYear,
					rating: null,
					imdbId: null,
					imdbUrl: null,
					wikiUrl: null,
					runtimeMinutes: runtimeMinutes && runtimeMinutes > 0 ? runtimeMinutes : null,
					contentRating: item.contentAdvisoryRating ?? null,
					language: null,
					synopsis: item.longDescription ?? item.shortDescription ?? null,
					genres: normalizeGenres(item.primaryGenreName),
					directors: item.artistName ? [item.artistName.trim()] : [],
					cast: [],
					posterUrl: highResArt,
					trailerUrl: item.previewUrl ?? null
				};
			});

		// Score best match if year was provided
		if (year) {
			const lowerTitle = title.toLowerCase();
			mapped.sort((a, b) => {
				const scoreA =
					(a.title.toLowerCase() === lowerTitle ? 4 : 0) +
					(a.year === year ? 5 : a.year && Math.abs(a.year - year) <= 1 ? 2 : 0);
				const scoreB =
					(b.title.toLowerCase() === lowerTitle ? 4 : 0) +
					(b.year === year ? 5 : b.year && Math.abs(b.year - year) <= 1 ? 2 : 0);
				return scoreB - scoreA;
			});
		}

		return mapped;
	} catch {
		return [];
	}
}

export async function searchAllProviders(
	title: string,
	year: number | null
): Promise<{ results: SearchMatchResult[]; omdbRateLimited: boolean }> {
	const apiKey = await getEffectiveOmdbApiKey();
	const rateState = await isOmdbRateLimitedToday();

	const [omdbRes, wikiResults, itunesResults] = await Promise.all([
		apiKey && !rateState.limited
			? searchOmdbList(title, year, apiKey)
			: Promise.resolve({ results: [] as SearchMatchResult[], rateLimited: rateState.limited }),
		lookupWikipedia(title, year),
		lookupItunes(title, year)
	]);

	return {
		results: [...omdbRes.results, ...wikiResults, ...itunesResults],
		omdbRateLimited: omdbRes.rateLimited
	};
}

export async function enrichSingleMovie(movieId: string): Promise<{
	ok: boolean;
	omdbRateLimited: boolean;
	rateLimitMessage: string | null;
}> {
	await ensureDatabaseReady();
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) return { ok: false, omdbRateLimited: false, rateLimitMessage: null };

	const searchTitle = movie.parsedTitle || movie.title;
	const searchYear = movie.parsedYear ?? movie.year;
	const apiKey = await getEffectiveOmdbApiKey(movie.profileId);
	const rateState = await isOmdbRateLimitedToday();

	let omdbMatch: SearchMatchResult | null = null;
	let rateLimited = rateState.limited;
	let rateLimitMessage = rateState.message;

	// 1. OMDb API
	if (apiKey && !rateLimited) {
		const omdbRes = await lookupOmdbSingle(searchTitle, searchYear, apiKey);
		omdbMatch = omdbRes.result;
		if (omdbRes.rateLimited) {
			rateLimited = true;
			rateLimitMessage = omdbRes.rateLimitMessage ?? 'OMDb daily limit reached.';
		}
		await sleep(POLITE_DELAY_MS);
	}

	// 2. Wikipedia Lookup (if still missing synopsis, poster without folder.jpg, genres, directors, or cast)
	let wikiMatch: SearchMatchResult | null = null;
	const needsMoreInfo =
		!omdbMatch ||
		!omdbMatch.synopsis ||
		(!movie.hasLocalFolderJpg && !omdbMatch.posterUrl) ||
		omdbMatch.directors.length === 0 ||
		omdbMatch.cast.length === 0;

	if (needsMoreInfo) {
		const wikiResults = await lookupWikipedia(searchTitle, searchYear);
		wikiMatch = wikiResults[0] ?? null;
		await sleep(POLITE_DELAY_MS);
	}

	// 3. iTunes Public Movie Search (for metadata gaps, artwork if needed, directors fallback, and trailer preview!)
	const itunesResults = await lookupItunes(searchTitle, searchYear);
	const itunesMatch: SearchMatchResult | null = itunesResults[0] ?? null;

	// Merge priority: OMDb -> Wikipedia -> iTunes -> Local parsed fallback
	const mergedTitle = omdbMatch?.title ?? wikiMatch?.title ?? itunesMatch?.title ?? movie.title;
	const mergedYear = omdbMatch?.year ?? wikiMatch?.year ?? itunesMatch?.year ?? movie.year;
	const mergedRating = omdbMatch?.rating ?? movie.rating ?? null;
	const mergedImdbId = omdbMatch?.imdbId ?? movie.imdbId ?? null;
	const mergedImdbUrl = omdbMatch?.imdbUrl ?? movie.imdbUrl ?? null;
	const mergedWikiUrl = wikiMatch?.wikiUrl ?? movie.wikiUrl ?? null;
	const mergedRuntime =
		omdbMatch?.runtimeMinutes ??
		wikiMatch?.runtimeMinutes ??
		itunesMatch?.runtimeMinutes ??
		movie.runtimeMinutes;
	const mergedContentRating =
		omdbMatch?.contentRating ?? itunesMatch?.contentRating ?? movie.contentRating;
	const mergedLanguage = omdbMatch?.language ?? wikiMatch?.language ?? movie.language;
	const mergedSynopsis =
		omdbMatch?.synopsis ?? wikiMatch?.synopsis ?? itunesMatch?.synopsis ?? movie.synopsis;

	const mergedGenres = normalizeGenres([
		...(omdbMatch?.genres ?? []),
		...(wikiMatch?.genres ?? []),
		...(itunesMatch?.genres ?? [])
	]);
	const mergedDirectors =
		omdbMatch && omdbMatch.directors.length > 0
			? omdbMatch.directors
			: wikiMatch && wikiMatch.directors.length > 0
				? wikiMatch.directors
				: (itunesMatch?.directors ?? []);
	const mergedCast =
		omdbMatch && omdbMatch.cast.length > 0 ? omdbMatch.cast : (wikiMatch?.cast ?? []);
	const mergedTrailerUrl = itunesMatch?.trailerUrl ?? movie.trailerUrl ?? null;

	const sourceBadge = omdbMatch
		? 'OMDb'
		: wikiMatch
			? 'Wikipedia'
			: itunesMatch
				? 'iTunes'
				: 'Local';

	// Offline Image Caching (ONLY when local folder.jpg is absent)
	let cachedPosterFile = movie.cachedPosterFile;
	let posterSourceUrl = movie.posterSourceUrl;
	if (!movie.hasLocalFolderJpg && !cachedPosterFile) {
		const candidatePosterUrl =
			omdbMatch?.posterUrl ?? wikiMatch?.posterUrl ?? itunesMatch?.posterUrl ?? null;
		if (candidatePosterUrl) {
			const saved = await downloadAndCacheImage(candidatePosterUrl, movie.id, 'poster');
			if (saved) {
				cachedPosterFile = saved;
				posterSourceUrl = candidatePosterUrl;
			}
		}
	}

	const enrichmentState =
		rateLimited && mergedRating === null
			? 'omdb_pending'
			: omdbMatch || wikiMatch || itunesMatch
				? 'done'
				: 'done';

	await db
		.update(movies)
		.set({
			title: mergedTitle,
			year: mergedYear,
			rating: mergedRating,
			imdbId: mergedImdbId,
			imdbUrl: mergedImdbUrl,
			wikiUrl: mergedWikiUrl,
			runtimeMinutes: mergedRuntime,
			contentRating: mergedContentRating,
			language: mergedLanguage,
			synopsis: mergedSynopsis,
			genresJson: JSON.stringify(mergedGenres),
			directorsJson: JSON.stringify(mergedDirectors),
			castJson: JSON.stringify(mergedCast),
			sourceBadge,
			cachedPosterFile,
			posterSourceUrl,
			trailerUrl: mergedTrailerUrl,
			enrichmentState,
			enrichmentError: rateLimited ? rateLimitMessage : null,
			updatedAt: Date.now()
		})
		.where(eq(movies.id, movieId));

	return {
		ok: true,
		omdbRateLimited: rateLimited,
		rateLimitMessage
	};
}

/**
 * Fetches missing IMDb ratings specifically (using OMDb) for movies with null rating.
 */
function parseJsonStringArray(raw: string | null | undefined): string[] {
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

export async function fetchMissingOmdbRatingsForMovie(movieId: string): Promise<{
	updated: boolean;
	rateLimited: boolean;
	message: string | null;
}> {
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) return { updated: false, rateLimited: false, message: null };

	const apiKey = await getEffectiveOmdbApiKey(movie.profileId);
	if (!apiKey) {
		return { updated: false, rateLimited: false, message: 'OMDb API key is not configured.' };
	}
	const rateState = await isOmdbRateLimitedToday();
	if (rateState.limited) {
		return { updated: false, rateLimited: true, message: rateState.message };
	}

	const res = await lookupOmdbSingle(
		movie.title || movie.parsedTitle,
		movie.year ?? movie.parsedYear,
		apiKey
	);
	if (res.rateLimited) {
		return { updated: false, rateLimited: true, message: res.rateLimitMessage ?? null };
	}

	if (!res.result) {
		return { updated: false, rateLimited: false, message: null };
	}

	const existingGenres = parseJsonStringArray(movie.genresJson);
	const existingDirectors = parseJsonStringArray(movie.directorsJson);
	const existingCast = parseJsonStringArray(movie.castJson);

	let cachedPosterFile = movie.cachedPosterFile;
	let posterSourceUrl = movie.posterSourceUrl;
	if (!movie.hasLocalFolderJpg && !cachedPosterFile && res.result.posterUrl) {
		const saved = await downloadAndCacheImage(res.result.posterUrl, movie.id, 'poster');
		if (saved) {
			cachedPosterFile = saved;
			posterSourceUrl = res.result.posterUrl;
		}
	}

	await db
		.update(movies)
		.set({
			rating: res.result.rating ?? movie.rating,
			imdbId: res.result.imdbId ?? movie.imdbId,
			imdbUrl: res.result.imdbUrl ?? movie.imdbUrl,
			runtimeMinutes: movie.runtimeMinutes ?? res.result.runtimeMinutes,
			contentRating: movie.contentRating ?? res.result.contentRating,
			language: movie.language ?? res.result.language,
			synopsis: movie.synopsis ?? res.result.synopsis,
			genresJson: JSON.stringify(existingGenres.length > 0 ? existingGenres : res.result.genres),
			directorsJson: JSON.stringify(
				existingDirectors.length > 0 ? existingDirectors : res.result.directors
			),
			castJson: JSON.stringify(existingCast.length > 0 ? existingCast : res.result.cast),
			cachedPosterFile,
			posterSourceUrl,
			sourceBadge: res.result.rating !== null ? 'OMDb' : movie.sourceBadge,
			enrichmentState: 'done',
			enrichmentError: null,
			updatedAt: Date.now()
		})
		.where(eq(movies.id, movieId));

	await sleep(POLITE_DELAY_MS);
	return { updated: res.result.rating !== null, rateLimited: false, message: null };
}
