/**
 * "Zwiebeln, Äpfel, Brot und 6 mehr". Seit 2026-12-13 an einer Stelle,
 * für die Kacheln unter Heute und die Morgenmitteilung.
 */
export function aufzaehlen(namen: string[], hoechstens: number): string {
	const rest = namen.length - hoechstens;
	return `${namen.slice(0, hoechstens).join(', ')}${rest > 0 ? ` und ${rest} mehr` : ''}`;
}
