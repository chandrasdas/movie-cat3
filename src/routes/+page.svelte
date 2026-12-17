<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import CheckCircle2 from 'lucide-svelte/icons/circle-check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Film from 'lucide-svelte/icons/film';
	import FolderCog from 'lucide-svelte/icons/folder-cog';
	import Inbox from 'lucide-svelte/icons/inbox';
	import LayoutGrid from 'lucide-svelte/icons/layout-grid';
	import List from 'lucide-svelte/icons/list';
	import Loader2 from 'lucide-svelte/icons/loader-circle';
	import Moon from 'lucide-svelte/icons/moon';
	import Palette from 'lucide-svelte/icons/palette';
	import Play from 'lucide-svelte/icons/play';
	import QrCode from 'lucide-svelte/icons/qr-code';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Search from 'lucide-svelte/icons/search';
	import Settings from 'lucide-svelte/icons/settings';
	import SlidersHorizontal from 'lucide-svelte/icons/sliders-horizontal';
	import Star from 'lucide-svelte/icons/star';
	import Sun from 'lucide-svelte/icons/sun';
	import Users from 'lucide-svelte/icons/users';
	import X from 'lucide-svelte/icons/x';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import type { PageData } from './$types';
	import {
		formatRuntime,
		getProfileInitials,
		truncateSynopsis,
		type DarkSubTheme,
		type FolderDto,
		type LightSubTheme,
		type MovieDto,
		type MovieFileDto,
		type ProfileDto,
		type ScanProgressState,
		type SettingsDto,
		type SortOption,
		type ViewMode
	} from '#lib/shared/types';
	import HeroCarousel from '#lib/components/HeroCarousel.svelte';
	import GenreFilterModal from '#lib/components/GenreFilterModal.svelte';
	import PeopleFilterModal from '#lib/components/PeopleFilterModal.svelte';
	import MovieDetailModal from '#lib/components/MovieDetailModal.svelte';
	import VideoPlayerModal from '#lib/components/VideoPlayerModal.svelte';
	import FixMatchModal from '#lib/components/FixMatchModal.svelte';
	import QueueModal from '#lib/components/QueueModal.svelte';
	import FoldersModal from '#lib/components/FoldersModal.svelte';
	import ProfilesModal from '#lib/components/ProfilesModal.svelte';
	import SettingsModal from '#lib/components/SettingsModal.svelte';

	type OverlayName =
		| 'detail'
		| 'player'
		| 'queue'
		| 'folders'
		| 'profiles'
		| 'settings'
		| 'genre'
		| 'people'
		| 'fixMatch'
		| 'lanQr';

	let { data }: { data: PageData } = $props();

	let isHost = $derived(data.isHost);
	let activeProfile = $state<ProfileDto | null>(null);
	let profiles = $state<ProfileDto[]>([]);
	let movies = $state<MovieDto[]>([]);
	let folders = $state<FolderDto[]>([]);
	let settings = $state<SettingsDto | null>(null);
	let scanState = $state<ScanProgressState | null>(null);
	let lanInfo = $state<PageData['lanInfo']>(null);

	let pendingMovies = $state<MovieDto[]>([]);
	let queuedMovies = $state<MovieDto[]>([]);
	let pendingCount = $state(0);
	let queuedCount = $state(0);

	$effect(() => {
		activeProfile = data.activeProfile;
		profiles = data.profiles;
		movies = data.movies;
		folders = data.folders;
		settings = data.settings;
		scanState = data.scanState;
		lanInfo = data.lanInfo;
		pendingCount = data.pendingCount;
		queuedCount = data.queuedCount;
	});

	// Search, Sort & Filter State
	let searchQuery = $state('');
	let selectedGenres = $state<string[]>([]);
	let genreMatchMode = $state<'any' | 'all'>('any');
	let selectedDirectors = $state<string[]>([]);
	let selectedCast = $state<string[]>([]);
	let selectedYear = $state<string>('');
	let selectedLanguage = $state<string>('');
	let minRating = $state<string>('');
	let selectedWatched = $state<'all' | 'watched' | 'unwatched'>('all');

	const LIGHT_SUBTHEMES: ReadonlyArray<{
		id: LightSubTheme;
		label: string;
		dotClass: string;
		themeColor: string;
	}> = [
		{ id: 'stone', label: 'Warm Stone', dotClass: 'bg-amber-600', themeColor: '#e7e5e4' },
		{ id: 'mist', label: 'Nordic Mist', dotClass: 'bg-teal-700', themeColor: '#dde5ea' },
		{ id: 'rose', label: 'Cinema Rose', dotClass: 'bg-rose-700', themeColor: '#ebe2e4' },
		{ id: 'lavender', label: 'Lavender Linen', dotClass: 'bg-indigo-700', themeColor: '#e2e4f0' }
	];

	const DARK_SUBTHEMES: ReadonlyArray<{
		id: DarkSubTheme;
		label: string;
		dotClass: string;
		themeColor: string;
	}> = [
		{ id: 'obsidian', label: 'Obsidian', dotClass: 'bg-amber-500', themeColor: '#141210' },
		{ id: 'nordic', label: 'Nordic', dotClass: 'bg-teal-400', themeColor: '#0f1418' },
		{ id: 'crimson', label: 'Crimson', dotClass: 'bg-rose-500', themeColor: '#121113' },
		{ id: 'midnight', label: 'Midnight', dotClass: 'bg-indigo-400', themeColor: '#0e0f19' }
	];

	function isLightSubTheme(value: string | null): value is LightSubTheme {
		return value === 'stone' || value === 'mist' || value === 'rose' || value === 'lavender';
	}

	function isDarkSubTheme(value: string | null): value is DarkSubTheme {
		return (
			value === 'obsidian' || value === 'nordic' || value === 'crimson' || value === 'midnight'
		);
	}

	let sortBy = $state<SortOption>('recent');
	let viewMode = $state<ViewMode>('grid');
	let theme = $state<'light' | 'dark'>('light');
	let lightSubTheme = $state<LightSubTheme>('stone');
	let darkSubTheme = $state<DarkSubTheme>('obsidian');
	let themeMenuOpen = $state(false);
	let themeMenuContainer = $state<HTMLDivElement | null>(null);
	let profileMenuOpen = $state(false);
	let profileMenuContainer = $state<HTMLDivElement | null>(null);
	let profileSwitchError = $state<string | null>(null);
	let prefsLoaded = $state(false);

	const activeLightSubTheme = $derived(
		LIGHT_SUBTHEMES.find((item) => item.id === lightSubTheme) ?? LIGHT_SUBTHEMES[0]
	);

	const activeDarkSubTheme = $derived(
		DARK_SUBTHEMES.find((item) => item.id === darkSubTheme) ?? DARK_SUBTHEMES[0]
	);

	function getThemeMetaColor(
		mode: 'light' | 'dark',
		subLight: LightSubTheme,
		subDark: DarkSubTheme
	): string {
		if (mode === 'light') {
			const foundLight = LIGHT_SUBTHEMES.find((item) => item.id === subLight);
			return foundLight ? foundLight.themeColor : '#e7e5e4';
		}
		const foundDark = DARK_SUBTHEMES.find((item) => item.id === subDark);
		return foundDark ? foundDark.themeColor : '#141210';
	}

	function applyTheme(
		next: 'light' | 'dark',
		subLight: LightSubTheme = lightSubTheme,
		subDark: DarkSubTheme = darkSubTheme
	) {
		theme = next;
		lightSubTheme = subLight;
		darkSubTheme = subDark;
		if (typeof document === 'undefined') return;
		document.documentElement.classList.toggle('dark', next === 'dark');
		document.documentElement.setAttribute('data-light-theme', subLight);
		document.documentElement.setAttribute('data-dark-theme', subDark);
		const meta = document.querySelector('meta[name="theme-color"]');
		if (meta) meta.setAttribute('content', getThemeMetaColor(next, subLight, subDark));
		localStorage.setItem('moviecat_theme', next);
		localStorage.setItem('moviecat_light_theme', subLight);
		localStorage.setItem('moviecat_dark_theme', subDark);
	}

	async function persistActiveProfilePrefs(
		patch: Partial<
			Pick<ProfileDto, 'themeMode' | 'lightTheme' | 'darkTheme' | 'sortBy' | 'viewMode'>
		>
	) {
		if (!isHost || !activeProfile) return;
		activeProfile = { ...activeProfile, ...patch };
		profiles = profiles.map((p) => (p.id === activeProfile!.id ? { ...p, ...patch } : p));
		try {
			await fetch(`/api/admin/profiles/${activeProfile.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(patch)
			});
		} catch {
			// Ignore transient save error
		}
	}

	function applyProfilePreferences(profile: ProfileDto) {
		applyTheme(profile.themeMode, profile.lightTheme, profile.darkTheme);
		sortBy = profile.sortBy;
		viewMode = profile.viewMode;
		if (typeof window !== 'undefined') {
			localStorage.setItem('moviecat_sort', profile.sortBy);
			localStorage.setItem('moviecat_view', profile.viewMode);
		}
	}

	function selectLightSubTheme(next: LightSubTheme) {
		applyTheme('light', next, darkSubTheme);
		themeMenuOpen = false;
		void persistActiveProfilePrefs({ themeMode: 'light', lightTheme: next });
	}

	function selectDarkSubTheme(next: DarkSubTheme) {
		applyTheme('dark', lightSubTheme, next);
		themeMenuOpen = false;
		void persistActiveProfilePrefs({ themeMode: 'dark', darkTheme: next });
	}

	function toggleTheme() {
		themeMenuOpen = false;
		const nextMode = theme === 'light' ? 'dark' : 'light';
		applyTheme(nextMode, lightSubTheme, darkSubTheme);
		void persistActiveProfilePrefs({ themeMode: nextMode });
	}

	$effect(() => {
		if ((!themeMenuOpen && !profileMenuOpen) || typeof window === 'undefined') return;
		function handlePointerDown(event: MouseEvent) {
			if (
				themeMenuOpen &&
				themeMenuContainer &&
				event.target instanceof Node &&
				!themeMenuContainer.contains(event.target)
			) {
				themeMenuOpen = false;
			}
			if (
				profileMenuOpen &&
				profileMenuContainer &&
				event.target instanceof Node &&
				!profileMenuContainer.contains(event.target)
			) {
				profileMenuOpen = false;
			}
		}
		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				themeMenuOpen = false;
				profileMenuOpen = false;
			}
		}
		window.addEventListener('mousedown', handlePointerDown);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('mousedown', handlePointerDown);
			window.removeEventListener('keydown', handleKeyDown);
		};
	});

	// Load persisted sort, view mode & theme (synced with active profile on host)
	$effect(() => {
		if (typeof window === 'undefined' || prefsLoaded) return;
		prefsLoaded = true;
		if (data.activeProfile) {
			applyProfilePreferences(data.activeProfile);
			return;
		}
		const savedTheme = localStorage.getItem('moviecat_theme');
		const savedLightSub = localStorage.getItem('moviecat_light_theme');
		const savedDarkSub = localStorage.getItem('moviecat_dark_theme');
		const initialLightSub: LightSubTheme = isLightSubTheme(savedLightSub) ? savedLightSub : 'stone';
		const initialDarkSub: DarkSubTheme = isDarkSubTheme(savedDarkSub) ? savedDarkSub : 'obsidian';
		applyTheme(savedTheme === 'dark' ? 'dark' : 'light', initialLightSub, initialDarkSub);

		const savedSort = localStorage.getItem('moviecat_sort') as SortOption | null;
		const savedView = localStorage.getItem('moviecat_view') as ViewMode | null;
		if (
			savedSort &&
			['recent', 'year_desc', 'year_asc', 'title_asc', 'rating_desc'].includes(savedSort)
		) {
			sortBy = savedSort;
		}
		if (savedView && ['grid', 'list'].includes(savedView)) {
			viewMode = savedView;
		}
	});

	$effect(() => {
		if (typeof window === 'undefined' || !prefsLoaded) return;
		localStorage.setItem('moviecat_sort', sortBy);
		localStorage.setItem('moviecat_view', viewMode);
	});

	// Overlay Stack synced with browser history for Android hardware Back button
	let overlayStack = $state<OverlayName[]>([]);
	let activeMovie = $state<MovieDto | null>(null);
	let activePlayFile = $state<MovieFileDto | null>(null);
	let fixMatchMovie = $state<MovieDto | null>(null);
	let historyDepth = 0;

	function pushOverlay(name: OverlayName) {
		overlayStack = [...overlayStack.filter((o) => o !== name), name];
		if (typeof window !== 'undefined') {
			window.history.pushState({ movieCatDepth: historyDepth + 1 }, '');
			historyDepth += 1;
		}
	}

	function closeTopOverlay(name: OverlayName) {
		if (!overlayStack.includes(name)) return;
		if (
			typeof window !== 'undefined' &&
			historyDepth > 0 &&
			overlayStack[overlayStack.length - 1] === name
		) {
			window.history.back();
		} else {
			overlayStack = overlayStack.filter((o) => o !== name);
		}
	}

	$effect(() => {
		if (typeof window === 'undefined') return;
		const onPopState = () => {
			if (overlayStack.length > 0) {
				overlayStack = overlayStack.slice(0, -1);
				historyDepth = Math.max(0, historyDepth - 1);
			}
		};
		window.addEventListener('popstate', onPopState);
		return () => window.removeEventListener('popstate', onPopState);
	});

	function applyScanState(next: ScanProgressState) {
		if (
			scanState &&
			typeof next.seq === 'number' &&
			typeof scanState.seq === 'number' &&
			next.seq < scanState.seq
		) {
			return;
		}
		const wasActive = Boolean(scanState?.isScanning || scanState?.isEnriching);
		const prevEnriched = scanState?.enrichmentProcessed ?? 0;
		const nowActive = Boolean(next.isScanning || next.isEnriching);
		scanState = next;

		if (wasActive && !nowActive) {
			void refreshLibrary();
			void refreshQueue();
			void refreshFolders();
			void refreshSettings();
		} else if (
			nowActive &&
			next.enrichmentProcessed > 0 &&
			next.enrichmentProcessed !== prevEnriched
		) {
			void refreshQueue();
		}
	}

	// Host SSE stream for live scan / enrichment progress
	$effect(() => {
		if (!isHost || typeof window === 'undefined') return;
		const es = new EventSource('/api/admin/scan/stream');

		es.onmessage = (evt: MessageEvent<string>) => {
			try {
				if (typeof evt.data !== 'string') return;
				const next = JSON.parse(evt.data) as ScanProgressState;
				applyScanState(next);
			} catch {
				// Ignore malformed event
			}
		};

		return () => es.close();
	});

	// Fallback status sync while a scan or enrichment is active (handles fast-fail races or dropped SSE)
	$effect(() => {
		if (!isHost || typeof window === 'undefined') return;
		if (!scanState?.isScanning && !scanState?.isEnriching) return;

		let disposed = false;
		const pollStatus = async () => {
			try {
				const res = await fetch('/api/admin/scan/status');
				if (!res.ok || disposed) return;
				const next = (await res.json()) as ScanProgressState;
				applyScanState(next);
			} catch {
				// Ignore transient network errors
			}
		};

		const initialTimer = setTimeout(() => void pollStatus(), 250);
		const intervalTimer = setInterval(() => void pollStatus(), 1500);
		return () => {
			disposed = true;
			clearTimeout(initialTimer);
			clearInterval(intervalTimer);
		};
	});

	// Data Refreshers
	async function refreshLibrary() {
		const res = await fetch('/api/library');
		if (!res.ok) return;
		const payload = (await res.json()) as {
			activeProfile?: ProfileDto;
			profiles?: ProfileDto[];
			movies: MovieDto[];
			pendingCount: number;
			queuedCount: number;
			lanInfo: typeof lanInfo;
		};
		movies = payload.movies;
		if (payload.activeProfile) activeProfile = payload.activeProfile;
		if (payload.profiles) profiles = payload.profiles;
		if (isHost) {
			pendingCount = payload.pendingCount;
			queuedCount = payload.queuedCount;
			lanInfo = payload.lanInfo;
		}
		if (activeMovie) {
			const updated = movies.find((m) => m.id === activeMovie!.id);
			if (updated) activeMovie = updated;
		}
	}

	async function refreshProfiles() {
		if (!isHost) return;
		const res = await fetch('/api/admin/profiles');
		if (res.ok) {
			const payload = (await res.json()) as {
				profiles: ProfileDto[];
				activeProfileId: string;
			};
			profiles = payload.profiles;
			activeProfile =
				payload.profiles.find((p) => p.id === payload.activeProfileId) ??
				payload.profiles[0] ??
				null;
		}
	}

	async function switchProfile(profileId: string) {
		if (!isHost || profileId === activeProfile?.id) {
			profileMenuOpen = false;
			return;
		}
		profileSwitchError = null;
		const res = await fetch('/api/admin/profiles/switch', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ profileId })
		});
		const payload = (await res.json().catch(() => ({}))) as {
			activeProfile?: ProfileDto;
			profiles?: ProfileDto[];
			message?: string;
		};
		if (!res.ok || !payload.activeProfile) {
			profileSwitchError = payload.message ?? 'Could not switch profile.';
			return;
		}

		profileMenuOpen = false;
		activeProfile = payload.activeProfile;
		if (payload.profiles) profiles = payload.profiles;
		applyProfilePreferences(payload.activeProfile);
		activeMovie = null;
		fixMatchMovie = null;
		resetAllFilters();
		await Promise.all([refreshLibrary(), refreshFolders(), refreshQueue(), refreshSettings()]);
	}

	async function toggleMovieWatched(movie: MovieDto) {
		if (!isHost) return;
		const res = await fetch(`/api/admin/movies/${movie.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ watched: !movie.watched })
		});
		if (!res.ok) return;
		const payload = (await res.json()) as { movie: MovieDto };
		const updated = payload.movie;
		movies = movies.map((m) => (m.id === updated.id ? updated : m));
		if (activeMovie?.id === updated.id) {
			activeMovie = updated;
		}
	}

	async function deleteMovie(movie: MovieDto) {
		if (!isHost) return;
		const res = await fetch(`/api/admin/movies/${movie.id}`, { method: 'DELETE' });
		if (!res.ok) {
			const err = (await res.json().catch(() => ({}))) as { message?: string };
			throw new Error(err.message ?? 'Could not remove movie from library.');
		}
		movies = movies.filter((m) => m.id !== movie.id);
		if (activeMovie?.id === movie.id) {
			activeMovie = null;
			closeTopOverlay('detail');
		}
		await Promise.all([refreshFolders(), refreshProfiles(), refreshSettings()]);
	}

	async function refreshFolders() {
		if (!isHost) return;
		const res = await fetch('/api/admin/folders');
		if (res.ok) {
			const payload = (await res.json()) as { folders: FolderDto[] };
			folders = payload.folders;
		}
		await refreshLibrary();
	}

	async function refreshQueue() {
		if (!isHost) return;
		const res = await fetch('/api/admin/queue');
		if (res.ok) {
			const payload = (await res.json()) as { pending: MovieDto[]; queued: MovieDto[] };
			pendingMovies = payload.pending;
			queuedMovies = payload.queued;
			pendingCount = payload.pending.length;
			queuedCount = payload.queued.length;
		}
		await refreshLibrary();
	}

	async function refreshSettings() {
		if (!isHost) return;
		const res = await fetch('/api/admin/settings');
		if (res.ok) {
			settings = (await res.json()) as SettingsDto;
		}
	}

	async function startScan(folderIds?: string[]) {
		if (!isHost) return;
		const res = await fetch('/api/admin/scan', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ folderIds })
		});
		if (res.ok) {
			const payload = (await res.json()) as { state: ScanProgressState };
			applyScanState(payload.state);
		} else {
			const statusRes = await fetch('/api/admin/scan/status').catch(() => null);
			if (statusRes?.ok) {
				applyScanState((await statusRes.json()) as ScanProgressState);
			}
		}
	}

	async function cancelScan() {
		if (!isHost) return;
		const res = await fetch('/api/admin/scan/cancel', { method: 'POST' });
		if (res.ok) {
			const payload = (await res.json()) as { state: ScanProgressState };
			applyScanState(payload.state);
			await Promise.all([refreshLibrary(), refreshFolders(), refreshQueue()]);
		}
	}

	async function openQueueModal() {
		await refreshQueue();
		pushOverlay('queue');
	}

	async function openFoldersModal() {
		await refreshFolders();
		pushOverlay('folders');
	}

	async function openSettingsModal() {
		await refreshSettings();
		pushOverlay('settings');
	}

	async function openProfilesModal() {
		profileMenuOpen = false;
		await refreshProfiles();
		pushOverlay('profiles');
	}

	function openDetail(movie: MovieDto) {
		activeMovie = movie;
		pushOverlay('detail');
	}

	function openPlayer(movie: MovieDto, file?: MovieFileDto) {
		const targetFile = file ?? movie.files[0];
		if (!targetFile) {
			openDetail(movie);
			return;
		}
		activeMovie = movie;
		activePlayFile = targetFile;
		pushOverlay('player');
	}

	function openFixMatch(movie: MovieDto) {
		fixMatchMovie = movie;
		pushOverlay('fixMatch');
	}

	// Derived Facets & Counts
	let genreCounts = $derived.by(() => {
		const map = new SvelteMap<string, number>();
		for (const m of movies) {
			for (const g of m.genres) {
				map.set(g, (map.get(g) ?? 0) + 1);
			}
		}
		return Array.from(map.entries())
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	});

	let directorCounts = $derived.by(() => {
		const map = new SvelteMap<string, number>();
		for (const m of movies) {
			for (const d of m.directors) {
				map.set(d, (map.get(d) ?? 0) + 1);
			}
		}
		return Array.from(map.entries())
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	});

	let castCounts = $derived.by(() => {
		const map = new SvelteMap<string, number>();
		for (const m of movies) {
			for (const c of m.cast) {
				map.set(c, (map.get(c) ?? 0) + 1);
			}
		}
		return Array.from(map.entries())
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	});

	let availableYears = $derived.by(() => {
		const set = new SvelteSet<number>();
		for (const m of movies) {
			if (m.year) set.add(m.year);
		}
		return Array.from(set).sort((a, b) => b - a);
	});

	let availableLanguages = $derived.by(() => {
		const set = new SvelteSet<string>();
		for (const m of movies) {
			if (m.language) set.add(m.language);
		}
		return Array.from(set).sort((a, b) => a.localeCompare(b));
	});

	// Hero Carousel: 6 most recently added approved movies
	let recentHeroMovies = $derived.by(() => {
		return movies
			.slice()
			.sort((a, b) => (b.approvedAt ?? b.createdAt) - (a.approvedAt ?? a.createdAt))
			.slice(0, 6);
	});

	// Filtered & Sorted Movies
	let filteredMovies = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const minRatingNum = minRating ? Number.parseFloat(minRating) : null;
		const yearNum = selectedYear ? Number.parseInt(selectedYear, 10) : null;

		const filtered = movies.filter((m) => {
			if (q) {
				const haystack = [
					m.title,
					m.originalTitle,
					m.parsedTitle,
					m.synopsis ?? '',
					...m.directors,
					...m.cast
				]
					.join(' ')
					.toLowerCase();
				if (!haystack.includes(q)) return false;
			}

			if (selectedGenres.length > 0) {
				if (genreMatchMode === 'all') {
					if (!selectedGenres.every((g) => m.genres.includes(g))) return false;
				} else {
					if (!selectedGenres.some((g) => m.genres.includes(g))) return false;
				}
			}

			if (selectedDirectors.length > 0) {
				if (!selectedDirectors.some((d) => m.directors.includes(d))) return false;
			}

			if (selectedCast.length > 0) {
				if (!selectedCast.some((c) => m.cast.includes(c))) return false;
			}

			if (yearNum !== null && m.year !== yearNum) return false;
			if (selectedLanguage && m.language !== selectedLanguage) return false;
			if (minRatingNum !== null && (m.rating === null || m.rating < minRatingNum)) return false;
			if (selectedWatched === 'watched' && !m.watched) return false;
			if (selectedWatched === 'unwatched' && m.watched) return false;

			return true;
		});

		filtered.sort((a, b) => {
			if (sortBy === 'recent') {
				return (b.approvedAt ?? b.createdAt) - (a.approvedAt ?? a.createdAt);
			}
			if (sortBy === 'year_desc') {
				return (b.year ?? -1) - (a.year ?? -1) || a.title.localeCompare(b.title);
			}
			if (sortBy === 'year_asc') {
				const ay = a.year ?? 99999;
				const by = b.year ?? 99999;
				return ay - by || a.title.localeCompare(b.title);
			}
			if (sortBy === 'rating_desc') {
				return (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title);
			}
			return a.title.localeCompare(b.title);
		});

		return filtered;
	});

	let isYearSort = $derived(sortBy === 'year_desc' || sortBy === 'year_asc');

	let groupedByYear = $derived.by(() => {
		if (!isYearSort) return [];
		const groups: Array<{ yearLabel: string; movies: MovieDto[] }> = [];
		const map = new SvelteMap<string, MovieDto[]>();

		for (const m of filteredMovies) {
			const key = m.year ? String(m.year) : 'Unknown Year';
			let list = map.get(key);
			if (!list) {
				list = [];
				map.set(key, list);
				groups.push({ yearLabel: key, movies: list });
			}
			list.push(m);
		}
		return groups;
	});

	let hasActiveFilters = $derived(
		searchQuery.trim().length > 0 ||
			selectedGenres.length > 0 ||
			selectedDirectors.length > 0 ||
			selectedCast.length > 0 ||
			selectedYear !== '' ||
			selectedLanguage !== '' ||
			minRating !== '' ||
			selectedWatched !== 'all'
	);

	function resetAllFilters() {
		searchQuery = '';
		selectedGenres = [];
		selectedDirectors = [];
		selectedCast = [];
		selectedYear = '';
		selectedLanguage = '';
		minRating = '';
		selectedWatched = 'all';
	}

	let totalQueueBadge = $derived(pendingCount + queuedCount);
