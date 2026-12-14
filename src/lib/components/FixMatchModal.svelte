<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Film from 'lucide-svelte/icons/film';
	import Loader2 from 'lucide-svelte/icons/loader-circle';
	import Search from 'lucide-svelte/icons/search';
	import Star from 'lucide-svelte/icons/star';
	import X from 'lucide-svelte/icons/x';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import type { MovieDto, SearchMatchResult } from '#lib/shared/types';
	import { truncateSynopsis } from '#lib/shared/types';

	let {
		open,
		movie,
		onClose,
		onUpdated
	}: {
		open: boolean;
		movie: MovieDto | null;
		onClose: () => void;
		onUpdated: (updated: MovieDto) => void;
	} = $props();

	let activeTab = $state<'search' | 'manual'>('search');

	// Search & Link state
	let searchTitle = $state('');
	let searchYear = $state<string | number | null>('');
	let searching = $state(false);
	let searchResults = $state<SearchMatchResult[]>([]);
	let searchError = $state<string | null>(null);
	let omdbRateLimited = $state(false);
	let saving = $state(false);
	let saveError = $state<string | null>(null);

	// Manual Edit state
	let editTitle = $state('');
	let editYear = $state<string | number | null>('');
	let editRating = $state<string | number | null>('');
	let editRuntime = $state<string | number | null>('');

	function toTrimmedStr(value: string | number | null | undefined): string {
		if (value === null || value === undefined) return '';
		return String(value).trim();
	}
	let editContentRating = $state('');
	let editLanguage = $state('');
	let editGenres = $state('');
	let editDirectors = $state('');
	let editCast = $state('');
	let editImdbId = $state('');
	let editImdbUrl = $state('');
	let editWikiUrl = $state('');
	let editTrailerUrl = $state('');
	let editPosterUrl = $state('');
	let editBackdropUrl = $state('');
	let editSynopsis = $state('');
	let preferLocalFolderJpg = $state(false);

	$effect(() => {
		if (open && movie) {
			activeTab = 'search';
			searchTitle = movie.parsedTitle || movie.title;
			searchYear = movie.parsedYear
				? String(movie.parsedYear)
				: movie.year
					? String(movie.year)
					: '';
			searchResults = [];
			searchError = null;
			saveError = null;

			editTitle = movie.title;
			editYear = movie.year ? String(movie.year) : '';
			editRating = movie.rating !== null ? String(movie.rating) : '';
			editRuntime = movie.runtimeMinutes ? String(movie.runtimeMinutes) : '';
			editContentRating = movie.contentRating ?? '';
			editLanguage = movie.language ?? '';
			editGenres = movie.genres.join(', ');
			editDirectors = movie.directors.join(', ');
			editCast = movie.cast.join(', ');
			editImdbId = movie.imdbId ?? '';
			editImdbUrl = movie.imdbUrl ?? '';
			editWikiUrl = movie.wikiUrl ?? '';
			editTrailerUrl = movie.trailerUrl ?? '';
			editPosterUrl = '';
			editBackdropUrl = '';
			editSynopsis = movie.synopsis ?? '';
			preferLocalFolderJpg = movie.hasLocalFolderJpg;
		}
	});

	let externalImdbSearchUrl = $derived.by(() => {
		const yr = toTrimmedStr(searchYear);
		const title = searchTitle.trim();
		return `https://www.imdb.com/find/?q=${encodeURIComponent(yr ? `${title} ${yr}` : title)}`;
	});

	async function runSearch(e?: Event) {
		e?.preventDefault();
		if (!searchTitle.trim()) return;
		searching = true;
		searchError = null;
		try {
			const params = new SvelteURLSearchParams({ title: searchTitle.trim() });
			const yearStr = toTrimmedStr(searchYear);
			if (yearStr) params.set('year', yearStr);
			const res = await fetch(`/api/admin/search-metadata?${params.toString()}`);
			if (!res.ok) {
				throw new Error('Metadata search failed.');
			}
			const data = (await res.json()) as {
				results: SearchMatchResult[];
				omdbRateLimited: boolean;
			};
			searchResults = data.results;
			omdbRateLimited = data.omdbRateLimited;
			if (data.results.length === 0) {
				searchError = 'No matches found across OMDb, Wikipedia, or iTunes.';
			}
		} catch (err) {
			searchError = err instanceof Error ? err.message : 'Search failed.';
		} finally {
			searching = false;
		}
	}

	async function linkMatch(match: SearchMatchResult) {
		if (!movie || saving) return;
		saving = true;
		try {
			const res = await fetch(`/api/admin/movies/${movie.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ linkMatch: match })
			});
			if (res.ok) {
				const data = (await res.json()) as { movie: MovieDto };
				onUpdated(data.movie);
				onClose();
			}
		} finally {
			saving = false;
		}
	}

	async function saveManualEdit(e: Event) {
		e.preventDefault();
		if (!movie || saving) return;
		saving = true;
		saveError = null;
		try {
			const yearStr = toTrimmedStr(editYear);
			const ratingStr = toTrimmedStr(editRating);
			const runtimeStr = toTrimmedStr(editRuntime);
			const parsedYear = yearStr ? Number.parseInt(yearStr, 10) : null;
			const parsedRating = ratingStr ? Number.parseFloat(ratingStr) : null;
			const parsedRuntime = runtimeStr ? Number.parseInt(runtimeStr, 10) : null;

			const res = await fetch(`/api/admin/movies/${movie.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					manualEdit: {
						title: editTitle.trim() || movie.title,
						year: parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null,
						rating: parsedRating !== null && Number.isFinite(parsedRating) ? parsedRating : null,
						runtimeMinutes:
							parsedRuntime !== null && Number.isFinite(parsedRuntime) ? parsedRuntime : null,
						contentRating: editContentRating.trim() || null,
						language: editLanguage.trim() || null,
						genres: editGenres,
						directors: editDirectors,
						cast: editCast,
						imdbId: editImdbId.trim() || null,
						imdbUrl: editImdbUrl.trim() || null,
						wikiUrl: editWikiUrl.trim() || null,
						trailerUrl: editTrailerUrl.trim() || null,
						posterUrl: editPosterUrl.trim() || null,
						backdropUrl: editBackdropUrl.trim() || null,
						synopsis: editSynopsis.trim() || null,
						preferLocalFolderJpg
					}
				})
			});
			if (res.ok) {
				const data = (await res.json()) as { movie: MovieDto };
				onUpdated(data.movie);
				onClose();
			} else {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				saveError = err.message ?? 'Could not save metadata.';
			}
		} catch (err) {
			saveError = err instanceof Error ? err.message : 'Save failed.';
		} finally {
			saving = false;
		}
	}
