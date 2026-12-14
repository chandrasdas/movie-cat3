<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import CheckCheck from 'lucide-svelte/icons/check-check';
	import Clock from 'lucide-svelte/icons/clock';
	import Film from 'lucide-svelte/icons/film';
	import Folder from 'lucide-svelte/icons/folder';
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import Search from 'lucide-svelte/icons/search';
	import Star from 'lucide-svelte/icons/star';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import Wrench from 'lucide-svelte/icons/wrench';
	import X from 'lucide-svelte/icons/x';
	import { SvelteSet } from 'svelte/reactivity';
	import type { MovieDto } from '#lib/shared/types';
	import { formatBytes, truncateSynopsis } from '#lib/shared/types';

	let {
		open,
		pending,
		queued,
		onClose,
		onRefresh,
		onOpenFixMatch
	}: {
		open: boolean;
		pending: MovieDto[];
		queued: MovieDto[];
		onClose: () => void;
		onRefresh: () => Promise<void>;
		onOpenFixMatch: (movie: MovieDto) => void;
	} = $props();

	let activeTab = $state<'pending' | 'queued'>('pending');
	let busyId = $state<string | null>(null);
	let bulkBusy = $state(false);
	let revealFeedback = $state<{ movieId: string; message: string; isError: boolean } | null>(null);
	let selectedPendingIds = new SvelteSet<string>();
	let selectedQueuedIds = new SvelteSet<string>();

	let visibleSelectedPendingIds = $derived(
		pending.filter((m) => selectedPendingIds.has(m.id)).map((m) => m.id)
	);
	let visibleSelectedQueuedIds = $derived(
		queued.filter((m) => selectedQueuedIds.has(m.id)).map((m) => m.id)
	);

	let allPendingSelected = $derived(
		pending.length > 0 && visibleSelectedPendingIds.length === pending.length
	);
	let allQueuedSelected = $derived(
		queued.length > 0 && visibleSelectedQueuedIds.length === queued.length
	);

	function toggleSelectPending(movieId: string) {
		if (selectedPendingIds.has(movieId)) {
			selectedPendingIds.delete(movieId);
		} else {
			selectedPendingIds.add(movieId);
		}
	}

	function toggleSelectAllPending() {
		if (allPendingSelected) {
			selectedPendingIds.clear();
		} else {
			for (const m of pending) selectedPendingIds.add(m.id);
		}
	}

	function toggleSelectQueued(movieId: string) {
		if (selectedQueuedIds.has(movieId)) {
			selectedQueuedIds.delete(movieId);
		} else {
			selectedQueuedIds.add(movieId);
		}
	}

	function toggleSelectAllQueued() {
		if (allQueuedSelected) {
			selectedQueuedIds.clear();
		} else {
			for (const m of queued) selectedQueuedIds.add(m.id);
		}
	}

	async function setMovieStatus(movieId: string, status: 'approved' | 'queued') {
		busyId = movieId;
		try {
			await fetch(`/api/admin/movies/${movieId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status })
			});
			selectedPendingIds.delete(movieId);
			selectedQueuedIds.delete(movieId);
			await onRefresh();
		} finally {
			busyId = null;
		}
	}

	async function removeMovie(movieId: string) {
		busyId = movieId;
		try {
			await fetch(`/api/admin/movies/${movieId}`, { method: 'DELETE' });
			selectedPendingIds.delete(movieId);
			selectedQueuedIds.delete(movieId);
			await onRefresh();
		} finally {
			busyId = null;
		}
	}

	async function runBulk(
		action: 'accept_all' | 'queue_all' | 'accept_selected' | 'queue_selected' | 'delete_selected',
		movieIds?: string[]
	) {
		bulkBusy = true;
		try {
			await fetch('/api/admin/queue', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, movieIds })
			});
			if (action === 'accept_all' || action === 'queue_all') {
				selectedPendingIds.clear();
			} else if (movieIds) {
				for (const id of movieIds) {
					selectedPendingIds.delete(id);
					selectedQueuedIds.delete(id);
				}
			}
			await onRefresh();
		} finally {
			bulkBusy = false;
		}
	}

	async function revealInExplorer(movieId: string) {
		revealFeedback = null;
		try {
			const res = await fetch(`/api/admin/movies/${movieId}/reveal`, { method: 'POST' });
			if (res.ok) {
				revealFeedback = { movieId, message: 'Opened in Explorer', isError: false };
			} else {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				revealFeedback = {
					movieId,
					message: err.message ?? 'Could not open Explorer',
					isError: true
				};
			}
		} catch {
			revealFeedback = { movieId, message: 'Failed to reach host server', isError: true };
		}
		setTimeout(() => {
			if (revealFeedback?.movieId === movieId) revealFeedback = null;
		}, 3000);
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-40 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Import Review and Waiting Queue"
	>
		<div
			class="flex h-full w-full max-w-6xl flex-col overflow-hidden bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
		>
			<!-- Header -->
			<div
				class="flex flex-wrap items-center justify-between gap-3 border-b border-lt-border px-4 py-3.5 dark:border-dk-border"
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
						Import Review &amp; Waiting Queue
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

			<!-- Tabs & Bulk Controls -->
			<div
				class="flex flex-wrap items-center justify-between gap-3 border-b border-lt-border bg-lt-bg/60 px-4 py-3 dark:border-dk-border dark:bg-dk-surface/90"
			>
				<div
					class="inline-flex rounded-xl bg-lt-bg p-1 ring-1 ring-lt-border dark:bg-dk-bg dark:ring-dk-border"
				>
					<button
						type="button"
						onclick={() => (activeTab = 'pending')}
						class="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {activeTab ===
						'pending'
							? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
							: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-text dark:hover:text-dk-text'}"
					>
						Pending Review ({pending.length})
					</button>
					<button
						type="button"
						onclick={() => (activeTab = 'queued')}
						class="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {activeTab === 'queued'
							? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
							: 'text-lt-text-secondary hover:text-lt-text dark:text-dk-text dark:hover:text-dk-text'}"
					>
						Waiting Queue ({queued.length})
					</button>
				</div>

				{#if activeTab === 'pending' && pending.length > 0}
					<div class="flex flex-wrap items-center gap-2">
						<label
							class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<input
								type="checkbox"
								checked={allPendingSelected}
								onchange={toggleSelectAllPending}
								class="rounded border-lt-border text-lt-accent focus:ring-lt-accent dark:border-dk-border"
							/>
							<span>{allPendingSelected ? 'Deselect All' : 'Select All'}</span>
							{#if visibleSelectedPendingIds.length > 0}
								<span class="text-lt-muted dark:text-dk-muted">
									({visibleSelectedPendingIds.length}/{pending.length})
								</span>
							{/if}
						</label>

						{#if visibleSelectedPendingIds.length > 0}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('queue_selected', visibleSelectedPendingIds)}
								class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
							>
								<Clock class="h-3.5 w-3.5" />
								Send Selected to Queue ({visibleSelectedPendingIds.length})
							</button>
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('accept_selected', visibleSelectedPendingIds)}
								class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
							>
								<CheckCheck class="h-3.5 w-3.5" />
								Accept Selected ({visibleSelectedPendingIds.length})
							</button>
						{:else}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('queue_all')}
								class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
							>
								<Clock class="h-3.5 w-3.5" />
								Send All to Queue
							</button>
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('accept_all')}
								class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
							>
								<CheckCheck class="h-3.5 w-3.5" />
								Accept All ({pending.length})
							</button>
						{/if}
					</div>
				{:else if activeTab === 'queued' && queued.length > 0}
					<div class="flex flex-wrap items-center gap-2">
						<label
							class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<input
								type="checkbox"
								checked={allQueuedSelected}
								onchange={toggleSelectAllQueued}
								class="rounded border-lt-border text-lt-accent focus:ring-lt-accent dark:border-dk-border"
							/>
							<span>{allQueuedSelected ? 'Deselect All' : 'Select All'}</span>
							{#if visibleSelectedQueuedIds.length > 0}
								<span class="text-lt-muted dark:text-dk-muted">
									({visibleSelectedQueuedIds.length}/{queued.length})
								</span>
							{/if}
						</label>

						{#if visibleSelectedQueuedIds.length > 0}
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('delete_selected', visibleSelectedQueuedIds)}
								class="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-500/25 disabled:opacity-50 dark:text-rose-300"
							>
								<Trash2 class="h-3.5 w-3.5" />
								Remove Selected ({visibleSelectedQueuedIds.length})
							</button>
							<button
								type="button"
								disabled={bulkBusy}
								onclick={() => runBulk('accept_selected', visibleSelectedQueuedIds)}
								class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
							>
								<CheckCheck class="h-3.5 w-3.5" />
								Import Selected ({visibleSelectedQueuedIds.length})
							</button>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Content -->
			<div class="flex-1 overflow-y-auto p-4">
				{#if activeTab === 'pending'}
					{#if pending.length === 0}
						<div class="py-16 text-center text-sm text-lt-muted dark:text-dk-muted">
							No movies pending review. Run a library scan from Folders to discover new titles.
						</div>
					{:else}
						<div class="space-y-4">
							{#each pending as item (item.id)}
								{@const isSelected = selectedPendingIds.has(item.id)}
								<div
									class="overflow-hidden rounded-2xl border bg-lt-inset shadow-sm transition dark:bg-dk-bg/70 {isSelected
										? 'border-lt-accent ring-1 ring-lt-accent/40 dark:border-dk-accent dark:ring-dk-accent/40'
										: 'border-lt-border dark:border-dk-border'}"
								>
									<!-- Equal-width side-by-side comparison -->
									<div
										class="grid grid-cols-1 divide-y divide-lt-border lg:grid-cols-2 lg:divide-x lg:divide-y-0 dark:divide-dk-border"
									>
										<!-- Left: Original Local Video -->
										<div class="flex flex-col justify-between gap-3 p-4">
											<div class="space-y-2">
												<div class="flex items-center justify-between gap-2">
													<label class="inline-flex cursor-pointer items-center gap-2">
														<input
															type="checkbox"
															checked={isSelected}
															onchange={() => toggleSelectPending(item.id)}
															aria-label="Select {item.title}"
															class="rounded border-lt-border text-lt-accent focus:ring-lt-accent dark:border-dk-border"
														/>
														<span
															class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
														>
															Original Local Video
														</span>
													</label>
													{#if item.hasLocalFolderJpg}
														<span
															class="rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
														>
															folder.jpg
														</span>
													{/if}
												</div>
												<p class="text-sm font-semibold text-lt-text dark:text-dk-text">
													{item.originalTitle}
												</p>
												{#if item.localFolderPath}
													<p
														class="flex items-start gap-1.5 font-mono text-xs break-all text-lt-muted dark:text-dk-muted"
													>
														<Folder class="mt-0.5 h-3.5 w-3.5 shrink-0 text-lt-muted" />
														<span>{item.localFolderPath}</span>
													</p>
												{/if}

												<div class="space-y-1 pt-1">
													{#each item.files as file (file.id)}
														<div
															class="flex items-center justify-between gap-2 rounded-lg bg-lt-bg/70 px-2.5 py-1.5 text-xs dark:bg-dk-surface"
														>
															<span class="truncate text-lt-text dark:text-dk-text">
																{file.fileName}
															</span>
															<span class="shrink-0 font-mono text-lt-muted dark:text-dk-muted">
																{formatBytes(file.sizeBytes)}
															</span>
														</div>
													{/each}
												</div>
											</div>
										</div>

										<!-- Right: Suggested Title -->
										<div class="flex gap-4 p-4">
											<div
												class="poster-aspect w-20 shrink-0 overflow-hidden rounded-xl border border-lt-border bg-lt-bg sm:w-24 dark:border-dk-border dark:bg-dk-elevated"
											>
												{#if item.posterUrl}
													<img
														src={item.posterUrl}
														alt={item.title}
														class="h-full w-full object-cover"
													/>
												{:else}
													<div
														class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
													>
														<Film class="h-6 w-6" />
													</div>
												{/if}
											</div>

											<div class="min-w-0 flex-1 space-y-1.5">
												<div class="flex flex-wrap items-center gap-2">
													<span
														class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
													>
														Suggested Title
													</span>
													<span
														class="rounded bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-900 dark:text-sky-300"
													>
														{item.sourceBadge}
													</span>
												</div>

												<h4 class="text-base font-bold text-lt-text dark:text-dk-text">
													{item.title}
													{#if item.year}
														<span class="font-normal text-lt-muted dark:text-dk-muted">
															({item.year})
														</span>
													{/if}
												</h4>

												<div class="flex flex-wrap items-center gap-2 text-xs">
													{#if item.rating !== null}
														<span
															class="inline-flex items-center gap-1 font-medium text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
														>
															<Star
																class="h-3.5 w-3.5 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
															/>
															{item.rating.toFixed(1)}
														</span>
													{/if}
													{#each item.genres as genre (genre)}
														<span
															class="rounded bg-lt-bg px-2 py-0.5 text-lt-text-secondary dark:bg-dk-elevated dark:text-dk-text"
														>
															{genre}
														</span>
													{/each}
												</div>

												{#if item.synopsis}
													<p class="line-clamp-2 text-xs text-lt-text-secondary dark:text-dk-text">
														{truncateSynopsis(item.synopsis, 140)}
													</p>
												{/if}
											</div>
										</div>
									</div>

									<!-- Actions Footer -->
									<div
										class="flex flex-wrap items-center justify-between gap-2 border-t border-lt-border bg-lt-bg/50 px-4 py-2.5 dark:border-dk-border dark:bg-dk-surface/80"
									>
										<div class="flex items-center gap-2">
											{#if item.localFolderPath}
												<button
													type="button"
													disabled={busyId === item.id}
													onclick={() => revealInExplorer(item.id)}
													class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
												>
													<FolderOpen
														class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
													/>
													Reveal in Explorer
												</button>
											{/if}
											{#if revealFeedback?.movieId === item.id}
												<span
													class="text-xs font-medium {revealFeedback.isError
														? 'text-rose-700 dark:text-rose-400'
														: 'text-emerald-700 dark:text-emerald-400'}"
												>
													{revealFeedback.message}
												</span>
											{/if}
										</div>
										<div class="flex flex-wrap items-center gap-2">
											<button
												type="button"
												disabled={busyId === item.id}
												onclick={() => onOpenFixMatch(item)}
												class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
											>
												<Wrench
													class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
												/>
												Fix Match
											</button>
											<button
												type="button"
												disabled={busyId === item.id}
												onclick={() => setMovieStatus(item.id, 'queued')}
												class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
											>
												<Clock class="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" />
												Send to Queue
											</button>
											<button
												type="button"
												disabled={busyId === item.id}
												onclick={() => setMovieStatus(item.id, 'approved')}
												class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
											>
												<Check class="h-3.5 w-3.5" />
												Accept &amp; Import
											</button>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				{:else if queued.length === 0}
					<div class="py-16 text-center text-sm text-lt-muted dark:text-dk-muted">
						Waiting Queue is empty.
					</div>
				{:else}
					<div class="space-y-3">
						{#each queued as item (item.id)}
							{@const isSelected = selectedQueuedIds.has(item.id)}
							<div
								class="flex flex-col justify-between gap-4 rounded-2xl border bg-lt-inset p-4 transition sm:flex-row sm:items-center dark:bg-dk-bg/70 {isSelected
									? 'border-lt-accent ring-1 ring-lt-accent/40 dark:border-dk-accent dark:ring-dk-accent/40'
									: 'border-lt-border dark:border-dk-border'}"
							>
								<div class="flex min-w-0 items-center gap-4">
									<input
										type="checkbox"
										checked={isSelected}
										onchange={() => toggleSelectQueued(item.id)}
										aria-label="Select {item.title}"
										class="shrink-0 rounded border-lt-border text-lt-accent focus:ring-lt-accent dark:border-dk-border"
									/>
									<div
										class="poster-aspect w-16 shrink-0 overflow-hidden rounded-lg bg-lt-bg dark:bg-dk-elevated"
									>
										{#if item.posterUrl}
											<img
												src={item.posterUrl}
												alt={item.title}
												class="h-full w-full object-cover"
											/>
										{:else}
											<div
												class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
											>
												<Film class="h-5 w-5" />
											</div>
										{/if}
									</div>
									<div class="min-w-0 space-y-1">
										<h4 class="truncate text-sm font-semibold text-lt-text dark:text-dk-text">
											{item.title}
											{#if item.year}
												<span class="font-normal text-lt-muted dark:text-dk-muted">
													({item.year})
												</span>
											{/if}
										</h4>
										<p class="truncate text-xs text-lt-muted dark:text-dk-muted">
											Original: {item.originalTitle}
										</p>
										{#if item.localFolderPath}
											<p class="truncate font-mono text-xs text-lt-muted">
												{item.localFolderPath}
											</p>
										{/if}
									</div>
								</div>

								<div class="flex flex-wrap items-center gap-2">
									{#if item.localFolderPath}
										<button
											type="button"
											disabled={busyId === item.id}
											onclick={() => revealInExplorer(item.id)}
											class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
										>
											<FolderOpen
												class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg"
											/>
											Reveal in Explorer
										</button>
									{/if}
									{#if revealFeedback?.movieId === item.id}
										<span
											class="text-xs font-medium {revealFeedback.isError
												? 'text-rose-700 dark:text-rose-400'
												: 'text-emerald-700 dark:text-emerald-400'}"
										>
											{revealFeedback.message}
										</span>
									{/if}
									<button
										type="button"
										disabled={busyId === item.id}
										onclick={() => onOpenFixMatch(item)}
										class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-accent-soft-fg hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-accent-soft-fg dark:hover:bg-dk-border"
									>
										<Search class="h-3.5 w-3.5" />
										Search &amp; Assign Title
									</button>
									<button
										type="button"
										disabled={busyId === item.id}
										onclick={() => setMovieStatus(item.id, 'approved')}
										class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
									>
										<Check class="h-3.5 w-3.5" />
										Import to Gallery
									</button>
									<button
										type="button"
										disabled={busyId === item.id}
										onclick={() => removeMovie(item.id)}
										class="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-500/25 dark:text-rose-300"
									>
										<Trash2 class="h-3.5 w-3.5" />
										Remove
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
