<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';

	export interface PersonCountItem {
		name: string;
		count: number;
	}

	let {
		open,
		directors,
		castList,
		selectedDirectors,
		selectedCast,
		onApply,
		onClose
	}: {
		open: boolean;
		directors: PersonCountItem[];
		castList: PersonCountItem[];
		selectedDirectors: string[];
		selectedCast: string[];
		onApply: (directors: string[], cast: string[]) => void;
		onClose: () => void;
	} = $props();

	let activeTab = $state<'directors' | 'cast'>('directors');
	let search = $state('');
	let draftDirectors = $state<string[]>([]);
	let draftCast = $state<string[]>([]);

	$effect(() => {
		if (open) {
			draftDirectors = [...selectedDirectors];
			draftCast = [...selectedCast];
			search = '';
		}
	});

	let activeItems = $derived(activeTab === 'directors' ? directors : castList);
	let filteredItems = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return activeItems;
		return activeItems.filter((item) => item.name.toLowerCase().includes(q));
	});

	function togglePerson(name: string) {
		if (activeTab === 'directors') {
			draftDirectors = draftDirectors.includes(name)
				? draftDirectors.filter((n) => n !== name)
				: [...draftDirectors, name];
		} else {
			draftCast = draftCast.includes(name)
				? draftCast.filter((n) => n !== name)
				: [...draftCast, name];
		}
	}

	function clearAll() {
		draftDirectors = [];
		draftCast = [];
	}

	function applyAndClose() {
		onApply(draftDirectors, draftCast);
		onClose();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Filter by Director and Cast"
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
					<h3 class="text-base font-semibold text-lt-text dark:text-dk-text">
						Director &amp; Cast
					</h3>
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

			<!-- Tabs & Search -->
			<div class="space-y-3 border-b border-lt-border p-4 dark:border-dk-border">
				<div class="flex items-center justify-between gap-2">
					<div
						class="inline-flex rounded-xl bg-lt-bg p-1 ring-1 ring-lt-border dark:bg-dk-bg dark:ring-dk-border"
					>
						<button
							type="button"
							onclick={() => (activeTab = 'directors')}
							class="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {activeTab ===
							'directors'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							Directors ({directors.length})
						</button>
						<button
							type="button"
							onclick={() => (activeTab = 'cast')}
							class="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {activeTab === 'cast'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							Cast ({castList.length})
						</button>
					</div>
					<button
						type="button"
						onclick={clearAll}
						class="rounded-lg bg-lt-bg px-2.5 py-1.5 text-xs font-medium text-lt-text-secondary hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-muted dark:hover:bg-dk-border"
					>
						Clear All
					</button>
				</div>

				<div class="relative">
					<Search
						class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-lt-muted dark:text-dk-muted"
					/>
					<input
						type="text"
						bind:value={search}
						placeholder={activeTab === 'directors' ? 'Search directors...' : 'Search actors...'}
						class="w-full rounded-xl border border-lt-border bg-lt-inset py-2 pr-3 pl-9 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:ring-1 focus:ring-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-bg dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					/>
				</div>
			</div>

			<!-- List -->
			<div class="flex-1 overflow-y-auto p-3">
				{#if filteredItems.length === 0}
					<p class="py-8 text-center text-sm text-lt-muted dark:text-dk-muted">
						No matching people found.
					</p>
				{:else}
					<div class="space-y-1.5">
						{#each filteredItems as person (person.name)}
							{@const selected =
								activeTab === 'directors'
									? draftDirectors.includes(person.name)
									: draftCast.includes(person.name)}
							<button
								type="button"
								onclick={() => togglePerson(person.name)}
								class="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition {selected
									? 'bg-lt-accent-soft text-lt-accent-soft-fg ring-1 ring-lt-accent/40 dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-accent'
									: 'bg-lt-bg/70 text-lt-text hover:bg-lt-bg dark:bg-dk-elevated/70 dark:text-dk-text dark:hover:bg-dk-elevated'}"
							>
								<span class="flex items-center gap-2.5 truncate">
									<span
										class="flex h-4 w-4 shrink-0 items-center justify-center rounded border {selected
											? 'border-lt-accent bg-lt-accent text-lt-accent-fg dark:border-dk-accent dark:bg-dk-accent dark:text-dk-accent-fg'
											: 'border-lt-border-strong bg-lt-inset dark:border-dk-border dark:bg-dk-bg'}"
									>
										{#if selected}
											<Check class="h-3 w-3 stroke-3" />
										{/if}
									</span>
									<span class="truncate">{person.name}</span>
								</span>
								<span
									class="ml-2 shrink-0 rounded-full bg-lt-inset/90 px-2 py-0.5 text-xs text-lt-muted dark:bg-dk-bg dark:text-dk-muted"
								>
									{person.count}
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="flex items-center justify-between border-t border-lt-border px-4 py-3 dark:border-dk-border"
			>
				<span class="text-xs text-lt-muted dark:text-dk-muted">
					{draftDirectors.length} Dir, {draftCast.length} Cast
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
						Apply
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
