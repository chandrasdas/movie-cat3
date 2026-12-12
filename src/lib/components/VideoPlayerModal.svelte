<script lang="ts">
	import AlertTriangle from 'lucide-svelte/icons/triangle-alert';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Download from 'lucide-svelte/icons/download';
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Play from 'lucide-svelte/icons/play';
	import X from 'lucide-svelte/icons/x';
	import type { MovieDto, MovieFileDto } from '#lib/shared/types';
	import { formatBytes } from '#lib/shared/types';

	let {
		open,
		movie,
		initialFile,
		isHost = false,
		onClose
	}: {
		open: boolean;
		movie: MovieDto | null;
		initialFile: MovieFileDto | null;
		isHost?: boolean;
		onClose: () => void;
	} = $props();

	let selectedFileId = $state<string | null>(null);
	let forceInlineTry = $state(false);
	let openWithError = $state<string | null>(null);
	let openWithPending = $state(false);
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

	$effect(() => {
		if (open && movie) {
			selectedFileId = initialFile?.id ?? movie.files[0]?.id ?? null;
			forceInlineTry = false;
			openWithError = null;
			openWithPending = false;
		}
	});

	let activeFile = $derived.by(() => {
		if (!movie) return null;
		return movie.files.find((f) => f.id === selectedFileId) ?? movie.files[0] ?? null;
	});

	let streamPath = $derived(movie && activeFile ? `/api/stream/${movie.id}/${activeFile.id}` : '');

	let absoluteStreamUrl = $derived.by(() => {
		if (!streamPath) return '';
		if (typeof window === 'undefined') return streamPath;
		return `${window.location.origin}${streamPath}`;
	});

	let vlcIntentUrl = $derived.by(() => {
		if (!absoluteStreamUrl) return '#';
		const withoutScheme = absoluteStreamUrl.replace(/^https?:\/\//i, '');
		const scheme = absoluteStreamUrl.startsWith('https') ? 'https' : 'http';
		return `intent://${withoutScheme}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;end`;
	});

	let genericAndroidIntentUrl = $derived.by(() => {
		if (!absoluteStreamUrl) return '#';
		const withoutScheme = absoluteStreamUrl.replace(/^https?:\/\//i, '');
		const scheme = absoluteStreamUrl.startsWith('https') ? 'https' : 'http';
		return `intent://${withoutScheme}#Intent;scheme=${scheme};action=android.intent.action.VIEW;type=video/*;end`;
	});

	async function openWithSystemPrompt() {
		if (!movie || !activeFile || !isHost) return;
		openWithPending = true;
		openWithError = null;
		try {
			const res = await fetch(`/api/admin/movies/${movie.id}/open-with`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ fileId: activeFile.id })
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				openWithError = err.message ?? 'Could not open system Open With prompt';
			}
		} catch {
			openWithError = 'Failed to reach host server';
		} finally {
			openWithPending = false;
		}
	}
</script>

