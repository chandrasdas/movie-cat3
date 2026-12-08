const GENRE_SYNONYMS: Record<string, string> = {
	anime: 'Animation',
	animated: 'Animation',
	'animated film': 'Animation',
	cartoon: 'Animation',
	cartoons: 'Animation',
	'science fiction': 'Sci-Fi',
	'sci fi': 'Sci-Fi',
	scifi: 'Sci-Fi',
	'sci-fi': 'Sci-Fi',
	sf: 'Sci-Fi',
	suspense: 'Thriller',
	thrillers: 'Thriller',
	comedies: 'Comedy',
	dramas: 'Drama',
	documentaries: 'Documentary',
	docuseries: 'Documentary',
	biographical: 'Biography',
	biopic: 'Biography',
	historical: 'History',
	romantic: 'Romance',
	musicals: 'Musical',
	westerns: 'Western',
	kids: 'Family',
	children: 'Family',
	"children's": 'Family',
	crimes: 'Crime',
	mysteries: 'Mystery',
	horrors: 'Horror',
	adventures: 'Adventure',
	actions: 'Action',
	fantasies: 'Fantasy',
	sports: 'Sport',
	wars: 'War',
	'film noir': 'Film-Noir',
	'film-noir': 'Film-Noir',
	noir: 'Film-Noir'
};

function toTitleCase(value: string): string {
	return value
		.split(' ')
		.filter(Boolean)
		.map((word) => {
			if (word.toLowerCase() === 'sci-fi') return 'Sci-Fi';
			if (word.toLowerCase() === 'film-noir') return 'Film-Noir';
			return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
		})
		.join(' ');
}

/**
 * Splits combined genres (on &, /, ,, or "and") and maps synonyms to canonical names.
 */
export function normalizeGenres(rawInput: string | string[] | null | undefined): string[] {
	if (!rawInput) return [];

	const rawList = Array.isArray(rawInput) ? rawInput : [rawInput];
	const result: string[] = [];
	const seen = new Set<string>();

	for (const entry of rawList) {
		if (!entry || typeof entry !== 'string') continue;

		// Split on &, /, ,, ; or standalone "and"
		const parts = entry
			.split(/\s*(?:&|\/|,|;|\band\b)\s*/i)
			.map((p) => p.trim())
			.filter(Boolean);

		for (let part of parts) {
			// Strip trailing words like "film" or "movie" when preceded by a genre
			part = part.replace(/\s+(?:films?|movies?)$/i, '').trim();
			if (!part || part.toLowerCase() === 'n/a') continue;

			const lower = part.toLowerCase().replace(/\s+/g, ' ');
			const canonical = GENRE_SYNONYMS[lower] ?? toTitleCase(lower);

			if (canonical && !seen.has(canonical.toLowerCase())) {
				seen.add(canonical.toLowerCase());
				result.push(canonical);
			}
		}
	}

	return result;
}
