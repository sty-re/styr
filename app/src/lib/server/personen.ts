/**
 * Personen im Haushalt verwalten (Einstellungen › Personen): entfernen
 * und zurückholen (styr-intern #94), und ein Link zum Neusetzen des Passworts eines
 * lokalen Kontos (styr-intern #93).
 *
 * Wie beim Einladen darf das jede angemeldete Person, für jede andere:
 * Styr gehört dem Haushalt, nicht einer Verwaltung.
 *
 * Entfernen löscht die Person nicht. `benutzer.entfernt_am` wird gesetzt,
 * die Zeile bleibt, und damit bleiben Einkäufe, Buchungen, Rezepte und der
 * Essensplan mit ihrem Namen stehen (ein Löschen hinterließe überall
 * „von ?“). Weg ist alles, womit sie hereinkäme: Sitzungen (Refresh-Tokens
 * werden beim Anbieter widerrufen), Kurzbefehl-Schlüssel samt dem, was
 * darüber eingetauscht wurde, Mitteilungen auf ihren Geräten, ein offener
 * Passwort-Link für sie und was sie selbst ausgestellt hat: offene
 * Einladungen und Passwort-Links für andere. Anmelden geht danach weder mit
 * Passwort (lib/server/passwort.ts) noch über OIDC (lib/server/konten.ts);
 * eine neue Einladung oder „Zurückholen“ nimmt sie wieder auf.
 * Scanstationen und das Kalender-Abo gehören dem Haushalt und bleiben.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { anmeldung_konfig } from './anmeldung_konfig';
import { db } from './db';
import { apiSchluessel, benutzer, benutzerBild, einladung, passwortLink, pushAnmeldung, sitzung, verbindung, type Benutzer } from './db/schema';
import { schluessel_loeschen, verbund_sperren } from './api_schluessel';
import { sitzung_beenden_hash } from './auth';
import { alle_stroeme_schliessen } from './live';
import { bild_adresse } from './benutzerbild';
import { cli_verwerfen } from './cli_anmeldung';
import { einladung_anlegen } from './einladung';
import { Fachfehler } from './fehler';
import { einladungs_adresse_bauen } from './ingress';
import { bremse_freigeben, passwort_hashen, passwort_mangel } from './passwort';

export class PersonFehler extends Fachfehler {}

async function person(id: string): Promise<Benutzer> {
	const [b] = await db.select().from(benutzer).where(eq(benutzer.id, id)).limit(1);
	if (!b) throw new PersonFehler('Diese Person gibt es nicht.', 404);
	return b;
}

/* ------------------------------------------------------------------ */
/* Entfernen und zurückholen (styr-intern #94)                                     */
/* ------------------------------------------------------------------ */

/**
 * Nimmt `id` aus dem Haushalt. Sich selbst entfernt man nicht (sonst
 * stünde man womöglich allein ausgesperrt da); damit bleibt auch immer
 * mindestens eine Person übrig, selbst wenn zwei sich gleichzeitig
 * gegenseitig entfernen: Die Zeilen sind gesperrt, der Zweite gehört dann
 * schon nicht mehr dazu.
 */
export async function person_entfernen(id: string, von: string, jetzt = new Date()): Promise<Benutzer> {
	if (id === von) throw new PersonFehler('Sich selbst kann man nicht entfernen.');
	const { b, sitzungen } = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const beide = await tx.select().from(benutzer).where(inArray(benutzer.id, [id, von])).orderBy(asc(benutzer.id)).for('update');
		const b = beide.find((x) => x.id === id);
		if (!b) throw new PersonFehler('Diese Person gibt es nicht.', 404);
		if (b.entferntAm) return { b, sitzungen: null };
		const wer = beide.find((x) => x.id === von);
		if (!wer || wer.entferntAm) throw new PersonFehler('Du gehörst selbst nicht mehr zum Haushalt.');

		await tx.update(benutzer).set({ entferntAm: jetzt }).where(eq(benutzer.id, id));
		// Ihre eigenen und die, die der Verbund ausstellte, weil sie verbunden hat.
		await schluessel_loeschen(or(eq(apiSchluessel.benutzerId, id), eq(apiSchluessel.angelegtVon, id)), tx);
		await tx.delete(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, id));
		await tx.delete(passwortLink).where(or(eq(passwortLink.benutzerId, id), and(eq(passwortLink.angelegtVon, id), isNull(passwortLink.eingeloestAm))));
		await tx.delete(einladung).where(and(eq(einladung.angelegtVon, id), isNull(einladung.eingeloestAm)));
		const sitzungen = await tx.select({ id: sitzung.id }).from(sitzung).where(eq(sitzung.benutzerId, id));
		return { b: { ...b, entferntAm: jetzt }, sitzungen };
	});
	if (!sitzungen) return b;
	cli_verwerfen(id);
	// Einzeln beenden, damit die Refresh-Tokens beim Anbieter widerrufen
	// werden. Schon vorher sperrt `sitzung_pruefen()` jede Sitzung einer
	// entfernten Person, auch wenn hier etwas schiefgeht.
	for (const s of sitzungen) await sitzung_beenden_hash(s.id);
	alle_stroeme_schliessen();
	console.log(`[personen] ${b.benutzername} aus dem Haushalt entfernt (${sitzungen.length} Sitzung(en) beendet).`);
	return b;
}