{#if open && movie && activeFile}
	<div
		class="fixed inset-0 z-50 flex flex-col bg-stone-950 dark:bg-dk-bg"
		role="dialog"
		aria-modal="true"
		aria-label="Playing {movie.title}"
	>
		<!-- Top Bar -->
		<div
			class="flex items-center justify-between gap-3 border-b border-lt-border bg-lt-surface px-4 py-3 dark:border-dk-border dark:bg-dk-surface"
		>
			<div class="flex min-w-0 items-center gap-3">
				<button
					type="button"
					onclick={onClose}
					class="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-1.5 text-sm font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
				>
					<ArrowLeft class="h-4 w-4" />
					Back
				</button>
				<div class="min-w-0">
					<h3 class="truncate text-sm font-semibold text-lt-text sm:text-base dark:text-dk-text">
						{movie.title}
					</h3>
					<p class="truncate text-xs text-lt-muted dark:text-dk-muted">
						{activeFile.fileName} • {formatBytes(activeFile.sizeBytes)}
					</p>
				</div>
			</div>

			<button
				type="button"
				onclick={onClose}
				aria-label="Close player"
				class="rounded-lg p-1.5 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
			>
				<X class="h-5 w-5" />
			</button>
		</div>

		<!-- Multi-part switcher if applicable -->
		{#if movie.files.length > 1}
			<div
				class="flex flex-wrap items-center gap-2 border-b border-lt-border bg-lt-bg px-4 py-2 dark:border-dk-border dark:bg-dk-bg"
			>
				<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-muted">
					Video Files:
				</span>
				{#each movie.files as file, idx (file.id)}
					<button
						type="button"
						onclick={() => {
							selectedFileId = file.id;
							forceInlineTry = false;
						}}
						class="rounded-lg px-2.5 py-1 text-xs font-medium transition {file.id === activeFile.id
							? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
							: 'bg-lt-surface text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border'}"
					>
						Part {idx + 1} ({file.extension.toUpperCase()})
					</button>
				{/each}
			</div>
		{/if}

		<!-- Player Surface -->
		<div class="flex flex-1 flex-col items-center justify-center overflow-y-auto p-4">
			{#if activeFile.isNativeBrowserPlayable || forceInlineTry}
				<div
					class="w-full max-w-5xl overflow-hidden rounded-2xl border border-stone-800 bg-black shadow-2xl dark:border-dk-border"
				>
					{#key activeFile.id}
						<!-- svelte-ignore a11y_media_has_caption -->
						<video
							src={streamPath}
							controls
							autoplay
							playsinline
							preload="metadata"
							class="aspect-video w-full bg-black"
						></video>
					{/key}
				</div>
			{:else}
				<!-- Non-native container guidance + prominent external player actions -->
				<div
					class="w-full max-w-xl space-y-5 rounded-2xl border border-lt-accent/40 bg-lt-surface p-6 shadow-2xl dark:border-dk-border dark:bg-dk-surface"
				>
					<div class="flex items-start gap-3">
						<div
							class="rounded-xl bg-lt-accent-soft p-2.5 text-lt-accent-hover dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg"
						>
							<AlertTriangle class="h-6 w-6" />
						</div>
						<div class="space-y-1">
							<h4 class="text-base font-semibold text-lt-text dark:text-dk-text">
								External Player Recommended ({activeFile.extension.toUpperCase()})
							</h4>
							<p class="text-sm leading-relaxed text-lt-text-secondary dark:text-dk-muted">
								Browsers frequently lack native codecs for
								<code
									class="rounded bg-lt-bg px-1.5 py-0.5 text-lt-accent-soft-fg dark:bg-dk-elevated dark:text-dk-accent-soft-fg"
								>
									{activeFile.extension}
								</code>
								files. Choose an external player or open the system picker below for smooth playback with
								seeking.
							</p>
						</div>
					</div>

					{#if openWithError}
						<p
							class="rounded-xl border border-rose-600/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:text-rose-300"
						>
							{openWithError}
						</p>
					{/if}

					<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
						{#if isHost && clientPlatform === 'windows'}
							<button
								type="button"
								disabled={openWithPending}
								onclick={openWithSystemPrompt}
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-accent px-4 py-3 text-sm font-semibold text-lt-accent-fg transition hover:bg-lt-accent-hover disabled:opacity-50 sm:col-span-2 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								<ExternalLink class="h-4 w-4" />
								{openWithPending ? 'Opening Windows Prompt...' : 'Windows Open With...'}
							</button>
							<a
								href={`${streamPath}?playlist=m3u`}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-bg px-4 py-3 text-sm font-semibold text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
							>
								<Play class="h-4 w-4" />
								Stream Playlist (.m3u)
							</a>
						{:else if clientPlatform === 'android'}
							<a
								href={genericAndroidIntentUrl}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-accent px-4 py-3 text-sm font-semibold text-lt-accent-fg transition hover:bg-lt-accent-hover sm:col-span-2 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								<ExternalLink class="h-4 w-4" />
								Open With... (Android Apps)
							</a>
							<a
								href={vlcIntentUrl}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-bg px-4 py-3 text-sm font-semibold text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
							>
								<ExternalLink class="h-4 w-4" />
								Open in VLC
							</a>
						{:else}
							<a
								href={`${streamPath}?playlist=m3u`}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-accent px-4 py-3 text-sm font-semibold text-lt-accent-fg transition hover:bg-lt-accent-hover sm:col-span-2 dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								<ExternalLink class="h-4 w-4" />
								Open Stream Playlist (.m3u)
							</a>
							<a
								href={genericAndroidIntentUrl}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-bg px-4 py-3 text-sm font-semibold text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
							>
								<ExternalLink class="h-4 w-4" />
								Android Open With...
							</a>
							<a
								href={vlcIntentUrl}
								rel="external"
								class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-bg px-4 py-3 text-sm font-semibold text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
							>
								<ExternalLink class="h-4 w-4" />
								VLC (Android)
							</a>
						{/if}

						<a
							href={`${streamPath}?download=1`}
							rel="external"
							download={activeFile.fileName}
							class="inline-flex items-center justify-center gap-2 rounded-xl bg-lt-bg px-4 py-3 text-sm font-semibold text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<Download class="h-4 w-4" />
							Download Video
						</a>
					</div>

					<div
						class="flex flex-wrap items-center justify-end gap-3 border-t border-lt-border pt-4 dark:border-dk-border"
					>
						<button
							type="button"
							onclick={() => (forceInlineTry = true)}
							class="inline-flex items-center gap-1.5 text-xs font-medium text-lt-muted underline hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text"
						>
							<Play class="h-3.5 w-3.5" />
							Try In-Browser Player Anyway
						</button>
					</div>
				</div>
			{/if}

			<!-- Quick External / Download bar below inline player -->
			{#if activeFile.isNativeBrowserPlayable || forceInlineTry}
				<div class="mt-4 flex flex-wrap items-center justify-center gap-2.5">
					{#if isHost && clientPlatform === 'windows'}
						<button
							type="button"
							disabled={openWithPending}
							onclick={openWithSystemPrompt}
							class="inline-flex items-center gap-1.5 rounded-xl bg-stone-800 px-3.5 py-2 text-xs font-medium text-stone-100 ring-1 ring-stone-700 hover:bg-stone-700 disabled:opacity-50 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							Windows Open With...
						</button>
					{:else if clientPlatform === 'android'}
						<a
							href={genericAndroidIntentUrl}
							rel="external"
							class="inline-flex items-center gap-1.5 rounded-xl bg-stone-800 px-3.5 py-2 text-xs font-medium text-stone-100 ring-1 ring-stone-700 hover:bg-stone-700 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							Open With (Android)
						</a>
					{:else}
						<a
							href={`${streamPath}?playlist=m3u`}
							rel="external"
							class="inline-flex items-center gap-1.5 rounded-xl bg-stone-800 px-3.5 py-2 text-xs font-medium text-stone-100 ring-1 ring-stone-700 hover:bg-stone-700 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							Open Stream (.m3u)
						</a>
					{/if}
					<a
						href={`${streamPath}?download=1`}
						rel="external"
						download={activeFile.fileName}
						class="inline-flex items-center gap-1.5 rounded-xl bg-stone-800 px-3.5 py-2 text-xs font-medium text-stone-100 ring-1 ring-stone-700 hover:bg-stone-700 dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
					>
						<Download class="h-3.5 w-3.5" />
						Download
					</a>
				</div>
			{/if}
		</div>
	</div>
{/if}
