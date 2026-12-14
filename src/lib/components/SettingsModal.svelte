<script lang="ts">
	import AlertTriangle from 'lucide-svelte/icons/triangle-alert';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Download from 'lucide-svelte/icons/download';
	import KeyRound from 'lucide-svelte/icons/key-round';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import Upload from 'lucide-svelte/icons/upload';
	import Wifi from 'lucide-svelte/icons/wifi';
	import X from 'lucide-svelte/icons/x';
	import type { ProfileDto, SettingsDto } from '#lib/shared/types';
	import type { LanAccessInfo } from '#lib/server/security';

	let {
		open,
		settings,
		lanInfo,
		activeProfile,
		onClose,
		onSettingsUpdated,
		onLibraryRestored
	}: {
		open: boolean;
		settings: SettingsDto | null;
		lanInfo: LanAccessInfo | null;
		activeProfile: ProfileDto | null;
		onClose: () => void;
		onSettingsUpdated: () => Promise<void>;
		onLibraryRestored: (result?: {
			activeProfile?: ProfileDto;
			profiles?: ProfileDto[];
		}) => Promise<void>;
	} = $props();

	let omdbKeyInput = $state('');
	let savingKey = $state(false);
	let fetchingRatings = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let copiedLan = $state(false);
	let importing = $state(false);
	let pendingImportJson = $state<string | null>(null);
	let pendingImportSummary = $state<{
		profileName: string;
		moviesCount: number;
		foldersCount: number;
	} | null>(null);

	async function saveOmdbKey(e: Event) {
		e.preventDefault();
		savingKey = true;
		statusMessage = null;
		errorMessage = null;
		try {
			const res = await fetch('/api/admin/settings', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ omdbApiKey: omdbKeyInput })
			});
			if (!res.ok) throw new Error('Failed to save API key.');
			omdbKeyInput = '';
			statusMessage = 'OMDb API key saved.';
			await onSettingsUpdated();
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Save failed.';
		} finally {
			savingKey = false;
		}
	}

	async function fetchMissingRatings() {
		fetchingRatings = true;
		statusMessage = null;
		errorMessage = null;
		try {
			const res = await fetch('/api/admin/fetch-missing-ratings', { method: 'POST' });
			const data = (await res.json().catch(() => ({}))) as { count?: number; message?: string };
			if (!res.ok) {
				throw new Error(data.message ?? 'Could not fetch missing ratings.');
			}
			statusMessage = `Started fetching ratings for ${data.count ?? 0} movie(s) in the background.`;
			await onSettingsUpdated();
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Fetch failed.';
		} finally {
			fetchingRatings = false;
		}
	}

	async function copyLanUrl() {
		if (!lanInfo?.lanUrl) return;
		try {
			await navigator.clipboard.writeText(lanInfo.lanUrl);
			copiedLan = true;
			setTimeout(() => (copiedLan = false), 2000);
		} catch {
			// Ignore
		}
	}

	async function executeImport(jsonText: string, mode: 'profile' | 'current') {
		importing = true;
		statusMessage = null;
		errorMessage = null;
		try {
			const res = await fetch(`/api/admin/backup?mode=${mode}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: jsonText
			});
			const data = (await res.json().catch(() => ({}))) as {
				foldersImported?: number;
				moviesImported?: number;
				profileName?: string;
				activeProfile?: ProfileDto;
				profiles?: ProfileDto[];
				message?: string;
			};
			if (!res.ok) {
				throw new Error(data.message ?? 'Backup import failed.');
			}
			pendingImportJson = null;
			pendingImportSummary = null;
			statusMessage = `Restored ${data.moviesImported ?? 0} movie(s) and ${data.foldersImported ?? 0} new folder(s) into "${data.profileName ?? 'profile'}".`;
			await onLibraryRestored({
				activeProfile: data.activeProfile,
				profiles: data.profiles
			});
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Import failed.';
		} finally {
			importing = false;
		}
	}

	async function handleImportBackup(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		statusMessage = null;
		errorMessage = null;
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as {
				version?: number;
				profile?: { name?: string };
				movies?: unknown[];
				folders?: unknown[];
			};
			if (parsed?.version === 2 && parsed.profile) {
				pendingImportJson = text;
				pendingImportSummary = {
					profileName: parsed.profile.name || 'Restored Profile',
					moviesCount: Array.isArray(parsed.movies) ? parsed.movies.length : 0,
					foldersCount: Array.isArray(parsed.folders) ? parsed.folders.length : 0
				};
			} else {
				await executeImport(text, 'current');
			}
		} catch {
			errorMessage = 'Invalid JSON backup file.';
		} finally {
			input.value = '';
		}
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-40 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Host Settings and Backup"
	>
		<div
			class="flex h-full w-full max-w-2xl flex-col overflow-hidden bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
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
						Host Settings &amp; LAN Access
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
				{#if statusMessage}
					<div
						class="rounded-xl border border-emerald-600/30 bg-emerald-500/15 p-3 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
					>
						{statusMessage}
					</div>
				{/if}
				{#if errorMessage}
					<div
						class="rounded-xl border border-rose-600/30 bg-rose-500/15 p-3 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
					>
						{errorMessage}
					</div>
				{/if}

				<!-- LAN Access & QR Code -->
				<section
					class="space-y-3 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg/60"
				>
					<div class="flex items-center gap-2">
						<Wifi class="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
						<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
							Mobile &amp; TV Wi-Fi Access
						</h4>
					</div>

					{#if lanInfo?.lanUrl}
						<div class="flex flex-col items-center gap-4 sm:flex-row">
							{#if lanInfo.qrDataUrl}
								<div
									class="shrink-0 overflow-hidden rounded-xl border border-lt-border bg-lt-surface p-2 shadow-sm dark:border-transparent"
								>
									<img
										src={lanInfo.qrDataUrl}
										alt="QR Code for {lanInfo.lanUrl}"
										class="h-36 w-36"
									/>
								</div>
							{/if}
							<div class="flex-1 space-y-2 text-center sm:text-left">
								<p class="text-xs text-lt-text-secondary dark:text-dk-text">
									Scan this QR code or open the URL below on any phone, tablet, or smart TV on the
									same Wi-Fi network. Remote devices get browse &amp; stream access only.
								</p>
								<div class="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
									<code
										class="rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-semibold text-lt-accent-soft-fg ring-1 ring-lt-border dark:bg-dk-surface dark:text-dk-accent-soft-fg dark:ring-dk-border"
									>
										{lanInfo.lanUrl}
									</code>
									<button
										type="button"
										onclick={copyLanUrl}
										class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
									>
										{#if copiedLan}
											<Check class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
											Copied
										{:else}
											<Copy class="h-3.5 w-3.5" />
											Copy URL
										{/if}
									</button>
								</div>
							</div>
						</div>
					{:else}
						<p class="text-xs text-lt-muted dark:text-dk-muted">
							No active LAN IPv4 address detected. Connect this PC to Wi-Fi or Ethernet to share on
							your local network.
						</p>
					{/if}
				</section>

				<!-- OMDb API Key & Missing Ratings -->
				<section
					class="space-y-3 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg/60"
				>
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<KeyRound class="h-4 w-4 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
							<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
								OMDb API Key (Optional)
							</h4>
						</div>
						{#if settings?.omdbApiKeyConfigured}
							<span
								class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs text-emerald-900 dark:text-emerald-300"
							>
								Configured ({settings.omdbApiKeyMasked})
							</span>
						{/if}
					</div>

					<p class="text-xs text-lt-muted dark:text-dk-muted">
						Free OMDb keys provide numeric IMDb ratings and IMDb IDs (up to 1,000 requests/day).
						Wikipedia and iTunes remain active without a key.
					</p>

					{#if settings?.omdbRateLimited}
						<div
							class="flex items-start gap-2 rounded-xl border border-lt-accent/30 bg-lt-accent-soft/45 p-3 text-xs text-lt-accent-soft-fg dark:border-dk-accent/30 dark:text-dk-accent-soft-fg"
						>
							<AlertTriangle
								class="mt-0.5 h-4 w-4 shrink-0 text-lt-accent-hover dark:text-dk-accent-soft-fg"
							/>
							<span>{settings.omdbRateLimitedMessage}</span>
						</div>
					{/if}

					<form onsubmit={saveOmdbKey} class="flex flex-col gap-2 sm:flex-row">
						<input
							type="password"
							bind:value={omdbKeyInput}
							placeholder={settings?.omdbApiKeyConfigured
								? 'Enter new key to replace (or leave blank to clear)'
								: 'Paste OMDb API key...'}
							class="flex-1 rounded-xl border border-lt-border bg-lt-surface px-3.5 py-2 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent"
						/>
						<button
							type="submit"
							disabled={savingKey}
							class="rounded-xl bg-lt-accent px-4 py-2 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
						>
							Save Key
						</button>
					</form>

					<div
						class="flex flex-wrap items-center justify-between gap-2 border-t border-lt-border pt-3 dark:border-dk-border"
					>
						<span class="text-xs text-lt-muted dark:text-dk-muted">
							{settings?.missingRatingsCount ?? 0} movie(s) currently without a rating
						</span>
						<button
							type="button"
							disabled={fetchingRatings ||
								!settings?.omdbApiKeyConfigured ||
								(settings?.missingRatingsCount ?? 0) === 0}
							onclick={fetchMissingRatings}
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg px-3.5 py-2 text-xs font-medium text-lt-text hover:bg-lt-elevated disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
						>
							<RefreshCw class="h-3.5 w-3.5 {fetchingRatings ? 'animate-spin' : ''}" />
							Fetch Missing Ratings
						</button>
					</div>
				</section>

				<!-- Backup & Restore -->
				<section
					class="space-y-3 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg/60"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
							Profile Library Backup &amp; Restore
						</h4>
						{#if activeProfile}
							<span
								class="rounded-full bg-lt-bg px-2.5 py-0.5 text-xs font-medium text-lt-text-secondary dark:bg-dk-elevated dark:text-dk-text"
							>
								Profile: {activeProfile.name}
							</span>
						{/if}
					</div>
					<p class="text-xs text-lt-muted dark:text-dk-muted">
						Export or restore the profile name, picture, theme colors, selected folders, watched
						statuses, metadata, and settings as JSON.
					</p>
					<div class="flex flex-wrap gap-3">
						<a
							href="/api/admin/backup"
							rel="external"
							class="inline-flex items-center gap-2 rounded-xl bg-lt-bg px-4 py-2 text-xs font-semibold text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<Download class="h-4 w-4 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
							Export Profile Backup JSON
						</a>

						<label
							class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-lt-bg px-4 py-2 text-xs font-semibold text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<Upload class="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
							{importing ? 'Importing...' : 'Import / Restore Backup JSON'}
							<input
								type="file"
								accept=".json,application/json"
								class="hidden"
								disabled={importing}
								onchange={handleImportBackup}
							/>
						</label>
					</div>

					{#if pendingImportSummary && pendingImportJson}
						<div
							class="space-y-2.5 rounded-xl border border-lt-accent/40 bg-lt-accent-soft/35 p-3 dark:border-dk-accent/40 dark:bg-dk-accent-soft/40"
						>
							<p class="text-xs font-semibold text-lt-text dark:text-dk-text">
								Backup for profile "{pendingImportSummary.profileName}" ({pendingImportSummary.moviesCount}
								movies, {pendingImportSummary.foldersCount} folders)
							</p>
							<div class="flex flex-wrap gap-2">
								<button
									type="button"
									disabled={importing}
									onclick={() => executeImport(pendingImportJson!, 'profile')}
									class="rounded-xl bg-lt-accent px-3.5 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
								>
									Restore Profile &amp; Switch
								</button>
								<button
									type="button"
									disabled={importing}
									onclick={() => executeImport(pendingImportJson!, 'current')}
									class="rounded-xl bg-lt-bg px-3.5 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border"
								>
									Merge into Current Profile
								</button>
								<button
									type="button"
									onclick={() => {
										pendingImportJson = null;
										pendingImportSummary = null;
									}}
									class="rounded-xl px-2.5 py-1.5 text-xs font-medium text-lt-muted hover:text-lt-text dark:text-dk-muted"
								>
									Cancel
								</button>
							</div>
						</div>
					{/if}
				</section>
			</div>
		</div>
	</div>
{/if}