export async function person_zurueckholen(id: string, von: string): Promise<Benutzer> {
	const b = await db.transaction(async (tx) => {
		const beide = await tx.select().from(benutzer).where(inArray(benutzer.id, [id, von])).orderBy(asc(benutzer.id)).for('update');
		const b = beide.find((x) => x.id === id);
		if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
		// Eine Anfrage kann schon an der Anmeldung vorbei sein, wenn jemand entfernt wird. Sonst holte er sich damit selbst zurück.
		if (beide.find((x) => x.id === von)?.entferntAm !== null) throw new PersonFehler('Du gehörst selbst nicht mehr zum Haushalt.');
		if (b.entferntAm) await tx.update(benutzer).set({ entferntAm: null }).where(eq(benutzer.id, id));
		return b;
	});
	if (!b.entferntAm) return b;
	console.log(`[personen] ${b.benutzername} zurückgeholt.`);
	return { ...b, entferntAm: null };
}

/* ------------------------------------------------------------------ */
/* Link zum neuen Passwort (styr-intern #93)                                       */
/* ------------------------------------------------------------------ */

export const PASSWORT_LINK_STUNDEN = 24;
const MUSTER = /^[A-Za-z0-9_-]{32}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** Entstand der Link genau, während die Person entfernt wurde, die ihn ausgestellt hat, liegt er noch da und gilt trotzdem nicht. */
const AUSSTELLER_WEG = sql<boolean>`exists (select 1 from benutzer a where a.id = ${passwortLink.angelegtVon} and a.entfernt_am is not null)`;

/**
 * Für ein lokales Konto einer anderen Person. Ein neuer Link ersetzt
 * einen noch offenen älteren: Es gilt immer nur der zuletzt erzeugte.
 * `ueber`: der Schlüssel, über den er entsteht. Mit ihm endet er.
 */
export async function passwort_link_anlegen(fuer: string, von: string, jetzt = new Date(), ueber: string | null = null) {
	if (fuer === von) throw new PersonFehler('Das eigene Passwort änderst du unter Einstellungen › Profil.');
	const b = await person(fuer);
	if (b.entferntAm) throw new PersonFehler(`${b.anzeigename} gehört nicht mehr zum Haushalt.`);
	if (!b.passwortHash) throw new PersonFehler(`${b.anzeigename} meldet sich nicht mit Passwort an.`);

	const token = randomBytes(24).toString('base64url');
	const bis = new Date(jetzt.getTime() + PASSWORT_LINK_STUNDEN * 60 * 60 * 1000);
	await db.transaction(async (tx) => {
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, fuer));
		await tx
			.insert(passwortLink)
			.values({ tokenHash: hash(token), benutzerId: fuer, angelegtVon: von, angelegtAm: jetzt, laeuftAbAm: bis, ueberId: ueber });
	});
	return { token, bis, anzeigename: b.anzeigename };
}

export type LinkStand = 'gueltig' | 'benutzt' | 'abgelaufen' | 'unbekannt';

