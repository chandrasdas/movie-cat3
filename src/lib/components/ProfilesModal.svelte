<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import Download from 'lucide-svelte/icons/download';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import Moon from 'lucide-svelte/icons/moon';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import Sun from 'lucide-svelte/icons/sun';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import Upload from 'lucide-svelte/icons/upload';
	import UserCheck from 'lucide-svelte/icons/user-check';
	import Users from 'lucide-svelte/icons/users';
	import X from 'lucide-svelte/icons/x';
	import {
		getProfileInitials,
		type DarkSubTheme,
		type LightSubTheme,
		type ProfileDto,
		type SortOption,
		type ThemeMode,
		type ViewMode
	} from '#lib/shared/types';

	const LIGHT_THEMES: ReadonlyArray<{ id: LightSubTheme; label: string; dotClass: string }> = [
		{ id: 'stone', label: 'Warm Stone', dotClass: 'bg-amber-600' },
		{ id: 'mist', label: 'Nordic Mist', dotClass: 'bg-teal-700' },
		{ id: 'rose', label: 'Cinema Rose', dotClass: 'bg-rose-700' },
		{ id: 'lavender', label: 'Lavender Linen', dotClass: 'bg-indigo-700' }
	];

	const DARK_THEMES: ReadonlyArray<{ id: DarkSubTheme; label: string; dotClass: string }> = [
		{ id: 'obsidian', label: 'Obsidian', dotClass: 'bg-amber-500' },
		{ id: 'nordic', label: 'Nordic', dotClass: 'bg-teal-400' },
		{ id: 'crimson', label: 'Crimson', dotClass: 'bg-rose-500' },
		{ id: 'midnight', label: 'Midnight', dotClass: 'bg-indigo-400' }
	];

	let {
		open,
		profiles,
		activeProfileId,
		scanActive = false,
		onClose,
		onSwitchProfile,
		onProfilesChanged,
		onRestored
	}: {
		open: boolean;
		profiles: ProfileDto[];
		activeProfileId: string;
		scanActive?: boolean;
		onClose: () => void;
		onSwitchProfile: (profileId: string) => Promise<void>;
		onProfilesChanged: (profiles: ProfileDto[], activeProfile?: ProfileDto) => Promise<void>;
		onRestored: (payload: { activeProfile?: ProfileDto; profiles?: ProfileDto[] }) => Promise<void>;
	} = $props();

	let editorMode = $state<'none' | 'create' | 'edit'>('none');
	let editingProfileId = $state<string | null>(null);
	let formName = $state('');
	let formAvatar = $state<string | null>(null);
	let formThemeMode = $state<ThemeMode>('light');
	let formLightTheme = $state<LightSubTheme>('stone');
	let formDarkTheme = $state<DarkSubTheme>('obsidian');
	let formSortBy = $state<SortOption>('recent');
	let formViewMode = $state<ViewMode>('grid');
	let formSwitchOnCreate = $state(true);

	let busy = $state(false);
	let confirmDeleteId = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	let pendingImportJson = $state<string | null>(null);
	let pendingImportSummary = $state<{
		profileName: string;
		moviesCount: number;
		foldersCount: number;
	} | null>(null);

	function startCreate() {
		editorMode = 'create';
		editingProfileId = null;
		formName = '';
		formAvatar = null;
		formThemeMode = 'light';
		formLightTheme = 'stone';
		formDarkTheme = 'obsidian';
		formSortBy = 'recent';
		formViewMode = 'grid';
		formSwitchOnCreate = true;
		errorMessage = null;
		statusMessage = null;
	}

	function startEdit(profile: ProfileDto) {
		editorMode = 'edit';
		editingProfileId = profile.id;
		formName = profile.name;
		formAvatar = profile.avatarDataUrl;
		formThemeMode = profile.themeMode;
		formLightTheme = profile.lightTheme;
		formDarkTheme = profile.darkTheme;
		formSortBy = profile.sortBy;
		formViewMode = profile.viewMode;
		errorMessage = null;
		statusMessage = null;
	}

	function cancelEditor() {
		editorMode = 'none';
		editingProfileId = null;
	}

	async function resizeAvatarFile(file: File): Promise<string> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(new Error('Could not read image file.'));
			reader.onload = () => {
				const img = new Image();
				img.onerror = () => reject(new Error('Unsupported image format.'));
				img.onload = () => {
					const maxDim = 192;
					const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
					const width = Math.max(1, Math.round(img.width * scale));
					const height = Math.max(1, Math.round(img.height * scale));
					const canvas = document.createElement('canvas');
					canvas.width = width;
					canvas.height = height;
					const ctx = canvas.getContext('2d');
					if (!ctx) {
						reject(new Error('Canvas context unavailable.'));
						return;
					}
					ctx.drawImage(img, 0, 0, width, height);
					resolve(canvas.toDataURL('image/webp', 0.86));
				};
				if (typeof reader.result !== 'string') {
					reject(new Error('Could not read image data URL.'));
					return;
				}
				img.src = reader.result;
			};
			reader.readAsDataURL(file);
		});
	}

	async function handleAvatarChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		errorMessage = null;
		try {
			formAvatar = await resizeAvatarFile(file);
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to load image.';
		} finally {
			input.value = '';
		}
	}

	async function submitProfileForm(e: Event) {
		e.preventDefault();
		if (!formName.trim() || busy) return;
		busy = true;
		errorMessage = null;
		statusMessage = null;

		try {
			if (editorMode === 'create') {
				const res = await fetch('/api/admin/profiles', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: formName.trim(),
						avatarDataUrl: formAvatar,
						themeMode: formThemeMode,
						lightTheme: formLightTheme,
						darkTheme: formDarkTheme,
						sortBy: formSortBy,
						viewMode: formViewMode,
						switchTo: formSwitchOnCreate
					})
				});
				const data = (await res.json().catch(() => ({}))) as {
					profile?: ProfileDto;
					profiles?: ProfileDto[];
					message?: string;
				};
				if (!res.ok) throw new Error(data.message ?? 'Could not create profile.');
				if (data.profiles) {
					await onProfilesChanged(data.profiles, formSwitchOnCreate ? data.profile : undefined);
				}
				statusMessage = `Created profile "${formName.trim()}".`;
				editorMode = 'none';
			} else if (editorMode === 'edit' && editingProfileId) {
				const res = await fetch(`/api/admin/profiles/${editingProfileId}`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: formName.trim(),
						avatarDataUrl: formAvatar,
						themeMode: formThemeMode,
						lightTheme: formLightTheme,
						darkTheme: formDarkTheme,
						sortBy: formSortBy,
						viewMode: formViewMode
					})
				});
				const data = (await res.json().catch(() => ({}))) as {
					profile?: ProfileDto;
					profiles?: ProfileDto[];
					message?: string;
				};
				if (!res.ok) throw new Error(data.message ?? 'Could not update profile.');
				if (data.profiles) {
					await onProfilesChanged(
						data.profiles,
						editingProfileId === activeProfileId ? data.profile : undefined
					);
				}
				statusMessage = `Updated profile "${formName.trim()}".`;
				editorMode = 'none';
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Profile save failed.';
		} finally {
			busy = false;
		}
	}

	async function handleDeleteProfile(profile: ProfileDto) {
		if (busy) return;
		busy = true;
		errorMessage = null;
		statusMessage = null;
		try {
			const res = await fetch(`/api/admin/profiles/${profile.id}`, { method: 'DELETE' });
			const data = (await res.json().catch(() => ({}))) as {
				profiles?: ProfileDto[];
				message?: string;
			};
			if (!res.ok) throw new Error(data.message ?? 'Could not delete profile.');
			confirmDeleteId = null;
			if (data.profiles) {
				const nextActive = data.profiles.find((p) => p.id === activeProfileId) ?? data.profiles[0];
				await onProfilesChanged(data.profiles, nextActive);
			}
			statusMessage = `Deleted profile "${profile.name}".`;
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Delete failed.';
		} finally {
			busy = false;
		}
	}

	async function handleFileSelected(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		errorMessage = null;
		statusMessage = null;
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
				await executeRestore(text, 'current');
			}
		} catch {
			errorMessage = 'Invalid backup JSON file.';
		} finally {
			input.value = '';
		}
	}

	async function executeRestore(jsonText: string, mode: 'profile' | 'current') {
		busy = true;
		errorMessage = null;
		statusMessage = null;
		try {
			const res = await fetch(`/api/admin/backup?mode=${mode}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: jsonText
			});
			const data = (await res.json().catch(() => ({}))) as {
				moviesImported?: number;
				foldersImported?: number;
				profileName?: string;
				activeProfile?: ProfileDto;
				profiles?: ProfileDto[];
				message?: string;
			};
			if (!res.ok) throw new Error(data.message ?? 'Restore failed.');
			pendingImportJson = null;
			pendingImportSummary = null;
			statusMessage = `Restored ${data.moviesImported ?? 0} movie(s) and ${data.foldersImported ?? 0} new folder(s) into "${data.profileName ?? 'profile'}".`;
			await onRestored({ activeProfile: data.activeProfile, profiles: data.profiles });
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Restore failed.';
		} finally {
			busy = false;
		}
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-40 flex items-end justify-center bg-stone-950/45 backdrop-blur-sm sm:items-center sm:p-4 dark:bg-black/75"
		role="dialog"
		aria-modal="true"
		aria-label="Manage Profiles"
	>
		<div
			class="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-lt-surface shadow-2xl sm:h-auto sm:max-h-screen sm:rounded-2xl sm:border sm:border-lt-border dark:bg-dk-surface dark:sm:border-dk-border"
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
					<Users class="h-5 w-5 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
					<h3 class="text-base font-semibold text-lt-text dark:text-dk-text">
						Profiles &amp; Theme Libraries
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

			<div class="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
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
				{#if scanActive}
					<div
						class="rounded-xl border border-lt-accent/30 bg-lt-accent-soft/45 p-3 text-xs text-lt-accent-soft-fg dark:border-dk-accent/30 dark:text-dk-accent-soft-fg"
					>
						A library scan or enrichment is currently running. Switching or deleting profiles is
						paused until it completes.
					</div>
				{/if}

				<!-- Action Bar -->
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="text-xs text-lt-muted dark:text-dk-muted">
						Each profile saves its own movie library, selected folders, watched statuses, and theme
						colors.
					</p>
					<div class="flex flex-wrap items-center gap-2">
						<label
							class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-lt-bg px-3 py-2 text-xs font-semibold text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-border"
						>
							<Upload class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
							Restore Profile JSON
							<input
								type="file"
								accept=".json,application/json"
								class="hidden"
								disabled={busy || scanActive}
								onchange={handleFileSelected}
							/>
						</label>
						<button
							type="button"
							onclick={startCreate}
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent px-3.5 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
						>
							<Plus class="h-3.5 w-3.5" />
							New Profile
						</button>
					</div>
				</div>

				<!-- Pending v2 Backup Restore Choice -->
				{#if pendingImportSummary && pendingImportJson}
					<div
						class="space-y-3 rounded-2xl border border-lt-accent/40 bg-lt-accent-soft/35 p-4 dark:border-dk-accent/40 dark:bg-dk-accent-soft/40"
					>
						<p class="text-xs font-semibold text-lt-text dark:text-dk-text">
							Ready to restore backup for profile "{pendingImportSummary.profileName}" ({pendingImportSummary.moviesCount}
							movies, {pendingImportSummary.foldersCount} folders)
						</p>
						<div class="flex flex-wrap gap-2">
							<button
								type="button"
								disabled={busy || scanActive}
								onclick={() => executeRestore(pendingImportJson!, 'profile')}
								class="rounded-xl bg-lt-accent px-3.5 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
							>
								Restore &amp; Switch to Profile
							</button>
							<button
								type="button"
								disabled={busy}
								onclick={() => executeRestore(pendingImportJson!, 'current')}
								class="rounded-xl bg-lt-bg px-3.5 py-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border"
							>
								Merge into Current Profile
							</button>
							<button
								type="button"
								onclick={() => {
									pendingImportJson = null;
									pendingImportSummary = null;
								}}
								class="rounded-xl px-3 py-2 text-xs font-medium text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text"
							>
								Cancel
							</button>
						</div>
					</div>
				{/if}

				<!-- Create / Edit Form -->
				{#if editorMode !== 'none'}
					<form
						onsubmit={submitProfileForm}
						class="space-y-4 rounded-2xl border border-lt-border bg-lt-inset p-4 dark:border-dk-border dark:bg-dk-bg/60"
					>
						<div class="flex items-center justify-between">
							<h4 class="text-sm font-semibold text-lt-text dark:text-dk-text">
								{editorMode === 'create' ? 'Create New Profile' : 'Edit Profile'}
							</h4>
							<button
								type="button"
								onclick={cancelEditor}
								class="text-xs font-medium text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text"
							>
								Cancel
							</button>
						</div>

						<div class="flex flex-col gap-4 sm:flex-row sm:items-center">
							<!-- Avatar Preview -->
							<div class="flex items-center gap-3">
								<div
									class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lt-accent text-lg font-bold text-lt-accent-fg ring-2 ring-lt-border dark:bg-dk-accent dark:text-dk-accent-fg dark:ring-dk-border"
								>
									{#if formAvatar}
										<img src={formAvatar} alt="Profile avatar" class="h-full w-full object-cover" />
									{:else}
										<span>{getProfileInitials(formName || 'Profile')}</span>
									{/if}
								</div>
								<div class="flex flex-col gap-1.5">
									<label
										class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-lt-bg px-3 py-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-border"
									>
										<ImagePlus class="h-3.5 w-3.5" />
										{formAvatar ? 'Change Picture' : 'Upload Picture'}
										<input
											type="file"
											accept="image/*"
											class="hidden"
											onchange={handleAvatarChange}
										/>
									</label>
									{#if formAvatar}
										<button
											type="button"
											onclick={() => (formAvatar = null)}
											class="text-left text-xs text-rose-700 hover:underline dark:text-rose-400"
										>
											Use Initials Instead
										</button>
									{/if}
								</div>
							</div>

							<!-- Name Input -->
							<label class="block flex-1 space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Profile Name
								</span>
								<input
									type="text"
									required
									maxlength="60"
									bind:value={formName}
									placeholder="e.g. Palash, Family, Kids"
									class="w-full rounded-xl border border-lt-border bg-lt-surface px-3.5 py-2 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent"
								/>
							</label>
						</div>

						<!-- Theme & Color Palette -->
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<div class="space-y-1.5">
								<span class="block text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Default Mode
								</span>
								<div class="grid grid-cols-2 gap-1.5">
									<button
										type="button"
										onclick={() => (formThemeMode = 'light')}
										class="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ring-1 transition {formThemeMode ===
										'light'
											? 'bg-lt-accent text-lt-accent-fg ring-lt-accent dark:bg-dk-accent dark:text-dk-accent-fg'
											: 'bg-lt-surface text-lt-text ring-lt-border dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border'}"
									>
										<Sun class="h-3.5 w-3.5" />
										Light
									</button>
									<button
										type="button"
										onclick={() => (formThemeMode = 'dark')}
										class="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ring-1 transition {formThemeMode ===
										'dark'
											? 'bg-lt-accent text-lt-accent-fg ring-lt-accent dark:bg-dk-accent dark:text-dk-accent-fg'
											: 'bg-lt-surface text-lt-text ring-lt-border dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border'}"
									>
										<Moon class="h-3.5 w-3.5" />
										Dark
									</button>
								</div>
							</div>

							<div class="space-y-1.5">
								<span class="block text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Light Color Theme
								</span>
								<div class="grid grid-cols-2 gap-1.5">
									{#each LIGHT_THEMES as lt (lt.id)}
										<button
											type="button"
											onclick={() => (formLightTheme = lt.id)}
											class="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition {formLightTheme ===
											lt.id
												? 'bg-lt-elevated text-lt-text ring-lt-accent dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-accent'
												: 'bg-lt-surface text-lt-muted ring-lt-border dark:bg-dk-surface dark:text-dk-muted dark:ring-dk-border'}"
										>
											<span class="h-2.5 w-2.5 shrink-0 rounded-full {lt.dotClass}"></span>
											<span class="truncate">{lt.label}</span>
										</button>
									{/each}
								</div>
							</div>

							<div class="space-y-1.5">
								<span class="block text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Dark Color Theme
								</span>
								<div class="grid grid-cols-2 gap-1.5">
									{#each DARK_THEMES as dt (dt.id)}
										<button
											type="button"
											onclick={() => (formDarkTheme = dt.id)}
											class="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition {formDarkTheme ===
											dt.id
												? 'bg-lt-elevated text-lt-text ring-lt-accent dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-accent'
												: 'bg-lt-surface text-lt-muted ring-lt-border dark:bg-dk-surface dark:text-dk-muted dark:ring-dk-border'}"
										>
											<span class="h-2.5 w-2.5 shrink-0 rounded-full {dt.dotClass}"></span>
											<span class="truncate">{dt.label}</span>
										</button>
									{/each}
								</div>
							</div>
						</div>

						<!-- Sort & View Defaults -->
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Default Sort
								</span>
								<select
									bind:value={formSortBy}
									class="w-full rounded-xl border border-lt-border bg-lt-surface px-3 py-2 text-xs text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text"
								>
									<option value="recent">Recently Added</option>
									<option value="year_desc">Year (Newest)</option>
									<option value="year_asc">Year (Oldest)</option>
									<option value="title_asc">Title (A–Z)</option>
									<option value="rating_desc">Rating (Highest)</option>
								</select>
							</label>

							<label class="block space-y-1">
								<span class="text-xs font-medium text-lt-text-secondary dark:text-dk-text">
									Default View Mode
								</span>
								<select
									bind:value={formViewMode}
									class="w-full rounded-xl border border-lt-border bg-lt-surface px-3 py-2 text-xs text-lt-text focus:border-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text"
								>
									<option value="grid">Grid View</option>
									<option value="list">List View</option>
								</select>
							</label>
						</div>

						<div class="flex flex-wrap items-center justify-between gap-3 pt-1">
							{#if editorMode === 'create'}
								<label
									class="inline-flex items-center gap-2 text-xs text-lt-text dark:text-dk-text"
								>
									<input
										type="checkbox"
										bind:checked={formSwitchOnCreate}
										disabled={scanActive}
										class="rounded border-lt-border text-lt-accent focus:ring-lt-accent dark:border-dk-border"
									/>
									Switch to this profile right away
								</label>
							{:else}
								<span></span>
							{/if}

							<button
								type="submit"
								disabled={busy || !formName.trim()}
								class="inline-flex items-center gap-1.5 rounded-xl bg-lt-accent px-4 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
							>
								<Check class="h-3.5 w-3.5" />
								{editorMode === 'create' ? 'Create Profile' : 'Save Changes'}
							</button>
						</div>
					</form>
				{/if}

				<!-- Profile List -->
				<div class="space-y-2.5">
					{#each profiles as profile (profile.id)}
						{@const isActive = profile.id === activeProfileId}
						{@const lightDot =
							LIGHT_THEMES.find((t) => t.id === profile.lightTheme)?.dotClass ?? 'bg-amber-600'}
						{@const darkDot =
							DARK_THEMES.find((t) => t.id === profile.darkTheme)?.dotClass ?? 'bg-amber-500'}
						<div
							class="flex flex-col justify-between gap-3 rounded-2xl border p-3.5 sm:flex-row sm:items-center {isActive
								? 'border-lt-accent/60 bg-lt-accent-soft/25 dark:border-dk-accent/50 dark:bg-dk-accent-soft/25'
								: 'border-lt-border bg-lt-inset dark:border-dk-border dark:bg-dk-bg/60'}"
						>
							<div class="flex min-w-0 items-center gap-3">
								<div
									class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lt-accent text-sm font-bold text-lt-accent-fg ring-1 ring-lt-border dark:bg-dk-accent dark:text-dk-accent-fg dark:ring-dk-border"
								>
									{#if profile.avatarDataUrl}
										<img
											src={profile.avatarDataUrl}
											alt={profile.name}
											class="h-full w-full object-cover"
										/>
									{:else}
										<span>{getProfileInitials(profile.name)}</span>
									{/if}
								</div>
								<div class="min-w-0 space-y-0.5">
									<div class="flex flex-wrap items-center gap-2">
										<span class="truncate text-sm font-semibold text-lt-text dark:text-dk-text">
											{profile.name}
										</span>
										{#if isActive}
											<span
												class="rounded-full bg-lt-accent px-2 py-0.5 text-xs font-semibold text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg"
											>
												Active
											</span>
										{/if}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-lt-bg px-2 py-0.5 text-xs text-lt-muted dark:bg-dk-elevated dark:text-dk-muted"
										>
											<span
												class="h-2 w-2 rounded-full {profile.themeMode === 'light'
													? lightDot
													: darkDot}"
											></span>
											{profile.themeMode === 'light' ? 'Light' : 'Dark'}
										</span>
									</div>
									<p class="text-xs text-lt-muted dark:text-dk-muted">
										{profile.movieCount} approved movie(s) • {profile.folderCount} folder(s)
									</p>
								</div>
							</div>

							<div class="flex flex-wrap items-center gap-1.5">
								{#if !isActive}
									<button
										type="button"
										disabled={busy || scanActive}
										onclick={() => onSwitchProfile(profile.id)}
										class="inline-flex items-center gap-1 rounded-lg bg-lt-accent px-3 py-1.5 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover disabled:opacity-50 dark:bg-dk-accent dark:text-dk-accent-fg"
									>
										<UserCheck class="h-3.5 w-3.5" />
										Switch
									</button>
								{/if}
								<button
									type="button"
									disabled={busy}
									onclick={() => startEdit(profile)}
									class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
								>
									<Pencil class="h-3.5 w-3.5" />
									Edit
								</button>
								<a
									href="/api/admin/backup?profileId={encodeURIComponent(profile.id)}"
									rel="external"
									title="Export this profile as JSON"
									class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2.5 py-1.5 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
								>
									<Download class="h-3.5 w-3.5 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
									Export
								</a>
								{#if profiles.length > 1}
									{#if confirmDeleteId === profile.id}
										<button
											type="button"
											disabled={busy || scanActive}
											onclick={() => handleDeleteProfile(profile)}
											class="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
										>
											Confirm Delete
										</button>
										<button
											type="button"
											onclick={() => (confirmDeleteId = null)}
											class="rounded-lg bg-lt-bg px-2 py-1.5 text-xs text-lt-muted hover:text-lt-text dark:bg-dk-elevated dark:text-dk-muted"
										>
											Cancel
										</button>
									{:else}
										<button
											type="button"
											disabled={busy || scanActive}
											onclick={() => (confirmDeleteId = profile.id)}
											aria-label="Delete profile {profile.name}"
											class="rounded-lg bg-rose-500/15 p-1.5 text-rose-800 hover:bg-rose-500/25 disabled:opacity-50 dark:text-rose-300"
										>
											<Trash2 class="h-4 w-4" />
										</button>
									{/if}
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
{/if}
