<script lang="ts">
	import AlertTriangle from 'lucide-svelte/icons/triangle-alert';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import Check from 'lucide-svelte/icons/check';
	import CheckCircle2 from 'lucide-svelte/icons/circle-check';
	import Clock from 'lucide-svelte/icons/clock';
	import Copy from 'lucide-svelte/icons/copy';
	import Download from 'lucide-svelte/icons/download';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Film from 'lucide-svelte/icons/film';
	import Folder from 'lucide-svelte/icons/folder';
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import Globe from 'lucide-svelte/icons/globe';
	import HardDrive from 'lucide-svelte/icons/hard-drive';
	import Loader2 from 'lucide-svelte/icons/loader-circle';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Play from 'lucide-svelte/icons/play';
	import Star from 'lucide-svelte/icons/star';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import ZoomIn from 'lucide-svelte/icons/zoom-in';
	import type { MovieDto, MovieFileDto } from '#lib/shared/types';
	import { formatBytes, formatRuntime, truncateSynopsis } from '#lib/shared/types';

	interface BrowseDirWithFiles {
		currentPath: string | null;
		parentPath: string | null;
		drives: Array<{ name: string; path: string }>;
		directories: Array<{ name: string; path: string }>;
		videoFiles?: Array<{ name: string; path: string; extension: string; sizeBytes: number }>;
	}

	let {
		open,
		movie,
		isHost,
		onClose,
		onPlayFile,
		onFilterByDirector,
		onFilterByCast,
		onOpenEdit,
		onToggleWatched,
		onDeleteMovie,
		onMovieUpdated
	}: {
		open: boolean;
		movie: MovieDto | null;
		isHost: boolean;
		onClose: () => void;
		onPlayFile: (movie: MovieDto, file: MovieFileDto) => void;
		onFilterByDirector: (name: string) => void;
		onFilterByCast: (name: string) => void;
		onOpenEdit: (movie: MovieDto) => void;
		onToggleWatched: (movie: MovieDto) => Promise<void>;
		onDeleteMovie: (movie: MovieDto) => Promise<void>;
		onMovieUpdated: (updated: MovieDto) => Promise<void>;
	} = $props();

	let togglingWatched = $state(false);
	let confirmDelete = $state(false);
	let deletingMovie = $state(false);
	let deleteError = $state<string | null>(null);

	let showRelocateBrowser = $state(false);
	let browseLoading = $state(false);
	let relocating = $state(false);
	let pickingNative = $state(false);
	let relocatePathInput = $state('');
	let relocateError = $state<string | null>(null);
	let relocateSuccess = $state<string | null>(null);
	let browseData = $state<BrowseDirWithFiles | null>(null);

	async function loadBrowsePath(targetPath?: string) {
		browseLoading = true;
		relocateError = null;
		try {
			const url = targetPath
				? `/api/admin/browse?includeFiles=1&path=${encodeURIComponent(targetPath)}`
				: '/api/admin/browse?includeFiles=1';
			const res = await fetch(url);
			if (!res.ok) {
				if (targetPath) {
					const fallbackRes = await fetch('/api/admin/browse?includeFiles=1');
					if (fallbackRes.ok) {
						browseData = (await fallbackRes.json()) as BrowseDirWithFiles;
						showRelocateBrowser = true;
						return;
					}
				}
				throw new Error('Unable to browse folder.');
			}
			browseData = (await res.json()) as BrowseDirWithFiles;
			showRelocateBrowser = true;
		} catch (err) {
			relocateError = err instanceof Error ? err.message : 'Browse failed.';
		} finally {
			browseLoading = false;
		}
	}

	async function openRelocateBrowser() {
		relocateSuccess = null;
		relocateError = null;
		if (showRelocateBrowser) {
			showRelocateBrowser = false;
			return;
		}
		relocatePathInput = movie?.localFolderPath ?? '';
		await loadBrowsePath(movie?.localFolderPath ?? undefined);
	}

	async function relocateToPath(targetPath: string) {
		if (!movie || !isHost || relocating) return;
		const trimmed = targetPath.trim();
		if (!trimmed) return;
		relocating = true;
		relocateError = null;
		relocateSuccess = null;
		try {
			const res = await fetch(`/api/admin/movies/${movie.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ relocatePath: trimmed })
			});
			const data = (await res.json().catch(() => ({}))) as {
				movie?: MovieDto;
				message?: string;
			};
			if (!res.ok || !data.movie) {
				throw new Error(data.message ?? 'Could not link video location.');
			}
			await onMovieUpdated(data.movie);
			showRelocateBrowser = false;
			relocateSuccess = 'Movie video location updated.';
			setTimeout(() => (relocateSuccess = null), 3500);
		} catch (err) {
			relocateError = err instanceof Error ? err.message : 'Relocate failed.';
		} finally {
			relocating = false;
		}
	}

	async function pickNativeRelocateFolder() {
		if (!isHost || pickingNative) return;
		pickingNative = true;
		relocateError = null;
		try {
			const res = await fetch('/api/admin/native-picker', { method: 'POST' });
			if (res.ok) {
				const data = (await res.json()) as { path: string | null };
				if (data.path) {
					relocatePathInput = data.path;
					await loadBrowsePath(data.path);
				}
			}
		} catch {
			relocateError = 'Native folder picker unavailable.';
		} finally {
			pickingNative = false;
		}
	}

	async function handleToggleWatched() {
		if (!movie || !isHost || togglingWatched) return;
		togglingWatched = true;
		try {
			await onToggleWatched(movie);
		} finally {
			togglingWatched = false;
		}
	}

	async function handleDeleteMovie() {
		if (!movie || !isHost || deletingMovie) return;
		deletingMovie = true;
		deleteError = null;
		try {
			await onDeleteMovie(movie);
			confirmDelete = false;
		} catch (err) {
			deleteError = err instanceof Error ? err.message : 'Could not delete movie entry.';
		} finally {
			deletingMovie = false;
		}
	}

	let copiedPath = $state(false);
	let revealMessage = $state<string | null>(null);
	let revealIsError = $state(false);
	let synopsisExpanded = $state(false);
	let posterExpanded = $state(false);
	let detailBodyEl = $state<HTMLDivElement | null>(null);
	let savedDetailScrollTop = 0;
	let clientPlatform = $state<'android' | 'windows' | 'other'>('other');

	$effect(() => {
		if (typeof navigator === 'undefined') return;
		const ua = navigator.userAgent.toLowerCase();
		if (ua.includes('android')) {
			clientPlatform = 'android';
		} else if (ua.includes('windows')) {
			clientPlatform = 'windows';
		} else {
			clientPlatform = 'other';
		}
	});

	function openPosterLightbox() {
		savedDetailScrollTop = detailBodyEl?.scrollTop ?? 0;
		posterExpanded = true;
	}

	function closePosterLightbox() {
		posterExpanded = false;
		if (typeof window !== 'undefined') {
			window.requestAnimationFrame(() => {
				if (detailBodyEl) detailBodyEl.scrollTop = savedDetailScrollTop;
			});
		}
	}

	$effect(() => {
		if (!open) {
			posterExpanded = false;
			confirmDelete = false;
			deleteError = null;
			showRelocateBrowser = false;
			relocateError = null;
			relocateSuccess = null;
			return;
		}
		if (movie?.id) {
			synopsisExpanded = false;
			posterExpanded = false;
			confirmDelete = false;
			deleteError = null;
			showRelocateBrowser = false;
			relocateError = null;
			relocateSuccess = null;
		}
	});

	$effect(() => {
		if (!open || !movie || typeof document === 'undefined' || typeof window === 'undefined') return;
		const html = document.documentElement;
		const body = document.body;
		const prevHtmlOverflow = html.style.overflow;
		const prevBodyOverflow = body.style.overflow;
		const prevBodyPaddingRight = body.style.paddingRight;

		const scrollbarWidth = window.innerWidth - html.clientWidth;
		html.style.overflow = 'hidden';
		body.style.overflow = 'hidden';
		if (scrollbarWidth > 0) {
			body.style.paddingRight = `${scrollbarWidth}px`;
		}

		return () => {
			html.style.overflow = prevHtmlOverflow;
			body.style.overflow = prevBodyOverflow;
			body.style.paddingRight = prevBodyPaddingRight;
		};
	});

	$effect(() => {
		if (!posterExpanded || typeof window === 'undefined') return;
		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				closePosterLightbox();
			}
		}
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	});

	let imdbLink = $derived.by(() => {
		if (!movie) return '#';
		if (movie.imdbUrl) return movie.imdbUrl;
		if (movie.imdbId) return `https://www.imdb.com/title/${movie.imdbId}/`;
		const query = movie.year ? `${movie.title} ${movie.year}` : movie.title;
		return `https://www.imdb.com/find/?q=${encodeURIComponent(query)}`;
	});

	let wikiLink = $derived.by(() => {
		if (!movie) return '#';
		if (movie.wikiUrl) return movie.wikiUrl;
		const query = movie.year ? `${movie.title} ${movie.year} film` : `${movie.title} film`;
		return `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(query)}`;
	});

	let letterboxdLink = $derived.by(() => {
		if (!movie) return '#';
		return `https://letterboxd.com/search/${encodeURIComponent(movie.title)}/`;
	});

	async function copyLocalPath() {
		if (!movie?.localFolderPath) return;
		try {
			await navigator.clipboard.writeText(movie.localFolderPath);
			copiedPath = true;
			setTimeout(() => (copiedPath = false), 2000);
		} catch {
			// Ignore
		}
	}

	async function revealInExplorer() {
		if (!movie) return;
		revealMessage = null;
		revealIsError = false;
		try {
			const res = await fetch(`/api/admin/movies/${movie.id}/reveal`, { method: 'POST' });
			if (res.ok) {
				revealMessage = 'Opened in File Explorer';
				setTimeout(() => (revealMessage = null), 2500);
			} else {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				revealIsError = true;
				revealMessage = err.message ?? 'Could not open File Explorer';
				setTimeout(() => (revealMessage = null), 4000);
			}
		} catch {
			revealIsError = true;
			revealMessage = 'Failed to reach host server';
			setTimeout(() => (revealMessage = null), 4000);
		}
	}

	async function openWithHostSystem(movieId: string, fileId: string) {
		try {
			await fetch(`/api/admin/movies/${movieId}/open-with`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ fileId })
			});
		} catch {
			// Ignore transient error
		}
	}

	function buildAndroidIntent(movieId: string, fileId: string, pkg?: string): string {
		if (typeof window === 'undefined') return '#';
		const fullUrl = `${window.location.origin}/api/stream/${movieId}/${fileId}`;
		const withoutScheme = fullUrl.replace(/^https?:\/\//i, '');
		const scheme = fullUrl.startsWith('https') ? 'https' : 'http';
		const pkgPart = pkg ? `package=${pkg};` : 'action=android.intent.action.VIEW;';
		return `intent://${withoutScheme}#Intent;scheme=${scheme};${pkgPart}type=video/*;end`;
	}
</script>

{#if open && movie}
	<div
		class="fixed inset-0 z-40 flex items-end justify-center overscroll-contain sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-label="{movie.title} details"
	>
		<button
			type="button"
			tabindex="-1"
			aria-label="Close movie details"
			onclick={onClose}
			class="fixed inset-0 cursor-default touch-none overscroll-contain bg-stone-950/45 backdrop-blur-sm dark:bg-black/75"
		></button>
		<div
			class="relative z-10 flex h-full w-full max-w-4xl flex-col overflow-hidden overscroll-contain bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
		>
			<!-- Top Navigation Bar -->
			<div
				class="flex items-center justify-between border-b border-lt-border bg-lt-surface px-4 py-3 dark:border-dk-border dark:bg-dk-surface"
			>
				<button
					type="button"
					onclick={onClose}
					class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-sm font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
				>
					<ArrowLeft class="h-4 w-4" />
					Back
				</button>

				<div class="flex items-center gap-2">
					{#if isHost}
						<button
							type="button"
							disabled={togglingWatched}
							onclick={handleToggleWatched}
							aria-pressed={movie.watched}
							title={movie.watched ? 'Click to mark as unwatched' : 'Click to mark as watched'}
							class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ring-1 transition disabled:opacity-50 {movie.watched
								? 'bg-emerald-500/15 text-emerald-900 ring-emerald-600/35 hover:bg-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/40'
								: 'bg-lt-bg text-lt-text ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border'}"
						>
							{#if movie.watched}
								<CheckCircle2 class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
								Watched
							{:else}
								<EyeOff class="h-3.5 w-3.5 text-lt-muted dark:text-dk-muted" />
								Unwatched
							{/if}
						</button>
						<button
							type="button"
							onclick={() => onOpenEdit(movie)}
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent-soft px-3 py-1.5 text-xs font-semibold text-lt-accent-soft-fg ring-1 ring-lt-accent/30 hover:bg-lt-accent-soft dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-border dark:hover:bg-dk-elevated"
						>
							<Pencil class="h-3.5 w-3.5" />
							Edit / Fix Match
						</button>
					{:else}
						<span
							class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ring-1 {movie.watched
								? 'bg-emerald-500/15 text-emerald-900 ring-emerald-600/35 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/40'
								: 'bg-lt-bg text-lt-muted ring-lt-border dark:bg-dk-elevated dark:text-dk-muted dark:ring-dk-border'}"
						>
							{#if movie.watched}
								<CheckCircle2 class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
								Watched
							{:else}
								<EyeOff class="h-3.5 w-3.5" />
								Unwatched
							{/if}
						</span>
					{/if}
					<button
						type="button"
						onclick={onClose}
						aria-label="Close"
						class="rounded-lg p-1.5 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
					>
						<X class="h-5 w-5" />
					</button>
				</div>
			</div>

			<!-- Scrollable Body -->
			<div
				bind:this={detailBodyEl}
				class="scrollbar-hover-minimal flex-1 overscroll-contain {posterExpanded
					? 'overflow-hidden'
					: 'overflow-y-auto'}"
			>
				<!-- Backdrop Banner -->
				<div class="relative overflow-hidden bg-lt-bg px-5 py-6 sm:px-8 sm:py-8 dark:bg-dk-bg">
					{#if movie.backdropUrl || movie.posterUrl}
						<img
							src={movie.backdropUrl ?? movie.posterUrl}
							alt=""
							aria-hidden="true"
							class="hero-backdrop-blur pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30 dark:opacity-35"
						/>
					{/if}
					<div
						class="pointer-events-none absolute inset-0 bg-linear-to-t from-lt-surface via-lt-surface/80 to-lt-bg/50 dark:from-dk-surface dark:via-dk-surface/80 dark:to-dk-bg/60"
					></div>

					<div class="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end">
						<!-- Poster -->
						{#if movie.posterUrl}
							<button
								type="button"
								onclick={openPosterLightbox}
								aria-label="View full size poster for {movie.title}"
								title="Click to enlarge poster"
								class="poster-aspect group relative w-32 shrink-0 cursor-zoom-in overflow-hidden rounded-xl border border-lt-border bg-lt-bg shadow-xl transition hover:border-lt-accent/60 focus:ring-2 focus:ring-lt-accent focus:outline-none sm:w-44 dark:border-dk-border dark:bg-dk-elevated dark:shadow-2xl dark:hover:border-dk-accent/60 dark:focus:ring-dk-accent"
							>
								<img
									src={movie.posterUrl}
									alt={movie.title}
									class="h-full w-full object-cover transition duration-300 group-hover:scale-105"
								/>
								<span
									class="pointer-events-none absolute right-2 bottom-2 inline-flex items-center justify-center rounded-lg bg-black/65 p-1.5 text-white opacity-0 backdrop-blur-sm transition group-hover:opacity-100"
								>
									<ZoomIn class="h-3.5 w-3.5" />
								</span>
							</button>
						{:else}
							<div
								class="poster-aspect w-32 shrink-0 overflow-hidden rounded-xl border border-lt-border bg-lt-bg shadow-xl sm:w-44 dark:border-dk-border dark:bg-dk-elevated dark:shadow-2xl"
							>
								<div
									class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
								>
									<Film class="h-10 w-10" />
								</div>
							</div>
						{/if}

						<!-- Title & Badges -->
						<div class="flex-1 space-y-3">
							<div class="flex flex-wrap items-center gap-2 text-xs font-medium">
								{#if movie.rating !== null}
									<span
										class="inline-flex items-center gap-1 rounded-full bg-lt-accent-soft px-2.5 py-1 text-lt-accent-soft-fg ring-1 ring-lt-accent/30 dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-border"
									>
										<Star
											class="h-3.5 w-3.5 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
										/>
										IMDb {movie.rating.toFixed(1)}
									</span>
								{/if}
								{#if movie.year}
									<span
										class="rounded-full bg-lt-bg/90 px-2.5 py-1 text-lt-text dark:bg-dk-elevated dark:text-dk-text"
									>
										{movie.year}
									</span>
								{/if}
								{#if movie.runtimeMinutes}
									<span
										class="inline-flex items-center gap-1 rounded-full bg-lt-bg/90 px-2.5 py-1 text-lt-text dark:bg-dk-elevated dark:text-dk-text"
									>
										<Clock class="h-3.5 w-3.5 text-lt-muted dark:text-dk-muted" />
										{formatRuntime(movie.runtimeMinutes)}
									</span>
								{/if}
								{#if movie.contentRating}
									<span
										class="rounded-full bg-lt-bg/90 px-2.5 py-1 text-lt-text ring-1 ring-lt-border dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border"
									>
										{movie.contentRating}
									</span>
								{/if}
								{#if movie.language}
									<span
										class="inline-flex items-center gap-1 rounded-full bg-lt-bg/90 px-2.5 py-1 text-lt-text-secondary dark:bg-dk-elevated dark:text-dk-muted"
									>
										<Globe class="h-3.5 w-3.5 text-lt-muted dark:text-dk-muted" />
										{movie.language}
									</span>
								{/if}
								<span
									class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 ring-1 {movie.watched
										? 'bg-emerald-500/15 text-emerald-900 ring-emerald-600/30 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/40'
										: 'bg-lt-bg/90 text-lt-muted ring-lt-border dark:bg-dk-elevated dark:text-dk-muted dark:ring-dk-border'}"
								>
									{#if movie.watched}
										<CheckCircle2 class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
										Watched
									{:else}
										<EyeOff class="h-3.5 w-3.5" />
										Unwatched
									{/if}
								</span>
								{#if movie.isMissing}
									<span
										class="rounded-full bg-rose-500/15 px-2.5 py-1 text-rose-800 ring-1 ring-rose-500/30 dark:bg-rose-500/20 dark:text-rose-300 dark:ring-rose-500/40"
									>
										Missing from PC / Device
									</span>
								{/if}
							</div>

							<h2 class="text-2xl font-bold text-lt-text sm:text-3xl dark:text-dk-text">
								{movie.title}
							</h2>

							{#if movie.genres.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each movie.genres as genre (genre)}
										<span
											class="rounded-lg bg-lt-bg/90 px-2.5 py-1 text-xs font-medium text-lt-text-secondary ring-1 ring-lt-border dark:bg-dk-elevated dark:text-dk-muted dark:ring-dk-border"
										>
											{genre}
										</span>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				</div>

				<!-- Main Content Sections -->
				<div class="space-y-6 p-5 sm:p-8">
					{#if movie.synopsis}
						{@const shortSynopsis = truncateSynopsis(movie.synopsis, 240)}
						{@const isTruncated =
							shortSynopsis.length < movie.synopsis.replace(/\s+/g, ' ').trim().length}
						<div class="space-y-1.5">
							<h3
								class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
							>
								Synopsis
							</h3>
							<p class="text-sm leading-relaxed text-lt-text sm:text-base dark:text-dk-text">
								{synopsisExpanded ? movie.synopsis : shortSynopsis}
								{#if isTruncated}
									<button
										type="button"
										onclick={() => (synopsisExpanded = !synopsisExpanded)}
										class="ml-1.5 text-xs font-semibold text-lt-accent-hover hover:underline dark:text-dk-accent-soft-fg"
									>
										{synopsisExpanded ? 'Show less' : 'Read more'}
									</button>
								{/if}
							</p>
						</div>
					{/if}

					<!-- Director & Cast Clickable Chips -->
					{#if movie.directors.length > 0 || movie.cast.length > 0}
						<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
							{#if movie.directors.length > 0}
								<div class="space-y-2">
									<h3
										class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
									>
										Director
									</h3>
									<div class="flex flex-wrap gap-1.5">
										{#each movie.directors as director (director)}
											<button
												type="button"
												onclick={() => onFilterByDirector(director)}
												class="rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-900 ring-1 ring-sky-600/30 transition hover:bg-sky-500/25 dark:bg-dk-elevated dark:text-dk-accent-soft-fg dark:ring-dk-border dark:hover:bg-dk-border"
											>
												{director}
											</button>
										{/each}
									</div>
								</div>
							{/if}

							{#if movie.cast.length > 0}
								<div class="space-y-2">
									<h3
										class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
									>
										Cast
									</h3>
									<div class="flex flex-wrap gap-1.5">
										{#each movie.cast as actor (actor)}
											<button
												type="button"
												onclick={() => onFilterByCast(actor)}
												class="rounded-lg bg-lt-bg/80 px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border transition hover:bg-lt-accent-soft hover:text-lt-accent-soft-fg hover:ring-lt-accent/40 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-accent-soft dark:hover:text-dk-accent-soft-fg"
											>
												{actor}
											</button>
										{/each}
									</div>
								</div>
							{/if}
						</div>
					{/if}

					<!-- Video Files & Streaming -->
					<div class="space-y-3">
						<h3
							class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
						>
							Video Files ({movie.files.length})
						</h3>

						{#if movie.isMissing}
							<div
								class="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200"
							>
								<div class="flex items-start gap-2.5">
									<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" />
									<div class="space-y-1">
										<p class="font-semibold">Missing from PC or Device</p>
										<p class="leading-relaxed opacity-90">
											The video file(s) for this movie were not found on disk during the last scan.
											Your movie details and watched status are preserved. If you moved the movie to
											another folder, run Scan to relink it automatically.
										</p>
									</div>
								</div>
								{#if isHost}
									<div class="flex flex-wrap items-center gap-2 pl-6">
										<button
											type="button"
											onclick={openRelocateBrowser}
											class="inline-flex items-center gap-1.5 rounded-lg bg-lt-accent px-3 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg"
										>
											<FolderOpen class="h-3.5 w-3.5" />
											{showRelocateBrowser
												? 'Hide Folder Browser'
												: 'Browse Folder to Locate Video'}
										</button>
										{#if confirmDelete}
											<button
												type="button"
												disabled={deletingMovie}
												onclick={handleDeleteMovie}
												class="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
											>
												<Trash2 class="h-3.5 w-3.5" />
												{deletingMovie ? 'Removing...' : 'Confirm Delete Entry'}
											</button>
											<button
												type="button"
												disabled={deletingMovie}
												onclick={() => (confirmDelete = false)}
												class="rounded-lg bg-lt-surface px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border"
											>
												Cancel
											</button>
										{:else}
											<button
												type="button"
												onclick={() => (confirmDelete = true)}
												class="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/15 px-3 py-1.5 text-xs font-semibold text-rose-900 ring-1 ring-rose-600/30 hover:bg-rose-600/25 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-500/40"
											>
												<Trash2 class="h-3.5 w-3.5" />
												Delete Missing Entry
											</button>
										{/if}
									</div>
								{/if}
							</div>
						{/if}

						{#if relocateSuccess}
							<div
								class="rounded-xl border border-emerald-600/30 bg-emerald-500/15 p-3 text-xs font-medium text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
							>
								{relocateSuccess}
							</div>
						{/if}

						{#if isHost && showRelocateBrowser}
							<div
								class="space-y-3 rounded-xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg"
							>
								<div class="flex flex-wrap items-center justify-between gap-2">
									<h4
										class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
									>
										Locate Movie Video Manually
									</h4>
									<button
										type="button"
										onclick={() => (showRelocateBrowser = false)}
										aria-label="Close folder browser"
										class="rounded p-1 text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text"
									>
										<X class="h-4 w-4" />
									</button>
								</div>

								<form
									onsubmit={(e) => {
										e.preventDefault();
										void relocateToPath(relocatePathInput);
									}}
									class="flex flex-col gap-2 sm:flex-row"
								>
									<input
										type="text"
										bind:value={relocatePathInput}
										placeholder="D:\Movies\Movie Folder or D:\Movies\movie.mkv"
										class="flex-1 rounded-xl border border-lt-border bg-lt-surface px-3 py-1.5 text-xs text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:placeholder-dk-muted"
									/>
									<div class="flex gap-2">
										<button
											type="submit"
											disabled={relocating || !relocatePathInput.trim()}
											class="rounded-xl bg-lt-accent px-3 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
										>
											{relocating ? 'Linking...' : 'Link Path'}
										</button>
										<button
											type="button"
											disabled={pickingNative}
											onclick={pickNativeRelocateFolder}
											class="inline-flex items-center gap-1 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border"
										>
											{#if pickingNative}
												<Loader2 class="h-3.5 w-3.5 animate-spin" />
											{:else}
												<FolderOpen
													class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
												/>
											{/if}
											OS Picker
										</button>
									</div>
								</form>

								{#if relocateError}
									<p
										class="rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-800 dark:text-rose-300"
									>
										{relocateError}
									</p>
								{/if}

								{#if browseData}
									<div
										class="rounded-xl border border-lt-border bg-lt-surface p-3 dark:border-dk-border dark:bg-dk-surface"
									>
										<div
											class="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-lt-border pb-2 dark:border-dk-border"
										>
											<div class="flex min-w-0 items-center gap-2">
												<button
													type="button"
													onclick={() => loadBrowsePath(browseData?.parentPath ?? undefined)}
													disabled={!browseData.currentPath || browseLoading}
													class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1 text-xs text-lt-text hover:bg-lt-elevated disabled:opacity-40 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
												>
													<ArrowUp class="h-3.5 w-3.5" />
													Up
												</button>
												<span
													class="truncate font-mono text-xs text-lt-text-secondary dark:text-dk-text"
												>
													{browseData.currentPath ?? 'Drives'}
												</span>
											</div>

											{#if browseData.currentPath}
												<button
													type="button"
													disabled={relocating}
													onclick={() => relocateToPath(browseData!.currentPath!)}
													class="rounded-lg bg-lt-accent px-3 py-1 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
												>
													Select This Folder
												</button>
											{/if}
										</div>

										{#if browseLoading}
											<div
												class="flex items-center justify-center py-6 text-xs text-lt-muted dark:text-dk-muted"
											>
												<Loader2 class="mr-2 h-4 w-4 animate-spin" />
												Loading...
											</div>
										{:else}
											<div class="max-h-60 space-y-2 overflow-y-auto">
												{#if browseData.directories.length > 0}
													<div class="grid grid-cols-1 gap-1 sm:grid-cols-2">
														{#each browseData.directories as dir (dir.path)}
															<button
																type="button"
																onclick={() => {
																	relocatePathInput = dir.path;
																	void loadBrowsePath(dir.path);
																}}
																class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-lt-text hover:bg-lt-bg dark:text-dk-text dark:hover:bg-dk-elevated"
															>
																{#if browseData.currentPath === null}
																	<HardDrive
																		class="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400"
																	/>
																{:else}
																	<Folder
																		class="h-4 w-4 shrink-0 text-lt-accent-hover dark:text-dk-accent-soft-fg"
																	/>
																{/if}
																<span class="truncate">{dir.name}</span>
															</button>
														{/each}
													</div>
												{/if}

												{#if browseData.videoFiles && browseData.videoFiles.length > 0}
													<div
														class="space-y-1 border-t border-lt-border pt-2 dark:border-dk-border"
													>
														<p class="text-xs font-semibold text-lt-muted dark:text-dk-muted">
															Video Files (click to link directly):
														</p>
														{#each browseData.videoFiles as vf (vf.path)}
															<button
																type="button"
																disabled={relocating}
																onclick={() => relocateToPath(vf.path)}
																class="flex w-full items-center justify-between gap-2 rounded-lg bg-lt-bg/70 px-2.5 py-1.5 text-left text-xs text-lt-text hover:bg-lt-accent-soft/60 disabled:opacity-50 dark:bg-dk-bg dark:text-dk-text dark:hover:bg-dk-accent-soft"
															>
																<span class="flex min-w-0 items-center gap-2">
																	<Film
																		class="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
																	/>
																	<span class="truncate font-medium">{vf.name}</span>
																</span>
																<span
																	class="shrink-0 font-mono text-xs text-lt-muted dark:text-dk-muted"
																>
																	{formatBytes(vf.sizeBytes)}
																</span>
															</button>
														{/each}
													</div>
												{:else if browseData.directories.length === 0}
													<p class="py-4 text-center text-xs text-lt-muted dark:text-dk-muted">
														No subfolders or video files found here.
													</p>
												{/if}
											</div>
										{/if}
									</div>
								{/if}
							</div>
						{/if}

						{#if movie.files.length === 0}
							<p
								class="rounded-xl bg-lt-bg/70 p-4 text-sm text-lt-muted dark:bg-dk-bg dark:text-dk-muted"
							>
								No video files currently attached to this entry.
							</p>
						{:else}
							<div class="space-y-3">
								{#each movie.files as file (file.id)}
									<div
										class="rounded-xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg"
									>
										<div class="flex flex-wrap items-center justify-between gap-3">
											<div class="min-w-0">
												<p class="truncate text-sm font-medium text-lt-text dark:text-dk-text">
													{file.fileName}
												</p>
												<div
													class="mt-1 flex flex-wrap items-center gap-2 text-xs text-lt-muted dark:text-dk-muted"
												>
													<span
														class="rounded bg-lt-bg px-1.5 py-0.5 font-mono text-lt-accent-soft-fg uppercase dark:bg-dk-elevated dark:text-dk-accent-soft-fg"
													>
														{file.extension.replace('.', '')}
													</span>
													<span>{formatBytes(file.sizeBytes)}</span>
													{#if file.isMissing}
														<span class="text-rose-700 dark:text-rose-400">
															Missing from PC / Device
														</span>
													{/if}
												</div>
											</div>

											{#if !file.isMissing && !movie.isMissing}
												<div class="flex flex-wrap items-center gap-2">
													<button
														type="button"
														onclick={() => onPlayFile(movie, file)}
														class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent px-4 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
													>
														<Play class="h-3.5 w-3.5 fill-current" />
														Play
													</button>
													<a
														href={`/api/stream/${movie.id}/${file.id}?download=1`}
														rel="external"
														download={file.fileName}
														class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
													>
														<Download class="h-3.5 w-3.5" />
														Download
													</a>
												</div>
											{/if}
										</div>

										{#if !file.isNativeBrowserPlayable && !file.isMissing && !movie.isMissing}
											<div
												class="mt-3 flex flex-col gap-2 rounded-lg border border-lt-accent/30 bg-lt-accent-soft/45 p-3 text-xs text-lt-accent-soft-fg dark:border-dk-border dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg"
											>
												<div class="flex items-start gap-2">
													<AlertTriangle
														class="mt-0.5 h-4 w-4 shrink-0 text-lt-accent-hover dark:text-dk-accent-soft-fg"
													/>
													<span>
														{file.extension.toUpperCase()} often requires an external player on mobile/TV
														browsers.
													</span>
												</div>
												<div class="flex flex-wrap gap-2">
													{#if isHost && clientPlatform === 'windows'}
														<button
															type="button"
															onclick={() => openWithHostSystem(movie.id, file.id)}
															class="inline-flex items-center gap-1 rounded-lg bg-lt-accent px-2.5 py-1 font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
														>
															<ExternalLink class="h-3 w-3" />
															Windows Open With...
														</button>
													{/if}
													{#if clientPlatform === 'android'}
														<a
															href={buildAndroidIntent(movie.id, file.id)}
															rel="external"
															class="inline-flex items-center gap-1 rounded-lg bg-lt-accent px-2.5 py-1 font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
														>
															<ExternalLink class="h-3 w-3" />
															Open With (Android)
														</a>
													{:else}
														<a
															href={`/api/stream/${movie.id}/${file.id}?playlist=m3u`}
															rel="external"
															class="inline-flex items-center gap-1 rounded-lg {isHost &&
															clientPlatform === 'windows'
																? 'bg-lt-bg font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border'
																: 'bg-lt-accent font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover'} px-2.5 py-1"
														>
															<ExternalLink class="h-3 w-3" />
															Stream (.m3u)
														</a>
													{/if}
													<a
														href={buildAndroidIntent(movie.id, file.id, 'org.videolan.vlc')}
														rel="external"
														class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1 font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
													>
														<ExternalLink class="h-3 w-3" />
														VLC
													</a>
													{#if clientPlatform !== 'android'}
														<a
															href={buildAndroidIntent(movie.id, file.id)}
															rel="external"
															class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1 font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
														>
															<ExternalLink class="h-3 w-3" />
															Android Open With
														</a>
													{/if}
												</div>
											</div>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Inline Preview Trailer Clip -->
					{#if movie.trailerUrl}
						<div class="space-y-2">
							<h3
								class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
							>
								Preview Trailer
							</h3>
							<div
								class="overflow-hidden rounded-xl border border-lt-border bg-stone-950 dark:border-dk-border dark:bg-black"
							>
								<!-- svelte-ignore a11y_media_has_caption -->
								<video
									src={movie.trailerUrl}
									controls
									preload="none"
									playsinline
									class="aspect-video w-full"
								></video>
							</div>
						</div>
					{/if}

					<!-- External Movie Databases -->
					<div class="space-y-2">
						<h3
							class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
						>
							External Movie Databases
						</h3>
						<div class="flex flex-wrap gap-2">
							<a
								href={imdbLink}
								target="_blank"
								rel="external noopener noreferrer"
								class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent-soft px-3.5 py-2 text-xs font-semibold text-lt-accent-soft-fg ring-1 ring-lt-accent/30 hover:bg-lt-accent-soft dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-border"
							>
								IMDb
								<ExternalLink class="h-3.5 w-3.5" />
							</a>
							<a
								href={wikiLink}
								target="_blank"
								rel="external noopener noreferrer"
								class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3.5 py-2 text-xs font-semibold text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
							>
								Wikipedia
								<ExternalLink class="h-3.5 w-3.5" />
							</a>
							<a
								href={letterboxdLink}
								target="_blank"
								rel="external noopener noreferrer"
								class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-600/30 hover:bg-emerald-500/25 dark:bg-dk-elevated dark:text-emerald-300 dark:ring-dk-border dark:hover:bg-dk-border"
							>
								Letterboxd
								<ExternalLink class="h-3.5 w-3.5" />
							</a>
						</div>
					</div>

					<!-- Host-Only Local Folder Path & Library Actions -->
					{#if isHost}
						<div
							class="space-y-2 rounded-xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3
									class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
								>
									Host Library Actions
								</h3>
								{#if revealMessage}
									<span
										class="text-xs font-medium {revealIsError
											? 'text-rose-700 dark:text-rose-400'
											: 'text-emerald-700 dark:text-emerald-400'}"
									>
										{revealMessage}
									</span>
								{/if}
							</div>
							{#if movie.localFolderPath}
								<p class="font-mono text-xs break-all text-lt-text-secondary dark:text-dk-muted">
									{movie.localFolderPath}
								</p>
							{/if}
							{#if deleteError}
								<p class="text-xs font-medium text-rose-700 dark:text-rose-400">{deleteError}</p>
							{/if}
							<div class="flex flex-wrap items-center justify-between gap-2 pt-1">
								<div class="flex flex-wrap gap-2">
									<button
										type="button"
										onclick={openRelocateBrowser}
										class="inline-flex items-center gap-1.5 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
									>
										<FolderOpen
											class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
										/>
										{showRelocateBrowser ? 'Hide Folder Browser' : 'Browse / Locate Video'}
									</button>
									{#if movie.localFolderPath}
										<button
											type="button"
											onclick={copyLocalPath}
											class="inline-flex items-center gap-1.5 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
										>
											{#if copiedPath}
												<Check class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
												Copied
											{:else}
												<Copy class="h-3.5 w-3.5" />
												Copy Path
											{/if}
										</button>
										<button
											type="button"
											onclick={revealInExplorer}
											class="inline-flex items-center gap-1.5 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
										>
											<FolderOpen
												class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
											/>
											Reveal in File Explorer
										</button>
									{/if}
								</div>

								<div class="flex flex-wrap items-center gap-2">
									{#if confirmDelete}
										<button
											type="button"
											disabled={deletingMovie}
											onclick={handleDeleteMovie}
											class="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
										>
											<Trash2 class="h-3.5 w-3.5" />
											{deletingMovie ? 'Removing...' : 'Confirm Remove'}
										</button>
										<button
											type="button"
											disabled={deletingMovie}
											onclick={() => (confirmDelete = false)}
											class="rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
										>
											Cancel
										</button>
									{:else}
										<button
											type="button"
											onclick={() => (confirmDelete = true)}
											class="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-500/25 dark:text-rose-300"
										>
											<Trash2 class="h-3.5 w-3.5" />
											Remove from Library
										</button>
									{/if}
								</div>
							</div>
						</div>
					{/if}
				</div>
			</div>
		</div>
	</div>

	{#if posterExpanded && movie.posterUrl}
		<div
			class="fixed inset-0 z-50 flex touch-none items-center justify-center overscroll-contain p-4 sm:p-8"
			role="dialog"
			aria-modal="true"
			aria-label="{movie.title} poster preview"
		>
			<button
				type="button"
				tabindex="-1"
				aria-label="Close poster preview"
				onclick={closePosterLightbox}
				class="fixed inset-0 cursor-zoom-out touch-none overscroll-contain bg-black/90 backdrop-blur-sm"
			></button>

			<button
				type="button"
				onclick={closePosterLightbox}
				aria-label="Close full screen poster"
				class="fixed top-4 right-4 z-20 rounded-full bg-white/15 p-2.5 text-white ring-1 ring-white/25 backdrop-blur-md transition hover:bg-white/25"
			>
				<X class="h-5 w-5" />
			</button>

			<button
				type="button"
				onclick={closePosterLightbox}
				aria-label="Shrink poster preview"
				class="relative z-10 flex max-h-full max-w-full cursor-zoom-out items-center justify-center focus:outline-none"
			>
				<img
					src={movie.posterUrl}
					alt={movie.title}
					class="max-h-screen max-w-full rounded-2xl object-contain p-2 shadow-2xl sm:p-6"
				/>
			</button>
		</div>
	{/if}
{/if}