</script>

{#if open && movie}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Fix Match & Edit Metadata"
	>
		<div
			class="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
		>
			<!-- Header -->
			<div
				class="flex items-center justify-between border-b border-lt-border px-4 py-3.5 dark:border-dk-border"
			>
				<div class="flex min-w-0 items-center gap-2">
					<button
						type="button"
						onclick={onClose}
						aria-label="Back"
						class="rounded-lg p-1.5 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
					>
						<ArrowLeft class="h-5 w-5" />
					</button>
					<div class="min-w-0">
						<h3 class="truncate text-base font-semibold text-lt-text dark:text-dk-text">
							Fix Match &amp; Edit Metadata
						</h3>
						<p class="truncate text-xs text-lt-muted dark:text-dk-muted">
							Original: {movie.originalTitle}
						</p>
					</div>
				</div>
				<button
					type="button"
					onclick={onClose}
					aria-label="Close"
					class="rounded-lg p-1.5 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
				>
					<X class="h-5 w-5" />
				</button>
			</div>

			<!-- Tabs -->
			<div
				class="flex items-center gap-2 border-b border-lt-border px-4 py-2.5 dark:border-dk-border"
			>
				<button
					type="button"
					onclick={() => (activeTab = 'search')}
					class="rounded-xl px-4 py-1.5 text-xs font-semibold transition {activeTab === 'search'
						? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
						: 'bg-lt-bg text-lt-text-secondary hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border'}"
				>
					Search &amp; Link
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'manual')}
					class="rounded-xl px-4 py-1.5 text-xs font-semibold transition {activeTab === 'manual'
						? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
						: 'bg-lt-bg text-lt-text-secondary hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border'}"
				>
					Manual Edit
				</button>
			</div>

			<!-- Body -->
			<div class="flex-1 overflow-y-auto p-4 sm:p-5">
				{#if activeTab === 'search'}
					<form onsubmit={runSearch} class="space-y-3">
						<div class="flex flex-col gap-2 sm:flex-row">
							<input
								type="text"
								bind:value={searchTitle}
								placeholder="Movie title..."
								class="flex-1 rounded-xl border border-lt-border bg-lt-inset px-3.5 py-2 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent"
							/>
							<input
								type="number"
								bind:value={searchYear}
								placeholder="Year (opt)"
								class="w-full rounded-xl border border-lt-border bg-lt-inset px-3.5 py-2 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none sm:w-28 dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent"
							/>
							<button
								type="submit"
								disabled={searching}
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-accent px-4 py-2 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								{#if searching}
									<Loader2 class="h-4 w-4 animate-spin" />
								{:else}
									<Search class="h-4 w-4" />
								{/if}
								Search
							</button>
						</div>

						<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
							<span class="text-lt-muted dark:text-dk-muted">
								Searches OMDb (if configured), Wikipedia, and iTunes.
							</span>
							<a
								href={externalImdbSearchUrl}
								target="_blank"
								rel="external noopener noreferrer"
								class="inline-flex items-center gap-1 font-medium text-lt-accent-hover hover:underline dark:text-dk-accent-soft-fg"
							>
								Search on IMDb
								<ExternalLink class="h-3 w-3" />
							</a>
						</div>
					</form>

					{#if omdbRateLimited}
						<div
							class="mt-3 rounded-xl border border-lt-accent/30 bg-lt-accent-soft/45 p-3 text-xs text-lt-accent-soft-fg dark:border-dk-accent/30 dark:text-dk-accent-soft-fg"
						>
							OMDb daily limit reached for today — showing Wikipedia and iTunes results.
						</div>
					{/if}

					{#if searchError}
						<p class="mt-6 text-center text-sm text-lt-muted dark:text-dk-muted">{searchError}</p>
					{/if}

					<div class="mt-4 space-y-3">
						{#each searchResults as item, idx (`${item.source}-${item.title}-${item.year ?? 'x'}-${idx}`)}
							<div
								class="flex flex-col gap-4 rounded-xl border border-lt-border bg-lt-inset p-3.5 sm:flex-row dark:border-dk-border dark:bg-dk-bg/70"
							>
								<div
									class="poster-aspect w-20 shrink-0 overflow-hidden rounded-lg bg-lt-bg dark:bg-dk-elevated"
								>
									{#if item.posterUrl}
										<img src={item.posterUrl} alt={item.title} class="h-full w-full object-cover" />
									{:else}
										<div
											class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
										>
											<Film class="h-6 w-6" />
										</div>
									{/if}
								</div>

								<div class="flex-1 space-y-1.5">
									<div class="flex flex-wrap items-center gap-2">
										<span
											class="rounded bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-900 dark:text-sky-300"
										>
											{item.source}
										</span>
										<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
											{item.title}
											{#if item.year}
												<span class="font-normal text-lt-muted dark:text-dk-muted">
													({item.year})
												</span>
											{/if}
										</h4>
										{#if item.rating !== null}
											<span
												class="inline-flex items-center gap-1 text-xs font-medium text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
											>
												<Star
													class="h-3 w-3 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
												/>
												{item.rating.toFixed(1)}
											</span>
										{/if}
									</div>

									{#if item.genres.length > 0}
										<p class="text-xs text-lt-muted dark:text-dk-muted">
											{item.genres.join(', ')}
										</p>
									{/if}
									{#if item.directors.length > 0}
										<p class="text-xs text-lt-muted dark:text-dk-muted">
											Dir: {item.directors.join(', ')}
										</p>
									{/if}
									{#if item.synopsis}
										<p class="line-clamp-2 text-xs text-lt-text-secondary dark:text-dk-text">
											{truncateSynopsis(item.synopsis, 140)}
										</p>
									{/if}
								</div>

								<div class="flex shrink-0 items-center justify-end">
									<button
										type="button"
										disabled={saving}
										onclick={() => linkMatch(item)}
										class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent px-3.5 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
									>
										<Check class="h-3.5 w-3.5" />
										Link Match
									</button>
								</div>
							</div>
						{/each}
					</div>
				{:else}
					<form onsubmit={saveManualEdit} class="space-y-4">
						{#if saveError}
							<p
								class="rounded-xl border border-rose-600/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
							>
								{saveError}
							</p>
						{/if}
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<label class="block space-y-1 sm:col-span-2">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Title
								</span>
								<input
									type="text"
									required
									bind:value={editTitle}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Release Year
								</span>
								<input
									type="number"
									bind:value={editYear}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									IMDb / Numeric Rating
								</span>
								<input
									type="number"
									step="0.1"
									min="0"
									max="10"
									bind:value={editRating}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Runtime (minutes)
								</span>
								<input
									type="number"
									bind:value={editRuntime}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Language
								</span>
								<input
									type="text"
									bind:value={editLanguage}
									placeholder="English"
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Content Rating
								</span>
								<input
									type="text"
									bind:value={editContentRating}
									placeholder="PG-13"
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									IMDb ID
								</span>
								<input
									type="text"
									bind:value={editImdbId}
									placeholder="tt0133093"
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1 sm:col-span-2">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Genres (comma-separated, auto-normalized)
								</span>
								<input
									type="text"
									bind:value={editGenres}
									placeholder="Action, Sci-Fi"
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1 sm:col-span-2">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Directors (comma-separated)
								</span>
								<input
									type="text"
									bind:value={editDirectors}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1 sm:col-span-2">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Cast (comma-separated)
								</span>
								<input
									type="text"
									bind:value={editCast}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									IMDb URL
								</span>
								<input
									type="url"
									bind:value={editImdbUrl}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Trailer Preview URL
								</span>
								<input
									type="url"
									bind:value={editTrailerUrl}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Download &amp; Cache New Poster URL
								</span>
								<input
									type="url"
									bind:value={editPosterUrl}
									placeholder="https://..."
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Download &amp; Cache New Backdrop URL
								</span>
								<input
									type="url"
									bind:value={editBackdropUrl}
									placeholder="https://..."
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								/>
							</label>

							<label class="block space-y-1 sm:col-span-2">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Synopsis
								</span>
								<textarea
									rows="3"
									bind:value={editSynopsis}
									class="w-full rounded-xl border border-lt-border bg-lt-inset px-3 py-2 text-sm text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:focus:border-dk-accent"
								></textarea>
							</label>
						</div>

						<div class="flex justify-end gap-2 pt-2">
							<button
								type="button"
								onclick={onClose}
								class="rounded-xl bg-lt-bg px-4 py-2 text-sm font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
							>
								Cancel
							</button>
							<button
								type="submit"
								disabled={saving}
								class="inline-flex items-center gap-2 rounded-xl bg-lt-accent px-5 py-2 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								<Check class="h-4 w-4" />
								Save Metadata
							</button>
						</div>
					</form>
				{/if}
			</div>
		</div>
	</div>
{/if}
