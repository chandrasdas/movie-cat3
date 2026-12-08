<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';

	export interface GenreCountItem {
		name: string;
		count: number;
	}

	let {
		open,
		genres,
		selectedGenres,
		matchMode,
		onApply,
		onClose
	}: {
		open: boolean;
		genres: GenreCountItem[];
		selectedGenres: string[];
		matchMode: 'any' | 'all';
		onApply: (selected: string[], mode: 'any' | 'all') => void;
		onClose: () => void;
	} = $props();

	let search = $state('');
	let draftSelected = $state<string[]>([]);
	let draftMode = $state<'any' | 'all'>('any');

	$effect(() => {
		if (open) {
			draftSelected = [...selectedGenres];
			draftMode = matchMode;
			search = '';
		}
	});

	let filteredGenres = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return genres;
		return genres.filter((g) => g.name.toLowerCase().includes(q));
	});

	function toggleGenre(name: string) {
		if (draftSelected.includes(name)) {
			draftSelected = draftSelected.filter((g) => g !== name);
		} else {
			draftSelected = [...draftSelected, name];
		}
	}

	function selectAll() {
		draftSelected = genres.map((g) => g.name);
	}

	function clearAll() {
		draftSelected = [];
	}

	function applyAndClose() {
		onApply(draftSelected, draftMode);
		onClose();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Filter by Genre"
	>
		<div
			class="flex max-h-screen w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-lt-border bg-lt-surface shadow-2xl sm:max-h-160 sm:rounded-2xl dark:border-dk-border dark:bg-dk-surface"
		>
			<!-- Header -->
			<div
				class="flex items-center justify-between border-b border-lt-border px-4 py-3.5 dark:border-dk-border"
			>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={onClose}
						aria-label="Back"
						class="rounded-lg p-1.5 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
					>
						<ArrowLeft class="h-5 w-5" />
					</button>
					<h3 class="text-base font-semibold text-lt-text dark:text-dk-text">Filter by Genre</h3>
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

			<!-- Search & Match Mode -->
			<div class="space-y-3 border-b border-lt-border p-4 dark:border-dk-border">
				<div class="relative">
					<Search
						class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-lt-muted dark:text-dk-muted"
					/>
					<input
						type="text"
						bind:value={search}
						placeholder="Search genres..."
						class="w-full rounded-xl border border-lt-border bg-lt-inset py-2 pr-3 pl-9 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:ring-1 focus:ring-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					/>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2">
					<div
						class="inline-flex rounded-lg bg-lt-bg p-1 ring-1 ring-lt-border dark:bg-dk-bg dark:ring-dk-border"
					>
						<button
							type="button"
							onclick={() => (draftMode = 'any')}
							class="rounded-md px-3 py-1 text-xs font-medium transition {draftMode === 'any'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							Any (OR)
						</button>
						<button
							type="button"
							onclick={() => (draftMode = 'all')}
							class="rounded-md px-3 py-1 text-xs font-medium transition {draftMode === 'all'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							All (AND)
						</button>
					</div>

					<div class="flex items-center gap-2 text-xs">
						<button
							type="button"
							onclick={selectAll}
							class="rounded-lg bg-lt-bg px-2.5 py-1.5 font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
						>
							Select All
						</button>
						<button
							type="button"
							onclick={clearAll}
							class="rounded-lg bg-lt-bg px-2.5 py-1.5 font-medium text-lt-text-secondary hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-muted dark:hover:bg-dk-border"
						>
							Clear All
						</button>
					</div>
				</div>
			</div>

			<!-- Genre List -->
			<div class="flex-1 overflow-y-auto p-3">
				{#if filteredGenres.length === 0}
					<p class="py-8 text-center text-sm text-lt-muted dark:text-dk-muted">
						No genres match "{search}".
					</p>
				{:else}
					<div class="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
						{#each filteredGenres as genre (genre.name)}
							{@const selected = draftSelected.includes(genre.name)}
							<button
								type="button"
								onclick={() => toggleGenre(genre.name)}
								class="flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition {selected
									? 'bg-lt-accent-soft text-lt-accent-soft-fg ring-1 ring-lt-accent/40 dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-accent'
									: 'bg-lt-bg/70 text-lt-text hover:bg-lt-bg dark:bg-dk-elevated/70 dark:text-dk-text dark:hover:bg-dk-elevated'}"
							>
								<span class="flex items-center gap-2 truncate">
									<span
										class="flex h-4 w-4 shrink-0 items-center justify-center rounded border {selected
											? 'border-lt-accent bg-lt-accent text-lt-accent-fg dark:border-dk-accent dark:bg-dk-accent dark:text-dk-accent-fg'
											: 'border-lt-border-strong bg-lt-inset dark:border-dk-border dark:bg-dk-bg'}"
									>
										{#if selected}
											<Check class="h-3 w-3 stroke-3" />
										{/if}
									</span>
									<span class="truncate">{genre.name}</span>
								</span>
								<span
									class="ml-2 shrink-0 rounded-full bg-lt-inset/90 px-2 py-0.5 text-xs text-lt-muted dark:bg-dk-bg dark:text-dk-muted"
								>
									{genre.count}
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="flex items-center justify-between border-t border-lt-border bg-lt-surface px-4 py-3 dark:border-dk-border dark:bg-dk-surface"
			>
				<span class="text-xs text-lt-muted dark:text-dk-muted">
					{draftSelected.length} selected
				</span>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={onClose}
						class="rounded-xl bg-lt-bg px-4 py-2 text-sm font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
					>
						Cancel
					</button>
					<button
						type="button"
						onclick={applyAndClose}
						class="rounded-xl bg-lt-accent px-5 py-2 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
					>
						Apply Filters
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
