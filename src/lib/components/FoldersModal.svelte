<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import Folder from 'lucide-svelte/icons/folder';
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import FolderPlus from 'lucide-svelte/icons/folder-plus';
	import HardDrive from 'lucide-svelte/icons/hard-drive';
	import Loader2 from 'lucide-svelte/icons/loader-circle';
	import Play from 'lucide-svelte/icons/play';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import Square from 'lucide-svelte/icons/square';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import type { FolderDto, ScanProgressState } from '#lib/shared/types';

	interface BrowseDirResult {
		currentPath: string | null;
		parentPath: string | null;
		drives: Array<{ name: string; path: string }>;
		directories: Array<{ name: string; path: string }>;
	}

	let {
		open,
		folders,
		scanState,
		onClose,
		onFoldersChanged,
		onStartScan,
		onCancelScan,
		onOpenQueue
	}: {
		open: boolean;
		folders: FolderDto[];
		scanState: ScanProgressState | null;
		onClose: () => void;
		onFoldersChanged: () => Promise<void>;
		onStartScan: (folderIds?: string[]) => Promise<void>;
		onCancelScan: () => Promise<void>;
		onOpenQueue: () => void;
	} = $props();

	let typedPath = $state('');
	let folderError = $state<string | null>(null);
	let adding = $state(false);
	let pickingNative = $state(false);
	let showBrowser = $state(false);
	let browseLoading = $state(false);
	let browseData = $state<BrowseDirResult | null>(null);

	async function addFolderPath(pathToAdd: string) {
		const trimmed = pathToAdd.trim();
		if (!trimmed) return;
		adding = true;
		folderError = null;
		try {
			const res = await fetch('/api/admin/folders', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ path: trimmed })
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				throw new Error(err.message ?? 'Could not add folder.');
			}
			typedPath = '';
			showBrowser = false;
			await onFoldersChanged();
		} catch (err) {
			folderError = err instanceof Error ? err.message : 'Failed to add folder.';
		} finally {
			adding = false;
		}
	}

	async function openNativePicker() {
		pickingNative = true;
		folderError = null;
		try {
			const res = await fetch('/api/admin/native-picker', { method: 'POST' });
			if (res.ok) {
				const data = (await res.json()) as { path: string | null };
				if (data.path) {
					typedPath = data.path;
					await addFolderPath(data.path);
				}
			}
		} catch {
			folderError = 'Native folder picker unavailable.';
		} finally {
			pickingNative = false;
		}
	}

	async function loadBrowsePath(targetPath?: string) {
		browseLoading = true;
		folderError = null;
		try {
			const url = targetPath
				? `/api/admin/browse?path=${encodeURIComponent(targetPath)}`
				: '/api/admin/browse';
			const res = await fetch(url);
			if (!res.ok) throw new Error('Unable to browse folder.');
			browseData = (await res.json()) as BrowseDirResult;
			showBrowser = true;
		} catch (err) {
			folderError = err instanceof Error ? err.message : 'Browse failed.';
		} finally {
			browseLoading = false;
		}
	}

	async function toggleFolder(folder: FolderDto) {
		await fetch(`/api/admin/folders/${folder.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ enabled: !folder.enabled })
		});
		await onFoldersChanged();
	}

	async function removeFolder(folder: FolderDto) {
		await fetch(`/api/admin/folders/${folder.id}`, { method: 'DELETE' });
		await onFoldersChanged();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-40 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Library Folders and Scanner"
	>
		<div
			class="flex h-full w-full max-w-4xl flex-col overflow-hidden bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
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
						Library Sources &amp; Disk Scan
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

			<div class="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
				<!-- Add Folder Section -->
				<div
					class="space-y-3 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg/60"
				>
					<h4
						class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
					>
						Add Movie Folder
					</h4>

					<form
						onsubmit={(e) => {
							e.preventDefault();
							void addFolderPath(typedPath);
						}}
						class="flex flex-col gap-2 sm:flex-row"
					>
						<input
							type="text"
							bind:value={typedPath}
							placeholder="D:\Movies or C:\Media\Cinema"
							class="flex-1 rounded-xl border border-lt-border bg-lt-surface px-3.5 py-2 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent"
						/>
						<button
							type="submit"
							disabled={adding || !typedPath.trim()}
							class="inline-flex items-center justify-center gap-1.5 rounded-xl bg-lt-accent px-4 py-2 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
						>
							<FolderPlus class="h-4 w-4" />
							Add Path
						</button>
					</form>

					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							onclick={() => (showBrowser ? (showBrowser = false) : loadBrowsePath())}
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3.5 py-2 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
						>
							<HardDrive class="h-4 w-4 text-sky-700 dark:text-sky-400" />
							{showBrowser ? 'Hide Drive Browser' : 'Browse Drives & Folders'}
						</button>
						<button
							type="button"
							disabled={pickingNative}
							onclick={openNativePicker}
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3.5 py-2 text-xs font-medium text-lt-text hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
						>
							{#if pickingNative}
								<Loader2 class="h-4 w-4 animate-spin" />
							{:else}
								<FolderOpen class="h-4 w-4 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
							{/if}
							OS Folder Picker
						</button>
					</div>

					{#if folderError}
						<p class="rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-800 dark:text-rose-300">
							{folderError}
						</p>
					{/if}

					<!-- In-app Drive / Directory Browser -->
					{#if showBrowser && browseData}
						<div
							class="mt-2 rounded-xl border border-lt-border bg-lt-surface p-3 dark:border-dk-border dark:bg-dk-surface"
						>
							<div
								class="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-lt-border pb-2 dark:border-dk-border"
							>
								<div class="flex min-w-0 items-center gap-2">
									<button
										type="button"
										onclick={() => loadBrowsePath(browseData?.parentPath ?? undefined)}
										disabled={!browseData.currentPath}
										class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1 text-xs text-lt-text hover:bg-lt-elevated disabled:opacity-40 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
									>
										<ArrowUp class="h-3.5 w-3.5" />
										Up
									</button>
									<span class="truncate font-mono text-xs text-lt-text-secondary dark:text-dk-text">
										{browseData.currentPath ?? 'Drives'}
									</span>
								</div>

								{#if browseData.currentPath}
									<button
										type="button"
										onclick={() => addFolderPath(browseData!.currentPath!)}
										class="rounded-lg bg-lt-accent px-3 py-1 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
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
							{:else if browseData.directories.length === 0}
								<p class="py-4 text-center text-xs text-lt-muted">No subdirectories.</p>
							{:else}
								<div class="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
									{#each browseData.directories as dir (dir.path)}
										<button
											type="button"
											onclick={() => loadBrowsePath(dir.path)}
											class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-lt-text hover:bg-lt-bg dark:text-dk-text dark:hover:bg-dk-elevated"
										>
											{#if browseData.currentPath === null}
												<HardDrive class="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" />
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
						</div>
					{/if}
				</div>

				<!-- Folder Sources List -->
				<div class="space-y-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h4
							class="text-xs font-semibold tracking-wider text-lt-muted uppercase dark:text-dk-muted"
						>
							Configured Sources ({folders.length})
						</h4>
						<div class="flex flex-wrap items-center gap-2">
							{#if scanState?.isScanning || scanState?.isEnriching}
								<button
									type="button"
									onclick={() => onCancelScan()}
									class="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
								>
									<Square class="h-3 w-3 fill-current" />
									Stop Scan
								</button>
							{/if}
							<button
								type="button"
								disabled={scanState?.isScanning || folders.filter((f) => f.enabled).length === 0}
								onclick={() => onStartScan()}
								class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-dk-bg dark:hover:bg-emerald-400"
							>
								{#if scanState?.isScanning}
									<Loader2 class="h-3.5 w-3.5 animate-spin" />
									Scanning...
								{:else}
									<Play class="h-3.5 w-3.5 fill-current" />
									Scan All Enabled Folders
								{/if}
							</button>
						</div>
					</div>

					{#if folders.length === 0}
						<p
							class="rounded-xl border border-dashed border-lt-border p-6 text-center text-sm text-lt-muted dark:border-dk-border dark:text-dk-muted"
						>
							No folders added yet. Add a movie directory above to begin scanning.
						</p>
					{:else}
						<div class="space-y-2.5">
							{#each folders as folder (folder.id)}
								<div
									class="flex flex-col justify-between gap-3 rounded-xl border border-lt-border bg-lt-inset p-3.5 sm:flex-row sm:items-center dark:border-dk-border dark:bg-dk-bg/60"
								>
									<div class="min-w-0 space-y-1">
										<div class="flex flex-wrap items-center gap-2">
											<span class="font-semibold text-lt-text dark:text-dk-text">
												{folder.name}
											</span>
											<span
												class="rounded-full bg-lt-bg px-2.5 py-0.5 text-xs font-medium text-lt-text-secondary dark:bg-dk-elevated dark:text-dk-text"
											>
												{folder.approvedCount} approved
											</span>
											{#if folder.pendingCount > 0}
												<span
													class="rounded-full bg-lt-accent-soft px-2 py-0.5 text-xs text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
												>
													{folder.pendingCount} pending
												</span>
											{/if}
											{#if !folder.enabled}
												<span
													class="rounded-full bg-lt-bg px-2 py-0.5 text-xs text-lt-muted dark:bg-dk-elevated dark:text-dk-muted"
												>
													Hidden
												</span>
											{/if}
										</div>
										<p class="truncate font-mono text-xs text-lt-muted dark:text-dk-muted">
											{folder.path}
										</p>
									</div>

									<div class="flex flex-wrap items-center gap-2">
										<button
											type="button"
											onclick={() => toggleFolder(folder)}
											class="rounded-lg px-3 py-1.5 text-xs font-medium transition {folder.enabled
												? 'bg-emerald-500/15 text-emerald-900 ring-1 ring-emerald-600/30 hover:bg-emerald-500/25 dark:text-emerald-300 dark:ring-emerald-500/30'
												: 'bg-lt-bg text-lt-muted hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-muted dark:hover:bg-dk-border'}"
										>
											{folder.enabled ? 'Enabled' : 'Disabled'}
										</button>
										<button
											type="button"
											disabled={scanState?.isScanning}
											onclick={() => onStartScan([folder.id])}
											class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
										>
											<RefreshCw class="h-3.5 w-3.5" />
											Rescan
										</button>
										<button
											type="button"
											onclick={() => removeFolder(folder)}
											aria-label="Remove folder {folder.name}"
											class="rounded-lg bg-rose-500/15 p-1.5 text-rose-800 hover:bg-rose-500/25 dark:text-rose-300"
										>
											<Trash2 class="h-4 w-4" />
										</button>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>

				<!-- Live Scan & Enrichment Progress Panel -->
				{#if scanState && scanState.phase !== 'idle'}
					<div
						class="space-y-3 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg"
					>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								{#if scanState.isScanning || scanState.isEnriching}
									<Loader2
										class="h-4 w-4 animate-spin text-lt-accent-icon dark:text-dk-accent-soft-fg"
									/>
								{/if}
								<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
									{#if scanState.isScanning}
										Scanning Disk...
									{:else if scanState.isEnriching}
										Enriching Metadata ({scanState.enrichmentProcessed}/{scanState.enrichmentTotal})
									{:else if scanState.phase === 'error'}
										Scan Error
									{:else}
										Scan &amp; Enrichment Complete
									{/if}
								</h4>
							</div>
							<span
								class="font-mono text-xs font-semibold text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
							>
								{scanState.percent}%
							</span>
						</div>

						<!-- Progress bar -->
						<div class="h-2.5 w-full overflow-hidden rounded-full bg-lt-bg dark:bg-dk-elevated">
							<div
								class="h-full rounded-full bg-lt-accent transition-all duration-300 dark:bg-dk-accent"
								style="width: {scanState.percent}%"
							></div>
						</div>

						{#if scanState.currentItem}
							<p class="truncate text-xs text-lt-text-secondary dark:text-dk-text">
								Current: {scanState.currentItem}
							</p>
						{/if}

						<!-- Summary Counters -->
						<div class="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
							<div class="rounded-xl bg-lt-bg/70 p-2.5 dark:bg-dk-surface">
								<p class="text-lt-muted dark:text-dk-muted">Discovered</p>
								<p class="mt-0.5 text-base font-bold text-lt-text dark:text-dk-text">
									{scanState.totalDiscovered}
								</p>
							</div>
							<div class="rounded-xl bg-lt-bg/70 p-2.5 dark:bg-dk-surface">
								<p class="text-lt-muted dark:text-dk-muted">New Pending</p>
								<p
									class="mt-0.5 text-base font-bold text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
								>
									{scanState.summary.newPending}
								</p>
							</div>
							<div class="rounded-xl bg-lt-bg/70 p-2.5 dark:bg-dk-surface">
								<p class="text-lt-muted dark:text-dk-muted">Updated</p>
								<p class="mt-0.5 text-base font-bold text-emerald-800 dark:text-emerald-300">
									{scanState.summary.updatedExisting}
								</p>
								{#if scanState.summary.relinkedCount > 0}
									<p class="text-xs text-emerald-700 dark:text-emerald-400">
										{scanState.summary.relinkedCount} relinked
									</p>
								{/if}
							</div>
							<div class="rounded-xl bg-lt-bg/70 p-2.5 dark:bg-dk-surface">
								<p class="text-lt-muted dark:text-dk-muted">Missing</p>
								<p class="mt-0.5 text-base font-bold text-rose-800 dark:text-rose-300">
									{scanState.summary.missingFlagged}
								</p>
							</div>
						</div>

						{#if scanState.omdbRateLimited && scanState.omdbRateLimitedMessage}
							<div
								class="rounded-xl border border-lt-accent/30 bg-lt-accent-soft/45 p-3 text-xs text-lt-accent-soft-fg dark:border-dk-accent/30 dark:text-dk-accent-soft-fg"
							>
								{scanState.omdbRateLimitedMessage}
							</div>
						{/if}

						<!-- Live Activity Log -->
						{#if scanState.logs.length > 0}
							<div
								class="max-h-40 space-y-1 overflow-y-auto rounded-xl bg-lt-bg/75 p-3 font-mono text-xs dark:bg-dk-surface"
							>
								{#each scanState.logs as log (log.id)}
									<div
										class={log.level === 'error'
											? 'text-rose-800 dark:text-rose-400'
											: log.level === 'warn'
												? 'text-lt-accent-soft-fg dark:text-dk-accent-soft-fg'
												: log.level === 'success'
													? 'text-emerald-800 dark:text-emerald-400'
													: 'text-lt-text-secondary dark:text-dk-text'}
									>
										{log.message}
									</div>
								{/each}
							</div>
						{/if}

						{#if !scanState.isScanning && scanState.summary.newPending > 0}
							<div class="flex justify-end">
								<button
									type="button"
									onclick={() => {
										onClose();
										onOpenQueue();
									}}
									class="rounded-xl bg-lt-accent px-4 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
								>
									Open Import Review Queue
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
