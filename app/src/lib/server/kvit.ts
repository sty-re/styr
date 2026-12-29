/**
 * Verbindung mit Kvit, der App neben Paperless (2026-12-26): Sie liest
 * Kassenbons und räumt sie hier ein (kassenbon.ts, docs/kassenbon.md).
 *
 * Anders als bei Pleje (verbund.ts) geht alles in eine Richtung: Kvit fragt,
 * Styr antwortet. Styr braucht deshalb keinen Schlüssel von dort, und ob die
 * Verbindung gilt, entscheidet sich allein hier: an dem Schlüssel, mit dem
 * Kvit hereinkommt. Wird er widerrufen, sind beide weg.
 *
 * Den Schlüssel hat jemand von Hand angelegt, und Kvit meldet sich damit an
 * (`kvit_annehmen`). Oder eine der beiden Apps hat bei der anderen angeklopft
 * (klopfen.ts). Dann stellt Styr ihn selbst aus, und er öffnet nur, was ein
 * Kassenbon braucht (Bereich `kassenbon`, hooks.server.ts).
 */
import { eq } from 'drizzle-orm';
import { apiSchluessel, verbindung, type Verbindung } from './db/schema';
import { alle_stroeme_schliessen } from './live';
import { schluessel_da, schluessel_loeschen, system_schluessel_anlegen, verbund_sperren, type SchluesselHerkunft, type Tx } from './api_schluessel';
import { db } from './db';
import { Fachfehler } from './fehler';
import type { Einlass, Welche } from './klopfen';
import { kurz_lesen, kurzer_satz } from './kurz';
import { grund as grund_von } from './log';
import { adresse_glatt } from '#lib/verbund';

const KVIT = eq(verbindung.app, 'kvit');

export const kvit_lesen = async (tx: Tx = db): Promise<Verbindung | null> => (await tx.select().from(verbindung).where(KVIT))[0] ?? null;

/** Fürs Anklopfen (klopfen_hier.ts): Woran man diese Verbindung wiedererkennt, ist die Kennung des Schlüssels, den Kvit von hier hat. */
export async function kvit_verbindung(): Promise<{ url: string; schluessel: string; instanzId: string | null } | null> {
	const da = await kvit_lesen();
	return da && { url: da.url, schluessel: da.schluesselId ?? '', instanzId: da.instanzId };
}

type Eintrag = { url: string; /** Dorthin führt „Kvit öffnen“. Erreicht Styr es nur im eigenen Netz, ist das eine andere Adresse. */ link: string | null; instanz_id: string | null };
const im_browser = (link: string | null, url: string) => (link && adresse_glatt(link)) || url;
/** Ab jetzt kommt Kvit nur noch mit diesem Schlüssel herein. Kam es bisher mit einem anderen, ist der abgelöst: Sonst überlebte er das Trennen. */
async function eintragen({ url, link, instanz_id }: Eintrag, schluesselId: string, bisher: Verbindung | null, tx: Tx) {
	const werte = { url, link: im_browser(link, url), schluessel: '', instanzId: instanz_id, gegenseitig: true, schluesselId, geaendertAm: new Date() };
	await tx.insert(verbindung).values({ app: 'kvit', ...werte }).onConflictDoUpdate({ target: verbindung.app, set: werte });
	if (bisher?.schluesselId && bisher.schluesselId !== schluesselId) await schluessel_loeschen(eq(apiSchluessel.id, bisher.schluesselId), tx);
}

/**
 * Trägt Kvit unter der Verbundsperre ein. `mit`: womit es sich ausweist. Den gibt es nicht mehr, wenn inzwischen jemand getrennt, widerrufen
 * oder das Klopfen abgebrochen hat. Einer aus dem Verbund löst kein anderes Kvit ab, das tut nur, wer es von Hand einträgt.
 */
async function unter_sperre<T>(url: string, mit: SchluesselHerkunft, tun: (bisher: Verbindung | null, tx: Tx) => Promise<T>): Promise<T> {
	const r = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		if (!(await schluessel_da(mit.id, tx))) throw new Fachfehler('Die Verbindung wurde inzwischen getrennt.', 409);
		const bisher = await kvit_lesen(tx);
		if (mit.fuer && bisher && bisher.url !== url && bisher.schluesselId !== mit.id) throw new Fachfehler(`Styr ist schon mit einem anderen Kvit verbunden (${bisher.url}).`, 409);
		return tun(bisher, tx);
	});
	console.log(`Styr: mit Kvit verbunden (${url}).`);
	return r;
}

/** `POST /api/v1/verbund` mit `app: "kvit"`: Kvit hat einen Schlüssel und sagt, dass es da ist. */
export async function kvit_annehmen(a: Eintrag, mit: SchluesselHerkunft | null): Promise<void> {
	if (!mit) throw new Fachfehler('Dafür braucht es einen Schlüssel aus Styr › Einstellungen › Kurzbefehle.', 403);
	const url = adresse_glatt(a.url);
	if (!url) throw new Fachfehler('„url“ ist keine Adresse.');
	await unter_sperre(url, mit, async (bisher, tx) => {
		// Mit dem engen bleibt es bei dem Kvit, bei dem geklopft wurde. Wer ihn in die Hände bekäme, führte „Kvit öffnen“ sonst woandershin.
		if (!mit.fuer || bisher?.schluesselId !== mit.id) await eintragen({ ...a, url }, mit.id, bisher, tx);
	});
}

