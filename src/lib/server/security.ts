import os from 'node:os';
import { json, type RequestEvent } from '@sveltejs/kit';
import QRCode from 'qrcode';

const LOCALHOST_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Strictly checks the TCP client socket address for localhost.
 * Does NOT trust Host or X-Forwarded-For headers.
 */
export function isLocalhostAddress(address: string | undefined | null): boolean {
	if (!address) return false;
	const normalized = address.trim().toLowerCase();
	return LOCALHOST_IPS.has(normalized);
}

export function isLocalhostEvent(event: RequestEvent): boolean {
	try {
		const addr = event.getClientAddress();
		return isLocalhostAddress(addr);
	} catch {
		return false;
	}
}

export function forbidIfRemote(event: RequestEvent): Response | null {
	if (!isLocalhostEvent(event)) {
		return json(
			{ message: 'Forbidden: Admin actions are restricted to the host PC (localhost).' },
			{ status: 403 }
		);
	}
	return null;
}

function isVirtualInterface(name: string): boolean {
	const lower = name.toLowerCase();
	return (
		lower.includes('vethernet') ||
		lower.includes('wsl') ||
		lower.includes('docker') ||
		lower.includes('vmware') ||
		lower.includes('virtualbox') ||
		lower.includes('vbox') ||
		lower.includes('hyper-v') ||
		lower.includes('loopback') ||
		lower.includes('tailscale')
	);
}

function isPrivateLanIpv4(ip: string): boolean {
	if (ip.startsWith('192.168.')) return true;
	if (ip.startsWith('10.')) return true;
	const parts = ip.split('.').map(Number);
	return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

export function getBestLanIp(): string | null {
	const nets = os.networkInterfaces();
	const candidates: Array<{ ip: string; score: number }> = [];

	for (const [name, list] of Object.entries(nets)) {
		if (!list) continue;
		for (const net of list) {
			if (net.family !== 'IPv4' || net.internal) continue;
			let score = 0;
			if (!isVirtualInterface(name)) score += 10;
			if (name.toLowerCase().includes('wi-fi') || name.toLowerCase().includes('wlan')) score += 6;
			if (name.toLowerCase().includes('ethernet')) score += 4;
			if (isPrivateLanIpv4(net.address)) score += 5;
			if (net.address.startsWith('192.168.')) score += 3;
			candidates.push({ ip: net.address, score });
		}
	}

	candidates.sort((a, b) => b.score - a.score);
	return candidates[0]?.ip ?? null;
}

export interface LanAccessInfo {
	lanIp: string | null;
	lanUrl: string | null;
	qrDataUrl: string | null;
}

export async function getLanAccessInfo(url: URL): Promise<LanAccessInfo> {
	const lanIp = getBestLanIp();
	if (!lanIp) {
		return { lanIp: null, lanUrl: null, qrDataUrl: null };
	}

	const port = url.port ? `:${url.port}` : '';
	const lanUrl = `${url.protocol}//${lanIp}${port}`;
	const qrDataUrl = await QRCode.toDataURL(lanUrl, {
		margin: 1,
		width: 220,
		color: {
			dark: '#1c1917',
			light: '#f5f5f4'
		}
	});

	return { lanIp, lanUrl, qrDataUrl };
}
