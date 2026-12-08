<script lang="ts">
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Film from 'lucide-svelte/icons/film';
	import Play from 'lucide-svelte/icons/play';
	import Star from 'lucide-svelte/icons/star';
	import type { MovieDto } from '#lib/shared/types';
	import { formatRuntime, truncateSynopsis } from '#lib/shared/types';

	let {
		movies,
		onSelectMovie,
		onPlayMovie
	}: {
		movies: MovieDto[];
		onSelectMovie: (movie: MovieDto) => void;
		onPlayMovie: (movie: MovieDto) => void;
	} = $props();

	let activeIndex = $state(0);
	let touchStartX = $state<number | null>(null);
	let isPaused = $state(false);

	let clampedIndex = $derived(movies.length > 0 ? activeIndex % movies.length : 0);
	let current = $derived(movies[clampedIndex] ?? null);

	$effect(() => {
		if (movies.length <= 1 || isPaused) return;
		const timer = setInterval(() => {
			activeIndex = (activeIndex + 1) % movies.length;
		}, 6500);
		return () => clearInterval(timer);
	});

	function prev() {
		if (movies.length === 0) return;
		activeIndex = (clampedIndex - 1 + movies.length) % movies.length;
	}

	function next() {
		if (movies.length === 0) return;
		activeIndex = (clampedIndex + 1) % movies.length;
	}

	function handleTouchStart(e: TouchEvent) {
		touchStartX = e.changedTouches[0]?.clientX ?? null;
	}

	function handleTouchEnd(e: TouchEvent) {
		if (touchStartX === null) return;
		const endX = e.changedTouches[0]?.clientX ?? touchStartX;
		const diff = endX - touchStartX;
		if (Math.abs(diff) > 40) {
			if (diff < 0) next();
			else prev();
		}
		touchStartX = null;
	}
</script>