export const LINK_TEXTE: Record<Exclude<LinkStand, 'gueltig'>, string> = {
	benutzt: 'Mit diesem Link wurde das Passwort schon neu gesetzt. Für ein weiteres Mal um einen neuen Link bitten.',
	abgelaufen: 'Dieser Link ist abgelaufen. Um einen neuen bitten.',
	unbekannt: 'Diesen Link gibt es nicht (mehr). Vielleicht wurde inzwischen ein neuer erzeugt.'
};

export async function passwort_link_lesen(token: string): Promise<{
	stand: LinkStand;
	person?: { anzeigename: string; benutzername: string };
	von?: string | null;
	bis?: Date;
}> {
	if (!MUSTER.test(token)) return { stand: 'unbekannt' };
	const [l] = await db
		.select({
			link: passwortLink,
			anzeigename: benutzer.anzeigename,
			benutzername: benutzer.benutzername,
			lokal: benutzer.passwortHash,
			entfernt: benutzer.entferntAm,
			von: sql<string | null>`(select anzeigename from benutzer v where v.id = ${passwortLink.angelegtVon})`,
			aussteller_weg: AUSSTELLER_WEG
		})
		.from(passwortLink)
		.innerJoin(benutzer, eq(passwortLink.benutzerId, benutzer.id))
		.where(eq(passwortLink.tokenHash, hash(token)))
		.limit(1);
	// Ein Link meldet danach an: Sind lokale Konten inzwischen aus, gilt er nicht mehr.
	if (!l || l.entfernt || l.aussteller_weg || !l.lokal || !anmeldung_konfig().lokal) return { stand: 'unbekannt' };
	if (l.link.eingeloestAm) return { stand: 'benutzt' };
	if (l.link.laeuftAbAm.getTime() <= Date.now()) return { stand: 'abgelaufen' };
	return {
		stand: 'gueltig',
		person: { anzeigename: l.anzeigename, benutzername: l.benutzername },
		von: l.von,
		bis: l.link.laeuftAbAm
	};
}

/**
 * Setzt das neue Passwort und löst den Link ein, in einem Schritt. Alle
 * Sitzungen der Person enden (wer das Passwort vergessen hat, weiß nicht,
 * wer es sonst noch kennt); die Seite meldet sie danach auf diesem Gerät
 * neu an. Wirft `PersonFehler`, wenn der Link nicht (mehr) gilt.
 */
export async function passwort_neu_setzen(token: string, passwort: string, endpunkt = ''): Promise<Benutzer> {
	if (!MUSTER.test(token) || !anmeldung_konfig().lokal) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
	const mangel = passwort_mangel(passwort);
	if (mangel) throw new PersonFehler(mangel);
	const neu = await passwort_hashen(passwort);

	const b = await db.transaction(async (tx) => {
		const [l] = await tx
			.update(passwortLink)
			.set({ eingeloestAm: new Date() })
			.where(
				and(
					eq(passwortLink.tokenHash, hash(token)),
					isNull(passwortLink.eingeloestAm),
					gt(passwortLink.laeuftAbAm, sql`now()`),
					sql`not ${AUSSTELLER_WEG}`
				)
			)
			.returning({ benutzerId: passwortLink.benutzerId });
		if (!l) return null;
		const [p] = await tx
			.update(benutzer)
			.set({ passwortHash: neu })
			.where(and(eq(benutzer.id, l.benutzerId), isNull(benutzer.entferntAm), isNotNull(benutzer.passwortHash)))
			.returning();
		// Inzwischen entfernt: Den Link nicht verbrauchen, alles zurück.
		if (!p) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
		await tx.delete(sitzung).where(eq(sitzung.benutzerId, p.id));
		await tx.delete(pushAnmeldung).where(and(eq(pushAnmeldung.benutzerId, p.id), ne(pushAnmeldung.endpunkt, endpunkt)));
		return p;
	});
	if (!b) throw new PersonFehler((await passwort_link_lesen(token)).stand === 'benutzt' ? LINK_TEXTE.benutzt : LINK_TEXTE.abgelaufen);
	// Wer mit dem alten Passwort hereinkam, hört nicht weiter zu.
	alle_stroeme_schliessen();
	// Wer sich vorher ausgesperrt hat, soll nicht noch warten müssen.
	bremse_freigeben(b.benutzername);
	console.log(`[personen] ${b.benutzername} hat das Passwort über einen Link neu gesetzt.`);
	return b;
}