/**
 * Dasselbe mit dem Schlüssel vom Anklopfen: Hier hat jemand auf „Verbinden“ getippt und in Kvit jemand auf „Erlauben“. Kvit bekommt dafür
 * seinen eigenen. `id` bekommt der neue: Sie steht vorher fest, damit „Abbrechen“ genau diese Verbindung trifft.
 */
export const kvit_eintauschen = (a: Eintrag, klopft: SchluesselHerkunft, id: string): Promise<string> =>
	unter_sperre(a.url, klopft, async (bisher, tx) => {
		const neu = await system_schluessel_anlegen('Kvit', 'kassenbon', { von: klopft.von, id }, tx);
		await eintragen(a, id, bisher, tx);
		return neu.klartext;
	});

/**
 * Umgekehrt: Kvit klopft, und hier hat jemand „Erlauben“ getippt. Styr bringt ihm den Schlüssel, Kvit probiert ihn aus und meldet sich damit an
 * (`kvit_annehmen`). Sagt es dann nicht ausdrücklich ja, endet der Schlüssel wieder, und mit ihm, was schon eingetragen war: Lieber noch einmal
 * klopfen als eine Verbindung, die nur eine Seite kennt. Kam Kvit inzwischen auf dem anderen Weg herein, bleibt es dabei.
 */
export async function kvit_einlassen({ url, link, schluessel, eigene, davor }: Einlass, von: string): Promise<{ gegenseitig: true } | { gegenseitig: false; grund: string }> {
	const schon = await kvit_lesen();
	if (schon?.url === url && schon.schluesselId !== davor) return { gegenseitig: true };
	const neu = await system_schluessel_anlegen('Kvit', 'kassenbon', { von });
	let [ja, grund] = [false, 'Kvit antwortet nicht.'];
	try {
		const r = await fetch(`${url}/api/v1/verbund`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${schluessel}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ app: 'styr', url: eigene, schluessel: neu.klartext }),
			redirect: 'manual',
			// Kvit fragt dabei zweimal hier nach.
			signal: AbortSignal.timeout(12_000)
		});
		const d = await kurz_lesen(r).catch(() => null);
		ja = r.ok && d?.app === 'kvit';
		if (!ja) grund = kurzer_satz(d) ?? grund;
	} catch (f) {
		console.warn('Styr: Kvit hat den Schlüssel nicht angenommen:', grund_von(f));
	}
	const steht = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const da = await kvit_lesen(tx);
		if (ja && da?.schluesselId === neu.id) {
			// Unter dieser Adresse hat es geklopft. Was Kvit selbst als seine nennt, zählt nicht.
			await tx.update(verbindung).set({ url, link: im_browser(link, url) }).where(KVIT);
			return true;
		}
		await schluessel_loeschen(eq(apiSchluessel.id, neu.id), tx);
		// Beide tippten zugleich, und Kvit kam auf dem anderen Weg herein (kvit_eintauschen).
		const anders = da?.url === url && da.schluesselId !== neu.id && da.schluesselId !== davor;
		if (ja && !anders) grund = 'Kvit wurde inzwischen getrennt.';
		return anders;
	});
	return steht ? { gegenseitig: true } : { gegenseitig: false, grund };
}

/**
 * Trennen, von hier oder von Kvit aus. Der Schlüssel endet mit. `mit`: womit Kvit sich ausweist, wenn es selbst trennt. Ist der schon
 * abgelöst, galt es der Verbindung davor. `nur`: Es geht um die Verbindung zu dieser Adresse, mit `schluessel` um genau diese.
 */
export async function kvit_trennen(mit: SchluesselHerkunft | null = null, nur?: Welche): Promise<void> {
	const weg = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const da = await kvit_lesen(tx);
		if (!da || (mit?.fuer === 'kvit' && da.schluesselId !== mit.id)) return null;
		// Kam es zu spät und hat jemand inzwischen neu verbunden, gibt es den Schlüssel nicht mehr, auch keinen kopierten.
		if (mit && !(await schluessel_da(mit.id, tx))) return null;
		if (nur && (da.url !== nur.url || (nur.schluessel && da.schluesselId !== nur.schluessel))) return null;
		await tx.delete(verbindung).where(KVIT);
		if (da.schluesselId) await schluessel_loeschen(eq(apiSchluessel.id, da.schluesselId), tx);
		return da;
	});
	if (!weg) return;
	alle_stroeme_schliessen();
	console.log('Styr: Verbindung zu Kvit getrennt.');
	if (!mit || mit.id !== weg.schluesselId) void winken(weg.url);
}

/**
 * Ausweisen kann Styr sich bei Kvit nicht. Ein Wink genügt: Kvit fragt daraufhin hier nach, ob sein Schlüssel noch gilt, und trennt selbst.
 * Mit Inhaltstyp, obwohl nichts drinsteht: Sonst hält SvelteKit es drüben für ein Formular von einer fremden Seite und weist es ab.
 */
const winken = (url: string) =>
	fetch(`${url}/api/v1/verbund/styr`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch((f) => console.warn('Styr: Kvit weiß nichts vom Trennen:', grund_von(f)));
