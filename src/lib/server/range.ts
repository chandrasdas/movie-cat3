export function parseByteRangeHeader(
	rangeHeader: string,
	fileSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
	if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
	const raw = rangeHeader.slice('bytes='.length).split(',')[0].trim();
	const dashIdx = raw.indexOf('-');
	if (dashIdx === -1) return 'unsatisfiable';

	const startStr = raw.slice(0, dashIdx).trim();
	const endStr = raw.slice(dashIdx + 1).trim();

	if (startStr === '' && endStr === '') return 'unsatisfiable';

	let start: number;
	let end: number;

	if (startStr === '') {
		const suffixLength = Number.parseInt(endStr, 10);
		if (!Number.isFinite(suffixLength) || suffixLength <= 0) return 'unsatisfiable';
		start = Math.max(0, fileSize - suffixLength);
		end = fileSize - 1;
	} else {
		start = Number.parseInt(startStr, 10);
		end = endStr ? Number.parseInt(endStr, 10) : fileSize - 1;
		if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize) {
			return 'unsatisfiable';
		}
		if (end >= fileSize) end = fileSize - 1;
		if (start > end) return 'unsatisfiable';
	}

	return { start, end };
}