/* ------------------------------------------------------------------ */
/* Lesen und Links für Seite und Befehle                               */
/* ------------------------------------------------------------------ */

/** Alle im Haushalt und alle Entfernten, die ältesten zuerst. */
export async function personen_lesen() {
	const k = anmeldung_konfig();
	const personen = await db
		.select({
			id: benutzer.id,
			anzeigename: benutzer.anzeigename,
			benutzername: benutzer.benutzername,
			farbe: benutzer.farbe,
			lokal: benutzer.passwortHash,
			oidc: benutzer.oidcSub,
			ha: benutzer.haBenutzerId,
			entferntAm: benutzer.entferntAm,
			geholtAm: benutzerBild.geholtAm
		})
		.from(benutzer)
		.leftJoin(benutzerBild, eq(benutzerBild.benutzerId, benutzer.id))
		.orderBy(asc(benutzer.angelegtAm));
	// Mit wem Styr verbunden ist, weil diese Person es eingerichtet hat: Entfernt man sie, endet auch das (person_entfernen).
	// Kvits Schlüssel steht an der Verbindung, auch wenn ihn jemand von Hand angelegt hat, Plejes trägt nur einen Vermerk.
	const verbunden = await db
		.selectDistinct({ von: apiSchluessel.angelegtVon, eigener: apiSchluessel.benutzerId, app: sql<'kvit' | 'pleje'>`coalesce(${verbindung.app}, ${apiSchluessel.fuer})` })
		.from(apiSchluessel)
		.leftJoin(verbindung, eq(verbindung.schluesselId, apiSchluessel.id))
		.where(or(isNotNull(verbindung.app), and(eq(apiSchluessel.fuer, 'pleje'), ne(apiSchluessel.bereich, 'klopfen'))));
	const zeile = (p: (typeof personen)[number]) => ({
		id: p.id,
		anzeigename: p.anzeigename,
		benutzername: p.benutzername,
		farbe: p.farbe,
		bildUrl: bild_adresse(p.id, p.geholtAm),
		art: p.lokal ? 'Passwort' : p.oidc ? (k.oidc?.name ?? 'SSO') : p.ha ? 'Home Assistant' : null,
		// Ein Link zum neuen Passwort nützt nur, wenn lokale Konten an sind.
		passwort: !!p.lokal && k.lokal,
		verbindet: [...new Set(verbunden.filter((v) => (v.von ?? v.eigener) === p.id).map((v) => (v.app === 'kvit' ? 'Kvit' : 'Pleje')))].sort()
	});
	return {
		personen: personen.filter((p) => !p.entferntAm).map(zeile),
		entfernt: personen.filter((p) => p.entferntAm).map((p) => ({ ...zeile(p), seit: p.entferntAm!.toISOString() }))
	};
}

/**
 * Einladung mit fertiger Adresse. Über Ingress ohne ORIGIN gibt es keine,
 * die die andere Person öffnen kann: dann `hinweis` und keine Einladung.
 */
export async function einladungslink(
	von: string,
	origin: string,
	ingressPfad: string,
	ueber: string | null = null
): Promise<{ hinweis: string } | { adresse: string; bis: string; direktUeberOrigin: boolean }> {
	const vorschau = einladungs_adresse_bauen('probe', origin, ingressPfad);
	if (vorschau.adresse === null) return { hinweis: vorschau.hinweis };
	const { token, bis } = await einladung_anlegen(von, new Date(), ueber);
	const { adresse } = einladungs_adresse_bauen(token, origin, ingressPfad);
	return { adresse: adresse!, bis: bis.toISOString(), direktUeberOrigin: vorschau.direktUeberOrigin };
}

/** Link zum neuen Passwort mit fertiger Adresse. */
export async function passwortlink(fuer: string, von: string, origin: string, ingressPfad: string, ueber: string | null = null) {
	const vorschau = einladungs_adresse_bauen('probe', origin, ingressPfad, 'passwort');
	if (vorschau.adresse === null) throw new PersonFehler(vorschau.hinweis);
	const { token, bis, anzeigename } = await passwort_link_anlegen(fuer, von, new Date(), ueber);
	const { adresse } = einladungs_adresse_bauen(token, origin, ingressPfad, 'passwort');
	return { adresse: adresse!, bis: bis.toISOString(), fuer: anzeigename };
}