{#if current}
	<section
		aria-label="Recently Added Movies"
		class="relative mb-6 overflow-hidden rounded-2xl border border-lt-border bg-lt-surface shadow-lg dark:border-dk-border dark:bg-dk-surface dark:shadow-2xl"
		onmouseenter={() => (isPaused = true)}
		onmouseleave={() => (isPaused = false)}
		ontouchstart={handleTouchStart}
		ontouchend={handleTouchEnd}
	>
		<!-- Blurred backdrop image -->
		{#if current.backdropUrl || current.posterUrl}
			<img
				src={current.backdropUrl ?? current.posterUrl}
				alt=""
				aria-hidden="true"
				class="hero-backdrop-blur pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30 transition-opacity duration-500 dark:opacity-35"
			/>
		{/if}
		<!-- Gradient overlays -->
		<div
			class="pointer-events-none absolute inset-0 bg-linear-to-r from-lt-surface via-lt-surface/90 to-lt-surface/45 dark:from-dk-surface dark:via-dk-surface/85 dark:to-dk-surface/40"
		></div>
		<div
			class="pointer-events-none absolute inset-0 bg-linear-to-t from-lt-surface via-transparent to-lt-surface/35 dark:from-dk-surface dark:via-transparent dark:to-dk-surface/40"
		></div>

		<div
			class="relative z-10 flex flex-col-reverse gap-5 p-5 sm:p-7 md:flex-row md:items-center md:justify-between md:gap-8 lg:px-10 lg:py-8"
		>
			<!-- Left info -->
			<div class="flex max-w-2xl flex-1 flex-col gap-3">
				<div class="flex flex-wrap items-center gap-2 text-xs font-medium">
					<span
						class="rounded-full bg-lt-accent/15 px-2.5 py-0.5 text-lt-accent-soft-fg ring-1 ring-lt-accent/30 dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-border"
					>
						Recently Added
					</span>
					{#if current.year}
						<span
							class="rounded-full bg-lt-bg px-2.5 py-0.5 text-lt-text dark:bg-dk-elevated dark:text-dk-text"
						>
							{current.year}
						</span>
					{/if}
					{#if current.rating !== null}
						<span
							class="inline-flex items-center gap-1 rounded-full bg-lt-accent/15 px-2.5 py-0.5 text-lt-accent-soft-fg dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg"
						>
							<Star
								class="h-3.5 w-3.5 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
							/>
							{current.rating.toFixed(1)}
						</span>
					{/if}
					{#if current.runtimeMinutes}
						<span
							class="rounded-full bg-lt-bg px-2.5 py-0.5 text-lt-text-secondary dark:bg-dk-elevated dark:text-dk-muted"
						>
							{formatRuntime(current.runtimeMinutes)}
						</span>
					{/if}
					{#if current.isMissing}
						<span
							class="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
						>
							Missing / Unavailable
						</span>
					{/if}
				</div>

				<h2
					class="text-2xl font-bold tracking-tight text-lt-text sm:text-3xl lg:text-4xl dark:text-dk-text"
				>
					{current.title}
				</h2>

				{#if current.genres.length > 0}
					<div class="flex flex-wrap gap-1.5">
						{#each current.genres.slice(0, 4) as genre (genre)}
							<span
								class="rounded-md bg-lt-bg/80 px-2 py-0.5 text-xs text-lt-text-secondary ring-1 ring-lt-border dark:bg-dk-elevated dark:text-dk-muted dark:ring-dk-border"
							>
								{genre}
							</span>
						{/each}
					</div>
				{/if}

				{#if current.synopsis}
					<p
						class="line-clamp-2 text-sm leading-relaxed text-lt-text-secondary sm:text-base dark:text-dk-muted"
					>
						{truncateSynopsis(current.synopsis, 160)}
					</p>
				{/if}

				<div class="mt-2 flex flex-wrap items-center gap-3">
					{#if current.files.length > 0 && !current.isMissing}
						<button
							type="button"
							onclick={() => onPlayMovie(current)}
							class="inline-flex items-center gap-2 rounded-xl bg-lt-accent px-5 py-2.5 text-sm font-semibold text-lt-accent-fg shadow-md transition hover:bg-lt-accent-hover active:scale-95 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
						>
							<Play class="h-4 w-4 fill-current" />
							Play Now
						</button>
					{/if}
					<button
						type="button"
						onclick={() => onSelectMovie(current)}
						class="inline-flex items-center gap-2 rounded-xl bg-lt-bg/90 px-4 py-2.5 text-sm font-medium text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
					>
						Details
					</button>
				</div>
			</div>

			<!-- Right crisp clickable poster card -->
			<div class="flex shrink-0 items-center justify-center md:justify-end">
				<button
					type="button"
					onclick={() => onSelectMovie(current)}
					class="group poster-aspect relative w-36 overflow-hidden rounded-xl border border-lt-border bg-lt-bg shadow-xl transition hover:scale-105 focus:ring-2 focus:ring-lt-accent focus:outline-none sm:w-44 md:w-48 dark:border-dk-border dark:bg-dk-elevated dark:focus:ring-dk-accent"
					aria-label="Open {current.title} details"
				>
					{#if current.posterUrl}
						<img src={current.posterUrl} alt={current.title} class="h-full w-full object-cover" />
					{:else}
						<div
							class="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-lt-muted dark:text-dk-muted"
						>
							<Film class="h-10 w-10 text-lt-subtle dark:text-dk-muted" />
							<span
								class="line-clamp-3 text-xs font-medium text-lt-text-secondary dark:text-dk-text"
							>
								{current.title}
							</span>
						</div>
					{/if}
				</button>
			</div>
		</div>

		<!-- Desktop Previous / Next & Dot indicators -->
		{#if movies.length > 1}
			<button
				type="button"
				onclick={prev}
				aria-label="Previous featured movie"
				class="absolute top-1/2 left-2 z-20 hidden -translate-y-1/2 rounded-full bg-lt-surface/85 p-2 text-lt-text ring-1 ring-lt-border backdrop-blur transition hover:bg-lt-bg md:inline-flex dark:bg-dk-bg/80 dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
			>
				<ChevronLeft class="h-5 w-5" />
			</button>
			<button
				type="button"
				onclick={next}
				aria-label="Next featured movie"
				class="absolute top-1/2 right-2 z-20 hidden -translate-y-1/2 rounded-full bg-lt-surface/85 p-2 text-lt-text ring-1 ring-lt-border backdrop-blur transition hover:bg-lt-bg md:inline-flex dark:bg-dk-bg/80 dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
			>
				<ChevronRight class="h-5 w-5" />
			</button>

			<div class="relative z-10 flex items-center justify-center gap-2 pb-4">
				{#each movies as m, i (m.id)}
					<button
						type="button"
						onclick={() => (activeIndex = i)}
						aria-label="Go to slide {i + 1}: {m.title}"
						class="h-2 rounded-full transition-all {i === clampedIndex
							? 'w-6 bg-lt-accent dark:bg-dk-accent'
							: 'hover:bg-lt-inset0 w-2 bg-lt-border-strong dark:bg-dk-border dark:hover:bg-dk-muted'}"
					></button>
				{/each}
			</div>
		{/if}
	</section>
{/if}
