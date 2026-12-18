/** Restzeit eines Timers: 522 → „8:42“, 3725 → „1:02:05“. */
export function uhr(sek: number): string {
	const h = Math.floor(sek / 3600);
	const m = Math.floor((sek % 3600) / 60);
	const s = sek % 60;
	const zwei = (n: number) => String(n).padStart(2, '0');
	return h > 0 ? `${h}:${zwei(m)}:${zwei(s)}` : `${m}:${zwei(s)}`;
}