</script>

<div class="min-h-screen bg-lt-bg text-lt-text dark:bg-dk-bg dark:text-dk-text">
	<!-- Sticky Wrap-Safe Header -->
	<header
		class="sticky top-0 z-30 border-b border-lt-border bg-lt-surface/95 backdrop-blur-md dark:border-dk-border dark:bg-dk-bg/90"
	>
		<div
			class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6"
		>
			<!-- Brand -->
			<div class="flex items-center gap-2.5">
				<div
					class="flex h-9 w-9 items-center justify-center rounded-xl bg-lt-accent text-lt-accent-fg shadow-sm dark:bg-dk-accent dark:text-dk-accent-fg"
				>
					<Film class="h-5 w-5" />
				</div>
				<div>
					<h1 class="text-base font-bold tracking-tight text-lt-text sm:text-lg dark:text-dk-text">
						MovieCat
					</h1>
					<p class="text-xs text-lt-muted dark:text-dk-muted">{movies.length} movies</p>
				</div>
			</div>

			<!-- Search Input (wrap-safe) -->
			<div class="order-3 w-full sm:order-2 sm:max-w-md sm:flex-1">
				<div class="relative">
					<Search
						class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-lt-muted dark:text-dk-muted"
					/>
					<input
						type="search"
						bind:value={searchQuery}
						placeholder="Search titles, directors, cast, plots..."
						class="w-full rounded-xl border border-lt-border bg-lt-inset py-2 pr-9 pl-10 text-sm text-lt-text placeholder-lt-subtle focus:border-lt-accent focus:ring-1 focus:ring-lt-accent focus:outline-none dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:placeholder-dk-muted dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					/>
					{#if searchQuery}
						<button
							type="button"
							onclick={() => (searchQuery = '')}
							aria-label="Clear search"
							class="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text"
						>
							<X class="h-4 w-4" />
						</button>
					{/if}
				</div>
			</div>

			<!-- Header Right Actions (Combined Theme + Color Control for all devices + Admin Controls on localhost only) -->
			<div class="order-2 flex flex-wrap items-center gap-1.5 sm:order-3 sm:gap-2">
				{#if isHost && activeProfile}
					<!-- Profile Switcher -->
					<div class="relative" bind:this={profileMenuContainer}>
						<button
							type="button"
							onclick={() => {
								profileSwitchError = null;
								profileMenuOpen = !profileMenuOpen;
							}}
							aria-haspopup="menu"
							aria-expanded={profileMenuOpen}
							title="Active profile: {activeProfile.name}"
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg/80 py-1.5 pr-2.5 pl-1.5 text-xs font-medium text-lt-text ring-1 ring-lt-border transition hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
						>
							<span
								class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lt-accent text-xs font-bold text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg"
							>
								{#if activeProfile.avatarDataUrl}
									<img
										src={activeProfile.avatarDataUrl}
										alt={activeProfile.name}
										class="h-full w-full object-cover"
									/>
								{:else}
									<span>{getProfileInitials(activeProfile.name)}</span>
								{/if}
							</span>
							<span class="hidden max-w-28 truncate sm:inline">{activeProfile.name}</span>
							<ChevronDown class="h-3.5 w-3.5 text-lt-muted dark:text-dk-muted" />
						</button>

						{#if profileMenuOpen}
							<div
								role="menu"
								aria-label="Switch profile"
								class="absolute top-full right-0 z-50 mt-2 w-60 rounded-xl border border-lt-border bg-lt-surface p-1.5 shadow-2xl dark:border-dk-border dark:bg-dk-surface"
							>
								<div class="px-2.5 py-1.5 text-xs font-semibold text-lt-muted dark:text-dk-muted">
									Switch Profile
								</div>
								{#if profileSwitchError}
									<p
										class="mx-2 mb-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs text-rose-800 dark:text-rose-300"
									>
										{profileSwitchError}
									</p>
								{/if}
								<div class="max-h-60 space-y-0.5 overflow-y-auto">
									{#each profiles as prof (prof.id)}
										{@const isCurrent = prof.id === activeProfile.id}
										<button
											type="button"
											role="menuitemradio"
											aria-checked={isCurrent}
											disabled={Boolean(scanState?.isScanning || scanState?.isEnriching)}
											onclick={() => switchProfile(prof.id)}
											class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition disabled:opacity-50 {isCurrent
												? 'bg-lt-elevated text-lt-text ring-1 ring-lt-accent dark:bg-dk-elevated dark:text-dk-text dark:ring-dk-accent'
												: 'text-lt-text-secondary hover:bg-lt-bg hover:text-lt-text dark:text-dk-text dark:hover:bg-dk-elevated/70'}"
										>
											<span class="flex min-w-0 items-center gap-2">
												<span
													class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lt-accent text-xs font-bold text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg"
												>
													{#if prof.avatarDataUrl}
														<img
															src={prof.avatarDataUrl}
															alt={prof.name}
															class="h-full w-full object-cover"
														/>
													{:else}
														<span>{getProfileInitials(prof.name)}</span>
													{/if}
												</span>
												<span class="truncate">{prof.name}</span>
											</span>
											{#if isCurrent}
												<Check
													class="h-3.5 w-3.5 shrink-0 text-lt-accent-hover dark:text-dk-accent-soft-fg"
												/>
											{:else}
												<span class="shrink-0 text-xs text-lt-muted dark:text-dk-muted">
													{prof.movieCount}
												</span>
											{/if}
										</button>
									{/each}
								</div>
								<div class="mt-1.5 border-t border-lt-border pt-1.5 dark:border-dk-border">
									<button
										type="button"
										onclick={openProfilesModal}
										class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-lt-accent-soft-fg hover:bg-lt-bg dark:text-dk-accent-soft-fg dark:hover:bg-dk-elevated"
									>
										<Users class="h-3.5 w-3.5" />
										Manage Profiles &amp; Themes...
									</button>
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<div
					class="relative inline-flex items-center rounded-xl bg-lt-bg/80 ring-1 ring-lt-border dark:bg-dk-surface dark:ring-dk-border"
					bind:this={themeMenuContainer}
				>
					<button
						type="button"
						onclick={toggleTheme}
						aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
						title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
						class="inline-flex items-center gap-1.5 rounded-l-xl px-2.5 py-2 text-xs font-medium text-lt-text transition hover:bg-lt-elevated dark:text-dk-text dark:hover:bg-dk-elevated"
					>
						{#if theme === 'light'}
							<Moon class="h-4 w-4 text-lt-text-secondary" />
							<span class="hidden sm:inline">Dark</span>
						{:else}
							<Sun class="h-4 w-4 text-dk-accent-soft-fg" />
							<span class="hidden sm:inline">Light</span>
						{/if}
					</button>

					<span aria-hidden="true" class="h-5 w-px bg-lt-border dark:bg-dk-border"></span>

					<button
						type="button"
						onclick={() => (themeMenuOpen = !themeMenuOpen)}
						aria-haspopup="menu"
						aria-expanded={themeMenuOpen}
						aria-label={theme === 'light'
							? `Light theme color: ${activeLightSubTheme.label}`
							: `Dark theme color: ${activeDarkSubTheme.label}`}
						title={theme === 'light'
							? `Light theme color: ${activeLightSubTheme.label}`
							: `Dark theme color: ${activeDarkSubTheme.label}`}
						class="inline-flex items-center gap-1.5 rounded-r-xl px-2.5 py-2 text-xs font-medium text-lt-text transition hover:bg-lt-elevated dark:text-dk-text dark:hover:bg-dk-elevated"
					>
						<Palette class="h-4 w-4 text-lt-muted dark:text-dk-muted" />
						<span
							class="h-2.5 w-2.5 rounded-full {theme === 'light'
								? activeLightSubTheme.dotClass
								: activeDarkSubTheme.dotClass}"
						></span>
					</button>

					{#if themeMenuOpen}
						<div
							role="menu"
							aria-label={theme === 'light' ? 'Light theme palette' : 'Dark theme palette'}
							class="absolute top-full right-0 z-50 mt-2 w-48 rounded-xl border border-lt-border bg-lt-surface p-1.5 shadow-2xl dark:border-dk-border dark:bg-dk-surface"
						>
							{#if theme === 'light'}
								{#each LIGHT_SUBTHEMES as st (st.id)}
									<button
										type="button"
										role="menuitemradio"
										aria-checked={lightSubTheme === st.id}
										onclick={() => selectLightSubTheme(st.id)}
										class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition {lightSubTheme ===
										st.id
											? 'bg-lt-elevated text-lt-text ring-1 ring-lt-accent'
											: 'text-lt-muted hover:bg-lt-bg hover:text-lt-text'}"
									>
										<span class="flex items-center gap-2">
											<span class="h-2.5 w-2.5 shrink-0 rounded-full {st.dotClass}"></span>
											<span>{st.label}</span>
											{#if st.id === 'stone'}
												<span class="text-xs font-normal text-lt-muted">(Default)</span>
											{/if}
										</span>
										{#if lightSubTheme === st.id}
											<Check class="h-3.5 w-3.5 shrink-0 text-lt-accent-hover" />
										{/if}
									</button>
								{/each}
							{:else}
								{#each DARK_SUBTHEMES as st (st.id)}
									<button
										type="button"
										role="menuitemradio"
										aria-checked={darkSubTheme === st.id}
										onclick={() => selectDarkSubTheme(st.id)}
										class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition {darkSubTheme ===
										st.id
											? 'bg-dk-elevated text-dk-text ring-1 ring-dk-accent'
											: 'text-dk-muted hover:bg-dk-elevated/70 hover:text-dk-text'}"
									>
										<span class="flex items-center gap-2">
											<span class="h-2.5 w-2.5 shrink-0 rounded-full {st.dotClass}"></span>
											<span>{st.label}</span>
											{#if st.id === 'obsidian'}
												<span class="text-xs font-normal text-dk-muted">(Default)</span>
											{/if}
										</span>
										{#if darkSubTheme === st.id}
											<Check class="h-3.5 w-3.5 shrink-0 text-dk-accent-soft-fg" />
										{/if}
									</button>
								{/each}
							{/if}
						</div>
					{/if}
				</div>

				{#if isHost}
					<button
						type="button"
						onclick={openFoldersModal}
						class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg/80 px-3 py-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
					>
						<FolderCog class="h-4 w-4 text-sky-700 dark:text-sky-400" />
						<span class="hidden md:inline">Folders</span>
					</button>

					<button
						type="button"
						onclick={openQueueModal}
						class="relative inline-flex items-center gap-1.5 rounded-xl bg-lt-bg/80 px-3 py-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
					>
						<Inbox class="h-4 w-4 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
						<span class="hidden md:inline">Queue</span>
						{#if totalQueueBadge > 0}
							<span
								class="rounded-full bg-lt-accent px-1.5 py-0.5 text-xs leading-none font-bold text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg"
							>
								{totalQueueBadge}
							</span>
						{/if}
					</button>

					<button
						type="button"
						disabled={scanState?.isScanning}
						onclick={() => startScan()}
						title="Scan enabled folders"
						class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/15 px-3 py-2 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-600/30 hover:bg-emerald-600/25 disabled:opacity-50 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30 dark:hover:bg-emerald-500/25"
					>
						<RefreshCw class="h-4 w-4 {scanState?.isScanning ? 'animate-spin' : ''}" />
						<span class="hidden md:inline">Scan</span>
					</button>

					{#if lanInfo?.lanUrl}
						<button
							type="button"
							onclick={() => pushOverlay('lanQr')}
							title="Mobile / TV Wi-Fi QR Code"
							class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg/80 px-3 py-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
						>
							<QrCode class="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
							<span class="hidden lg:inline">LAN QR</span>
						</button>
					{/if}

					<button
						type="button"
						onclick={openSettingsModal}
						aria-label="Settings"
						class="inline-flex items-center gap-1.5 rounded-xl bg-lt-bg/80 p-2 text-xs font-medium text-lt-text ring-1 ring-lt-border hover:bg-lt-elevated dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated"
					>
						<Settings class="h-4 w-4 text-lt-text-secondary dark:text-dk-text" />
					</button>
				{/if}
			</div>
		</div>

		<!-- Host Live Scan Banner -->
		{#if isHost && scanState && (scanState.isScanning || scanState.isEnriching)}
			<div
				class="border-t border-lt-border bg-lt-bg/80 px-4 py-2 dark:border-dk-border dark:bg-dk-surface/95"
			>
				<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
					<div class="flex min-w-0 items-center gap-2">
						<Loader2
							class="h-3.5 w-3.5 shrink-0 animate-spin text-lt-accent-hover dark:text-dk-accent-soft-fg"
						/>
						<span class="truncate text-lt-text dark:text-dk-text">
							{scanState.currentItem || 'Scanning library...'} ({scanState.percent}%)
						</span>
					</div>
					<div class="flex items-center gap-3">
						<button
							type="button"
							onclick={cancelScan}
							class="rounded-lg bg-rose-600/15 px-2.5 py-1 font-semibold text-rose-800 hover:bg-rose-600/25 dark:bg-rose-500/20 dark:text-rose-300"
						>
							Stop Scan
						</button>
						<button
							type="button"
							onclick={openFoldersModal}
							class="font-semibold text-lt-accent-soft-fg hover:underline dark:text-dk-accent-soft-fg"
						>
							View Live Progress
						</button>
					</div>
				</div>
			</div>
		{/if}
	</header>

	<!-- Main Content -->
	<main class="mx-auto max-w-7xl px-4 py-5 sm:px-6">
		<!-- Hero Carousel (hidden during active search) -->
		{#if !searchQuery.trim() && recentHeroMovies.length > 0}
			<HeroCarousel
				movies={recentHeroMovies}
				onSelectMovie={openDetail}
				onPlayMovie={(m: MovieDto) => openPlayer(m)}
			/>
		{/if}

		<!-- Filter & Sort Toolbar -->
		<section class="mb-5 space-y-3">
			<div class="flex flex-wrap items-center justify-between gap-2.5">
				<div class="flex flex-wrap items-center gap-2">
					<!-- Genre Modal Trigger -->
					<button
						type="button"
						onclick={() => pushOverlay('genre')}
						class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ring-1 transition {selectedGenres.length >
						0
							? 'bg-lt-accent-soft text-lt-accent-soft-fg ring-lt-accent/40 dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-accent/40'
							: 'bg-lt-surface text-lt-text ring-lt-border hover:bg-lt-inset dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated'}"
					>
						<SlidersHorizontal class="h-3.5 w-3.5" />
						Filter by Genre
						{#if selectedGenres.length > 0}
							<span
								class="rounded-full bg-lt-accent px-1.5 py-0.5 text-xs leading-none text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg"
							>
								{selectedGenres.length}
							</span>
						{/if}
					</button>

					<!-- Director & Cast Modal Trigger -->
					<button
						type="button"
						onclick={() => pushOverlay('people')}
						class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ring-1 transition {selectedDirectors.length +
							selectedCast.length >
						0
							? 'bg-sky-500/20 text-sky-900 ring-sky-600/40 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/40'
							: 'bg-lt-surface text-lt-text ring-lt-border hover:bg-lt-inset dark:bg-dk-surface dark:text-dk-text dark:ring-dk-border dark:hover:bg-dk-elevated'}"
					>
						<Users class="h-3.5 w-3.5" />
						Director &amp; Cast
						{#if selectedDirectors.length + selectedCast.length > 0}
							<span
								class="rounded-full bg-sky-700 px-1.5 py-0.5 text-xs leading-none text-lt-accent-fg dark:bg-sky-400 dark:text-dk-bg"
							>
								{selectedDirectors.length + selectedCast.length}
							</span>
						{/if}
					</button>

					<!-- Year Dropdown -->
					<select
						aria-label="Filter by release year"
						bind:value={selectedYear}
						class="rounded-xl border-lt-border bg-lt-surface py-2 pr-8 pl-3 text-xs font-medium text-lt-text focus:border-lt-accent focus:ring-lt-accent dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					>
						<option value="">All Years</option>
						{#each availableYears as yr (yr)}
							<option value={String(yr)}>{yr}</option>
						{/each}
					</select>

					<!-- Language Dropdown -->
					<select
						aria-label="Filter by language"
						bind:value={selectedLanguage}
						class="rounded-xl border-lt-border bg-lt-surface py-2 pr-8 pl-3 text-xs font-medium text-lt-text focus:border-lt-accent focus:ring-lt-accent dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					>
						<option value="">All Languages</option>
						{#each availableLanguages as lang (lang)}
							<option value={lang}>{lang}</option>
						{/each}
					</select>

					<!-- Minimum Rating Dropdown -->
					<select
						aria-label="Filter by minimum rating"
						bind:value={minRating}
						class="rounded-xl border-lt-border bg-lt-surface py-2 pr-8 pl-3 text-xs font-medium text-lt-text focus:border-lt-accent focus:ring-lt-accent dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					>
						<option value="">Any Rating</option>
						<option value="8">8.0+ Rating</option>
						<option value="7">7.0+ Rating</option>
						<option value="6">6.0+ Rating</option>
					</select>

					<!-- Watched Status Dropdown -->
					<select
						aria-label="Filter by watched status"
						bind:value={selectedWatched}
						class="rounded-xl border-lt-border bg-lt-surface py-2 pr-8 pl-3 text-xs font-medium text-lt-text focus:border-lt-accent focus:ring-lt-accent dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					>
						<option value="all">All Watch Status</option>
						<option value="watched">Watched</option>
						<option value="unwatched">Unwatched</option>
					</select>

					{#if hasActiveFilters}
						<button
							type="button"
							onclick={resetAllFilters}
							class="inline-flex items-center gap-1 rounded-xl bg-lt-elevated px-3 py-2 text-xs font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border dark:hover:text-dk-text"
						>
							<RotateCcw class="h-3.5 w-3.5" />
							Reset
						</button>
					{/if}
				</div>

				<!-- Sort & View Toggle -->
				<div class="flex items-center gap-2">
					<select
						aria-label="Sort movies"
						bind:value={sortBy}
						onchange={() => void persistActiveProfilePrefs({ sortBy })}
						class="rounded-xl border-lt-border bg-lt-surface py-2 pr-8 pl-3 text-xs font-medium text-lt-text focus:border-lt-accent focus:ring-lt-accent dark:border-dk-border dark:bg-dk-surface dark:text-dk-text dark:focus:border-dk-accent dark:focus:ring-dk-accent"
					>
						<option value="recent">Recently Added</option>
						<option value="year_desc">Year (Newest)</option>
						<option value="year_asc">Year (Oldest)</option>
						<option value="title_asc">Title (A–Z)</option>
						<option value="rating_desc">Rating (Highest)</option>
					</select>

					<div
						class="inline-flex rounded-xl bg-lt-surface p-1 ring-1 ring-lt-border dark:bg-dk-surface dark:ring-dk-border"
					>
						<button
							type="button"
							onclick={() => {
								viewMode = 'grid';
								void persistActiveProfilePrefs({ viewMode: 'grid' });
							}}
							aria-label="Grid view"
							class="rounded-lg p-1.5 transition {viewMode === 'grid'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							<LayoutGrid class="h-4 w-4" />
						</button>
						<button
							type="button"
							onclick={() => {
								viewMode = 'list';
								void persistActiveProfilePrefs({ viewMode: 'list' });
							}}
							aria-label="List view"
							class="rounded-lg p-1.5 transition {viewMode === 'list'
								? 'bg-lt-accent text-lt-accent-fg dark:bg-dk-accent dark:text-dk-accent-fg'
								: 'text-lt-muted hover:text-lt-text dark:text-dk-muted dark:hover:text-dk-text'}"
						>
							<List class="h-4 w-4" />
						</button>
					</div>
				</div>
			</div>

			<!-- Active Selected Filter Chips Only -->
			{#if selectedGenres.length > 0 || selectedDirectors.length > 0 || selectedCast.length > 0}
				<div class="flex flex-wrap items-center gap-1.5">
					{#if selectedGenres.length > 1}
						<span class="text-xs text-lt-muted dark:text-dk-muted">
							Genres ({genreMatchMode === 'all' ? 'AND' : 'OR'}):
						</span>
					{/if}
					{#each selectedGenres as genre (genre)}
						<button
							type="button"
							onclick={() => (selectedGenres = selectedGenres.filter((g) => g !== genre))}
							class="inline-flex items-center gap-1 rounded-full bg-lt-accent-soft px-2.5 py-1 text-xs font-medium text-lt-accent-soft-fg ring-1 ring-lt-accent/30 hover:bg-lt-accent-soft dark:bg-dk-accent-soft dark:text-dk-accent-soft-fg dark:ring-dk-accent/30 dark:hover:bg-dk-accent/25"
						>
							{genre}
							<X class="h-3 w-3" />
						</button>
					{/each}

					{#each selectedDirectors as dir (dir)}
						<button
							type="button"
							onclick={() => (selectedDirectors = selectedDirectors.filter((d) => d !== dir))}
							class="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-1 text-xs font-medium text-sky-900 ring-1 ring-sky-600/30 hover:bg-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30 dark:hover:bg-sky-500/25"
						>
							Dir: {dir}
							<X class="h-3 w-3" />
						</button>
					{/each}

					{#each selectedCast as actor (actor)}
						<button
							type="button"
							onclick={() => (selectedCast = selectedCast.filter((c) => c !== actor))}
							class="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-900 ring-1 ring-emerald-600/30 hover:bg-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30 dark:hover:bg-emerald-500/25"
						>
							Cast: {actor}
							<X class="h-3 w-3" />
						</button>
					{/each}
				</div>
			{/if}
		</section>

		<!-- Gallery Body -->
		{#if movies.length === 0}
			<div
				class="rounded-2xl border border-dashed border-lt-border bg-lt-surface/80 px-6 py-16 text-center dark:border-dk-border dark:bg-dk-surface/40"
			>
				<Film class="mx-auto mb-3 h-10 w-10 text-lt-subtle dark:text-dk-muted" />
				<h2 class="text-lg font-semibold text-lt-text dark:text-dk-text">
					Your Movie Gallery is Empty
				</h2>
				{#if isHost}
					<p class="mx-auto mt-1 max-w-md text-sm text-lt-muted dark:text-dk-muted">
						Add your local movie folders, run a disk scan, and review discovered titles in the
						Import Queue to publish them here.
					</p>
					<div class="mt-5 flex flex-wrap justify-center gap-3">
						<button
							type="button"
							onclick={openFoldersModal}
							class="inline-flex items-center gap-2 rounded-xl bg-lt-accent px-4 py-2.5 text-sm font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
						>
							<FolderCog class="h-4 w-4" />
							Manage Library Folders
						</button>
						{#if totalQueueBadge > 0}
							<button
								type="button"
								onclick={openQueueModal}
								class="inline-flex items-center gap-2 rounded-xl bg-lt-bg px-4 py-2.5 text-sm font-medium text-lt-text hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-text dark:hover:bg-dk-border"
							>
								<Inbox class="h-4 w-4 text-lt-accent-hover dark:text-dk-accent-soft-fg" />
								Review Queue ({totalQueueBadge})
							</button>
						{/if}
					</div>
				{:else}
					<p class="mt-1 text-sm text-lt-muted dark:text-dk-muted">
						Ask the host PC to scan and approve movies into the library.
					</p>
				{/if}
			</div>
		{:else if filteredMovies.length === 0}
			<div
				class="rounded-2xl border border-lt-border bg-lt-surface/80 px-6 py-14 text-center dark:border-dk-border dark:bg-dk-surface/40"
			>
				<p class="text-sm text-lt-text-secondary dark:text-dk-text">
					No movies match your current search or filters.
				</p>
				<button
					type="button"
					onclick={resetAllFilters}
					class="mt-3 rounded-xl bg-lt-bg px-4 py-2 text-xs font-semibold text-lt-accent-soft-fg hover:bg-lt-elevated dark:bg-dk-elevated dark:text-dk-accent-soft-fg dark:hover:bg-dk-border"
				>
					Reset Filters
				</button>
			</div>
		{:else if isYearSort}
			<!-- Grouped by Year with Horizontal Line Separators -->
			<div class="space-y-8">
				{#each groupedByYear as group (group.yearLabel)}
					<section class="space-y-4">
						<div class="flex items-center gap-3">
							<h2
								class="shrink-0 text-sm font-bold tracking-wide text-lt-accent-soft-fg sm:text-base dark:text-dk-accent-soft-fg"
							>
								{group.yearLabel}
							</h2>
							<div class="h-px flex-1 bg-lt-elevated dark:bg-dk-elevated"></div>
							<span class="shrink-0 text-xs font-medium text-lt-muted dark:text-dk-muted">
								{group.movies.length}
								{group.movies.length === 1 ? 'movie' : 'movies'}
							</span>
						</div>

						{#if viewMode === 'grid'}
							<div
								class="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
							>
								{#each group.movies as movie (movie.id)}
									<div
										class="group relative flex flex-col overflow-hidden rounded-2xl border border-lt-border bg-lt-surface shadow-sm transition hover:border-lt-accent/50 hover:shadow-md dark:border-dk-border dark:bg-dk-surface/80 dark:hover:border-dk-accent/40"
									>
										<button
											type="button"
											onclick={() => openDetail(movie)}
											class="poster-aspect relative w-full overflow-hidden bg-lt-bg text-left focus:outline-none dark:bg-dk-elevated"
										>
											{#if movie.posterUrl}
												<img
													src={movie.posterUrl}
													alt={movie.title}
													loading="lazy"
													class="h-full w-full object-cover transition duration-300 group-hover:scale-105"
												/>
											{:else}
												<div
													class="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-lt-muted dark:text-dk-muted"
												>
													<Film class="h-8 w-8 text-lt-subtle dark:text-dk-muted" />
													<span
														class="line-clamp-3 text-xs font-medium text-lt-text-secondary dark:text-dk-text"
													>
														{movie.title}
													</span>
												</div>
											{/if}

											{#if movie.rating !== null}
												<span
													class="absolute top-2 left-2 inline-flex items-center gap-1 rounded-lg bg-stone-900/85 px-2 py-0.5 text-xs font-semibold text-amber-300 backdrop-blur dark:bg-dk-bg/85 dark:text-dk-accent-soft-fg"
												>
													<Star class="h-3 w-3 fill-amber-400 text-amber-400" />
													{movie.rating.toFixed(1)}
												</span>
											{/if}

											{#if movie.isMissing}
												<span
													title="Missing from PC / Device"
													class="absolute top-2 right-2 rounded-lg bg-rose-600/90 px-2 py-0.5 text-xs font-semibold text-white"
												>
													Missing
												</span>
											{/if}

											{#if movie.watched}
												<span
													title="Watched"
													class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-emerald-700/90 px-2 py-0.5 text-xs font-semibold text-white backdrop-blur"
												>
													<CheckCircle2 class="h-3 w-3" />
													Watched
												</span>
											{/if}
										</button>

										<div class="flex flex-1 flex-col justify-between gap-1.5 p-3">
											<button
												type="button"
												onclick={() => openDetail(movie)}
												class="text-left focus:outline-none"
											>
												<h3
													class="line-clamp-2 text-sm font-semibold text-lt-text group-hover:text-lt-accent-hover dark:text-dk-text dark:group-hover:text-dk-accent-soft-fg"
												>
													{movie.title}
												</h3>
											</button>
											<div
												class="flex items-center justify-between gap-2 text-xs text-lt-muted dark:text-dk-muted"
											>
												<span>{movie.year ?? '—'}</span>
												{#if movie.files.length > 0 && !movie.isMissing}
													<button
														type="button"
														onclick={() => openPlayer(movie)}
														aria-label="Play {movie.title}"
														class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2 py-1 text-xs font-medium text-lt-accent-soft-fg hover:bg-lt-accent hover:text-lt-accent-fg dark:bg-dk-elevated dark:text-dk-accent-soft-fg dark:hover:bg-dk-accent dark:hover:text-dk-accent-fg"
													>
														<Play class="h-3 w-3 fill-current" />
														Play
													</button>
												{/if}
											</div>
										</div>
									</div>
								{/each}
							</div>
						{:else}
							<div class="space-y-2.5">
								{#each group.movies as movie (movie.id)}
									<div
										class="flex items-center gap-4 rounded-2xl border border-lt-border bg-lt-surface p-3 shadow-sm transition hover:border-lt-accent/50 dark:border-dk-border dark:bg-dk-surface/70 dark:hover:border-dk-accent/40"
									>
										<button
											type="button"
											onclick={() => openDetail(movie)}
											class="poster-aspect w-16 shrink-0 overflow-hidden rounded-xl bg-lt-bg sm:w-20 dark:bg-dk-elevated"
										>
											{#if movie.posterUrl}
												<img
													src={movie.posterUrl}
													alt={movie.title}
													loading="lazy"
													class="h-full w-full object-cover"
												/>
											{:else}
												<div
													class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
												>
													<Film class="h-6 w-6" />
												</div>
											{/if}
										</button>

										<button
											type="button"
											onclick={() => openDetail(movie)}
											class="min-w-0 flex-1 space-y-1 text-left"
										>
											<div class="flex flex-wrap items-center gap-2">
												<h3
													class="truncate text-sm font-semibold text-lt-text sm:text-base dark:text-dk-text"
												>
													{movie.title}
												</h3>
												{#if movie.year}
													<span class="text-xs text-lt-muted dark:text-dk-muted">
														({movie.year})
													</span>
												{/if}
												{#if movie.rating !== null}
													<span
														class="inline-flex items-center gap-1 text-xs font-semibold text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
													>
														<Star
															class="h-3.5 w-3.5 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
														/>
														{movie.rating.toFixed(1)}
													</span>
												{/if}
												{#if movie.watched}
													<span
														class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300"
													>
														<CheckCircle2 class="h-3 w-3" />
														Watched
													</span>
												{/if}
												{#if movie.isMissing}
													<span
														class="rounded bg-rose-500/15 px-2 py-0.5 text-xs text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
													>
														Missing from PC / Device
													</span>
												{/if}
											</div>
											{#if movie.genres.length > 0 || movie.runtimeMinutes}
												<p class="truncate text-xs text-lt-muted dark:text-dk-muted">
													{[
														movie.runtimeMinutes ? formatRuntime(movie.runtimeMinutes) : null,
														movie.genres.join(', ')
													]
														.filter(Boolean)
														.join(' • ')}
												</p>
											{/if}
											{#if movie.synopsis}
												<p class="line-clamp-2 text-xs text-lt-text-secondary dark:text-dk-text">
													{truncateSynopsis(movie.synopsis, 140)}
												</p>
											{/if}
										</button>

										{#if movie.files.length > 0 && !movie.isMissing}
											<button
												type="button"
												onclick={() => openPlayer(movie)}
												class="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-lt-accent px-3.5 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
											>
												<Play class="h-3.5 w-3.5 fill-current" />
												Play
											</button>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
					</section>
				{/each}
			</div>
		{:else if viewMode === 'grid'}
			<!-- Continuous Grid -->
			<div
				class="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
			>
				{#each filteredMovies as movie (movie.id)}
					<div
						class="group relative flex flex-col overflow-hidden rounded-2xl border border-lt-border bg-lt-surface shadow-sm transition hover:border-lt-accent/50 hover:shadow-md dark:border-dk-border dark:bg-dk-surface/80 dark:hover:border-dk-accent/40"
					>
						<button
							type="button"
							onclick={() => openDetail(movie)}
							class="poster-aspect relative w-full overflow-hidden bg-lt-bg text-left focus:outline-none dark:bg-dk-elevated"
						>
							{#if movie.posterUrl}
								<img
									src={movie.posterUrl}
									alt={movie.title}
									loading="lazy"
									class="h-full w-full object-cover transition duration-300 group-hover:scale-105"
								/>
							{:else}
								<div
									class="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-lt-muted dark:text-dk-muted"
								>
									<Film class="h-8 w-8 text-lt-subtle dark:text-dk-muted" />
									<span
										class="line-clamp-3 text-xs font-medium text-lt-text-secondary dark:text-dk-text"
									>
										{movie.title}
									</span>
								</div>
							{/if}

							{#if movie.rating !== null}
								<span
									class="absolute top-2 left-2 inline-flex items-center gap-1 rounded-lg bg-stone-900/85 px-2 py-0.5 text-xs font-semibold text-amber-300 backdrop-blur dark:bg-dk-bg/85 dark:text-dk-accent-soft-fg"
								>
									<Star class="h-3 w-3 fill-amber-400 text-amber-400" />
									{movie.rating.toFixed(1)}
								</span>
							{/if}

							{#if movie.isMissing}
								<span
									title="Missing from PC / Device"
									class="absolute top-2 right-2 rounded-lg bg-rose-600/90 px-2 py-0.5 text-xs font-semibold text-white"
								>
									Missing
								</span>
							{/if}

							{#if movie.watched}
								<span
									title="Watched"
									class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-emerald-700/90 px-2 py-0.5 text-xs font-semibold text-white backdrop-blur"
								>
									<CheckCircle2 class="h-3 w-3" />
									Watched
								</span>
							{/if}
						</button>

						<div class="flex flex-1 flex-col justify-between gap-1.5 p-3">
							<button
								type="button"
								onclick={() => openDetail(movie)}
								class="text-left focus:outline-none"
							>
								<h3
									class="line-clamp-2 text-sm font-semibold text-lt-text group-hover:text-lt-accent-hover dark:text-dk-text dark:group-hover:text-dk-accent-soft-fg"
								>
									{movie.title}
								</h3>
							</button>
							<div
								class="flex items-center justify-between gap-2 text-xs text-lt-muted dark:text-dk-muted"
							>
								<span>{movie.year ?? '—'}</span>
								{#if movie.files.length > 0 && !movie.isMissing}
									<button
										type="button"
										onclick={() => openPlayer(movie)}
										aria-label="Play {movie.title}"
										class="inline-flex items-center gap-1 rounded-lg bg-lt-bg px-2 py-1 text-xs font-medium text-lt-accent-soft-fg hover:bg-lt-accent hover:text-lt-accent-fg dark:bg-dk-elevated dark:text-dk-accent-soft-fg dark:hover:bg-dk-accent dark:hover:text-dk-accent-fg"
									>
										<Play class="h-3 w-3 fill-current" />
										Play
									</button>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<!-- Continuous List -->
			<div class="space-y-2.5">
				{#each filteredMovies as movie (movie.id)}
					<div
						class="flex items-center gap-4 rounded-2xl border border-lt-border bg-lt-surface p-3 shadow-sm transition hover:border-lt-accent/50 dark:border-dk-border dark:bg-dk-surface/70 dark:hover:border-dk-accent/40"
					>
						<button
							type="button"
							onclick={() => openDetail(movie)}
							class="poster-aspect w-16 shrink-0 overflow-hidden rounded-xl bg-lt-bg sm:w-20 dark:bg-dk-elevated"
						>
							{#if movie.posterUrl}
								<img
									src={movie.posterUrl}
									alt={movie.title}
									loading="lazy"
									class="h-full w-full object-cover"
								/>
							{:else}
								<div
									class="flex h-full w-full items-center justify-center text-lt-subtle dark:text-dk-muted"
								>
									<Film class="h-6 w-6" />
								</div>
							{/if}
						</button>

						<button
							type="button"
							onclick={() => openDetail(movie)}
							class="min-w-0 flex-1 space-y-1 text-left"
						>
							<div class="flex flex-wrap items-center gap-2">
								<h3
									class="truncate text-sm font-semibold text-lt-text sm:text-base dark:text-dk-text"
								>
									{movie.title}
								</h3>
								{#if movie.year}
									<span class="text-xs text-lt-muted dark:text-dk-muted">({movie.year})</span>
								{/if}
								{#if movie.rating !== null}
									<span
										class="inline-flex items-center gap-1 text-xs font-semibold text-lt-accent-soft-fg dark:text-dk-accent-soft-fg"
									>
										<Star
											class="h-3.5 w-3.5 fill-lt-accent-icon text-lt-accent-icon dark:fill-dk-accent-soft-fg dark:text-dk-accent-soft-fg"
										/>
										{movie.rating.toFixed(1)}
									</span>
								{/if}
								{#if movie.watched}
									<span
										class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300"
									>
										<CheckCircle2 class="h-3 w-3" />
										Watched
									</span>
								{/if}
								{#if movie.isMissing}
									<span
										class="rounded bg-rose-500/15 px-2 py-0.5 text-xs text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
									>
										Missing from PC / Device
									</span>
								{/if}
							</div>
							{#if movie.genres.length > 0 || movie.runtimeMinutes}
								<p class="truncate text-xs text-lt-muted dark:text-dk-muted">
									{[
										movie.runtimeMinutes ? formatRuntime(movie.runtimeMinutes) : null,
										movie.genres.join(', ')
									]
										.filter(Boolean)
										.join(' • ')}
								</p>
							{/if}
							{#if movie.synopsis}
								<p class="line-clamp-2 text-xs text-lt-text-secondary dark:text-dk-text">
									{truncateSynopsis(movie.synopsis, 140)}
								</p>
							{/if}
						</button>

						{#if movie.files.length > 0 && !movie.isMissing}
							<button
								type="button"
								onclick={() => openPlayer(movie)}
								class="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-lt-accent px-3.5 py-2 text-xs font-semibold text-lt-accent-fg hover:bg-lt-accent-hover dark:bg-dk-accent dark:text-dk-accent-fg dark:hover:bg-dk-accent-hover"
							>
								<Play class="h-3.5 w-3.5 fill-current" />
								Play
							</button>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</main>
</div>

<!-- Filter Modals -->
<GenreFilterModal
	open={overlayStack.includes('genre')}
	genres={genreCounts}
	{selectedGenres}
	matchMode={genreMatchMode}
	onApply={(genres: string[], mode: 'any' | 'all') => {
		selectedGenres = genres;
		genreMatchMode = mode;
	}}
	onClose={() => closeTopOverlay('genre')}
/>

<PeopleFilterModal
	open={overlayStack.includes('people')}
	directors={directorCounts}
	castList={castCounts}
	{selectedDirectors}
	{selectedCast}
	onApply={(dirs: string[], cast: string[]) => {
		selectedDirectors = dirs;
		selectedCast = cast;
	}}
	onClose={() => closeTopOverlay('people')}
/>

<!-- Detail & Player -->
<MovieDetailModal
	open={overlayStack.includes('detail')}
	movie={activeMovie}
	{isHost}
	onClose={() => closeTopOverlay('detail')}
	onPlayFile={(m: MovieDto, f: MovieFileDto) => openPlayer(m, f)}
	onFilterByDirector={(name: string) => {
		selectedDirectors = [name];
		closeTopOverlay('detail');
	}}
	onFilterByCast={(name: string) => {
		selectedCast = [name];
		closeTopOverlay('detail');
	}}
	onOpenEdit={(m: MovieDto) => openFixMatch(m)}
	onToggleWatched={toggleMovieWatched}
	onDeleteMovie={deleteMovie}
/>

<VideoPlayerModal
	open={overlayStack.includes('player')}
	movie={activeMovie}
	initialFile={activePlayFile}
	{isHost}
	onClose={() => closeTopOverlay('player')}
/>

<!-- Host-Only Modals -->
{#if isHost}
	<FoldersModal
		open={overlayStack.includes('folders')}
		{folders}
		{scanState}
		onClose={() => closeTopOverlay('folders')}
		onFoldersChanged={refreshFolders}
		onStartScan={startScan}
		onCancelScan={cancelScan}
		onOpenQueue={openQueueModal}
	/>

	<QueueModal
		open={overlayStack.includes('queue')}
		pending={pendingMovies}
		queued={queuedMovies}
		onClose={() => closeTopOverlay('queue')}
		onRefresh={refreshQueue}
		onOpenFixMatch={(m: MovieDto) => openFixMatch(m)}
	/>

	<FixMatchModal
		open={overlayStack.includes('fixMatch')}
		movie={fixMatchMovie}
		onClose={() => closeTopOverlay('fixMatch')}
		onUpdated={async (updated: MovieDto) => {
			if (activeMovie?.id === updated.id) activeMovie = updated;
			await refreshQueue();
			await refreshLibrary();
		}}
	/>

	<ProfilesModal
		open={overlayStack.includes('profiles')}
		{profiles}
		activeProfileId={activeProfile?.id ?? ''}
		scanActive={Boolean(scanState?.isScanning || scanState?.isEnriching)}
		onClose={() => closeTopOverlay('profiles')}
		onSwitchProfile={switchProfile}
		onProfilesChanged={async (nextProfiles: ProfileDto[], nextActive?: ProfileDto) => {
			profiles = nextProfiles;
			if (nextActive) {
				const switched = nextActive.id !== activeProfile?.id;
				activeProfile = nextActive;
				applyProfilePreferences(nextActive);
				if (switched) {
					activeMovie = null;
					fixMatchMovie = null;
					resetAllFilters();
				}
			}
			await Promise.all([refreshLibrary(), refreshFolders(), refreshQueue(), refreshSettings()]);
		}}
		onRestored={async (result: { activeProfile?: ProfileDto; profiles?: ProfileDto[] }) => {
			if (result.profiles) profiles = result.profiles;
			if (result.activeProfile) {
				activeProfile = result.activeProfile;
				applyProfilePreferences(result.activeProfile);
				activeMovie = null;
				fixMatchMovie = null;
				resetAllFilters();
			}
			await Promise.all([refreshLibrary(), refreshFolders(), refreshQueue(), refreshSettings()]);
		}}
	/>

	<SettingsModal
		open={overlayStack.includes('settings')}
		{settings}
		{lanInfo}
		{activeProfile}
		onClose={() => closeTopOverlay('settings')}
		onSettingsUpdated={refreshSettings}
		onLibraryRestored={async (result?: { activeProfile?: ProfileDto; profiles?: ProfileDto[] }) => {
			if (result?.profiles) profiles = result.profiles;
			if (result?.activeProfile) {
				activeProfile = result.activeProfile;
				applyProfilePreferences(result.activeProfile);
				activeMovie = null;
				fixMatchMovie = null;
				resetAllFilters();
			}
			await Promise.all([refreshFolders(), refreshQueue(), refreshSettings()]);
		}}
	/>

	<!-- Quick LAN QR Modal -->
	{#if overlayStack.includes('lanQr') && lanInfo?.lanUrl}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-sm dark:bg-black/75"
			role="dialog"
			aria-modal="true"
			aria-label="LAN Mobile Access QR Code"
		>
			<div
				class="w-full max-w-sm space-y-4 rounded-2xl border border-lt-border bg-lt-surface p-6 text-center shadow-2xl dark:border-dk-border dark:bg-dk-surface"
			>
				<div class="flex items-center justify-between">
					<h3 class="text-base font-semibold text-lt-text dark:text-dk-text">
						Wi-Fi Mobile &amp; TV Access
					</h3>
					<button
						type="button"
						onclick={() => closeTopOverlay('lanQr')}
						aria-label="Close"
						class="rounded-lg p-1 text-lt-muted hover:bg-lt-bg hover:text-lt-text dark:text-dk-muted dark:hover:bg-dk-elevated dark:hover:text-dk-text"
					>
						<X class="h-5 w-5" />
					</button>
				</div>
				{#if lanInfo.qrDataUrl}
					<div
						class="mx-auto inline-block overflow-hidden rounded-2xl border border-lt-border bg-lt-surface p-3 shadow-sm dark:border-transparent"
					>
						<img src={lanInfo.qrDataUrl} alt="Scan to open on phone" class="h-48 w-48" />
					</div>
				{/if}
				<p
					class="rounded-xl bg-lt-bg px-3 py-2 font-mono text-sm font-semibold text-lt-accent-soft-fg ring-1 ring-lt-border dark:bg-dk-bg dark:text-dk-accent-soft-fg dark:ring-transparent"
				>
					{lanInfo.lanUrl}
				</p>
				<p class="text-xs text-lt-muted dark:text-dk-muted">
					Open on any phone, tablet, or TV on the same Wi-Fi. Admin controls are hidden remotely.
				</p>
			</div>
		</div>
	{/if}
{/if}
