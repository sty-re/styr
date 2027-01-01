/**
 * Datenmodell von Styr.
 *
 * Der Kern ist `lebensmittel`: Milch in der Einkaufsliste, Milch im
 * Vorrat und Milch in einem Rezept sind dasselbe Ding. Nur deshalb
 * kann Styr spaeter sagen "fuer dieses Rezept fehlen dir zwei Sachen"
 * oder "die Milch geht zur Neige, auf die Liste damit". Ohne diese
 * gemeinsame Tabelle waeren es drei Apps nebeneinander.
 */
import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	customType,
	date,
	doublePrecision,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Aufnahme, Aufnahmelage } from '#lib/aufnahme';
import type { Vorlage } from '#lib/aufnahme_vergleich';
import type { Fassungsinhalt } from '#lib/rezept_dokument';

/**
 * `bytea` fuer die Rezeptbilder. Drizzle bringt den Typ nicht mit,
 * postgres-js liefert und nimmt Bytes.
 */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
	dataType: () => 'bytea'
});

/* ------------------------------------------------------------------ */
/* Benutzer und Sitzungen                                              */
/* ------------------------------------------------------------------ */

/**
 * Personen im Haushalt. Zwei Arten, auch beides zugleich möglich:
 * - Über OpenID Connect: `oidc_sub` ist der unveränderliche Schlüssel
 *   aus dem ID-Token; Name, E-Mail und Bild kommen vom Anbieter und
 *   werden bei der Anmeldung und täglich abgeglichen (lib/server/abgleich.ts).
 * - Lokal: `passwort_hash` (Argon2id im PHC-Format, lib/server/passwort.ts),
 *   angemeldet wird mit Benutzername und Passwort.
 */
export const benutzer = pgTable(
	'benutzer',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		oidcSub: text('oidc_sub'),
		/** Benutzer-ID aus Home Assistant Ingress (`X-Remote-User-Id`), nur bei HA_INGRESS=an. */
		haBenutzerId: text('ha_benutzer_id'),
		/** Argon2id im PHC-Format; leer = kein lokales Konto. */
		passwortHash: text('passwort_hash'),
		benutzername: text('benutzername').notNull(),
		anzeigename: text('anzeigename').notNull(),
		email: text('email'),
		/**
		 * Adresse des Bilds beim Anbieter, der `picture`-Anspruch. Leer,
		 * wenn der Anbieter keins liefert – dann greift die Initialen-Plakette
		 * oder ein selbst hochgeladenes Bild. Wird bei jeder Anmeldung neu
		 * geschrieben, damit ein getauschtes Bild durchkommt.
		 */
		bildUrl: text('bild_url'),
		/** Fuer die Initialen-Plakette an Eintraegen. */
		farbe: text('farbe').notNull().default('#1b3fa8'),
		/**
		 * Selbst gewaehlte Akzentfarbe der Oberflaeche, als Schluessel aus
		 * `#lib/akzente` (nicht als Hex-Wert: jede Farbe hat vier Fassungen
		 * fuer hell, dunkel und erhoehten Kontrast). Standard ist Petrol.
		 */
		akzent: text('akzent').notNull().default('petrol'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztGesehenAm: timestamp('zuletzt_gesehen_am', { withTimezone: true }),
		/** Letzter erfolgreicher Abgleich von Name und Bild mit dem Anbieter (lib/server/abgleich.ts). */
		abgeglichenAm: timestamp('abgeglichen_am', { withTimezone: true }),
		/*
		 * Mitteilungen je Person (2026-12-04, Einstellungen › Mitteilungen).
		 * Gelten für alle Geräte der Person; ob ein Gerät überhaupt
		 * Mitteilungen bekommt, entscheidet seine Anmeldung in push_anmeldung.
		 */
		/**
		 * Morgens melden, was es heute zu essen gibt und was dafür fehlt
		 * (seit 2026-12-06; vorher fällige Aufgaben). Aus, bis man es
		 * einschaltet.
		 */
		meldenMorgens: boolean('melden_morgens').notNull().default(false),
		/** Uhrzeit dafür in Berlin, "07:00", in Viertelstunden. */
		morgensUm: text('morgens_um').notNull().default('07:00'),
		/** Für welchen Tag die Morgenmitteilung schon gelaufen ist – nie zwei am Morgen. */
		morgensGesendetFuer: date('morgens_gesendet_fuer', { mode: 'string' }),
		/**
		 * Melden, wenn beim Kochen ein Timer um ist (2026-12-14,
		 * lib/server/kochen.ts). Aus, bis man es einschaltet.
		 */
		meldenTimer: boolean('melden_timer').notNull().default(false),
		/**
		 * Zubereitung als Zeitleiste zum Abhaken (2026-12-06, Einstellungen
		 * › Rezepte). Aus, bis man es einschaltet: nur als
		 * Angebot, nicht für alle.
		 */
		schritteAbhaken: boolean('schritte_abhaken').notNull().default(false),
		/**
		 * Wohin diese Person weiß, dass ihre Fotos, Texte und Aufnahmen gehen,
		 * wenn Styr sie lesen lässt (lib/server/ki_hinweis.ts), etwa
		 * `lesen:api.anthropic.com`. Was hier steht, sagt der Editor nicht noch einmal.
		 */
		kiHinweise: jsonb('ki_hinweise').$type<string[]>().notNull().default([]),
		/** Kachel „Pflege“ auf Heute, wenn Pleje verbunden ist. Nicht jede Person im Haushalt kümmert sich darum. */
		pflegeZeigen: boolean('pflege_zeigen').notNull().default(true),
		/**
		 * Aus dem Haushalt entfernt (styr-intern #94, lib/server/personen.ts). Die Zeile
		 * bleibt, damit Einkäufe, Buchungen und Rezepte ihren Namen behalten;
		 * anmelden kann sich die Person nicht mehr, Sitzungen, Schlüssel und
		 * Mitteilungen sind weg. Leer = gehört dazu.
		 */
		entferntAm: timestamp('entfernt_am', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('benutzer_oidc_sub_idx').on(t.oidcSub),
		uniqueIndex('benutzer_ha_benutzer_id_idx').on(t.haBenutzerId),
		// Lokale Konten melden sich mit dem Namen an, groß/klein egal.
		uniqueIndex('benutzer_lokal_name_idx')
			.on(sql`lower(${t.benutzername})`)
			.where(sql`${t.passwortHash} is not null`)
	]
);

/**
 * Einladungen (Einstellungen › Personen). Der Link /einladung/<token>
 * gilt sieben Tage und einmal; gespeichert ist nur der SHA-256 des
 * Tokens (lib/server/einladung.ts).
 */
export const einladung = pgTable('einladung', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	angelegtVon: uuid('angelegt_von')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
	laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
	eingeloestVon: uuid('eingeloest_von').references(() => benutzer.id, { onDelete: 'set null' }),
	eingeloestAm: timestamp('eingeloest_am', { withTimezone: true }),
	/** Über diesen Schlüssel entstanden (Befehl `personen.einladen`): Endet er, endet auch die Einladung. */
	ueberId: uuid('ueber_id').references((): AnyPgColumn => apiSchluessel.id, { onDelete: 'cascade' })
});
export type Einladung = typeof einladung.$inferSelect;

/**
 * Link zum Neusetzen des Passworts eines lokalen Kontos (styr-intern #93,
 * lib/server/personen.ts). Erzeugt ihn eine andere Person im Haushalt
 * unter Einstellungen › Personen; er gilt einmal und 24 Stunden,
 * gespeichert ist nur der SHA-256 des Tokens. Je Person gilt nur der
 * jüngste.
 */
export const passwortLink = pgTable('passwort_link', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	benutzerId: uuid('benutzer_id')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
	laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
	eingeloestAm: timestamp('eingeloest_am', { withTimezone: true }),
	/** Über diesen Schlüssel entstanden, wie bei `einladung.ueberId`. */
	ueberId: uuid('ueber_id').references((): AnyPgColumn => apiSchluessel.id, { onDelete: 'cascade' })
});

/**
 * Das Benutzerbild als Bytes. Styr liefert es selbst unter
 * /benutzerbild/[id] aus, statt im Browser auf den Anbieter zu
 * verweisen: So ist es auch da, wenn der Anbieter gerade nicht
 * erreichbar ist, und ein neues Bild kommt mit dem täglichen Abgleich
 * statt erst mit der nächsten Anmeldung. Ein selbst hochgeladenes Bild
 * (`eigen`) fasst der Abgleich nie an.
 */
export const benutzerBild = pgTable('benutzer_bild', {
	benutzerId: uuid('benutzer_id')
		.primaryKey()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	mime: text('mime').notNull(),
	daten: bytea('daten').notNull(),
	/** ETag der Quelle, für If-None-Match beim nächsten Abgleich. */
	etag: text('etag'),
	geholtAm: timestamp('geholt_am', { withTimezone: true }).notNull().defaultNow(),
	/** Selbst hochgeladen (Einstellungen › Profil), nicht vom Anbieter. */
	eigen: boolean('eigen').notNull().default(false)
});

/**
 * Eigene Sitzungen statt Outpost-Cookies. Begruendung in
 * docs/architektur.md: die Home-Screen-App braucht lange, selbst
 * gesteuerte Sitzungen, sonst laeuft man nach jedem Push in den Login.
 */
export const sitzung = pgTable(
	'sitzung',
	{
		/** SHA-256 der Sitzungs-ID; im Klartext steht sie nur im Cookie. */
		id: text('id').primaryKey(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
		/**
		 * Refresh-Token des Anbieters (Scope `offline_access`), für den
		 * täglichen Abgleich von Name und Bild. Rotiert der Anbieter es,
		 * wird das neue hier gespeichert. Leer bei lokaler Anmeldung.
		 */
		refreshToken: text('refresh_token'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('sitzung_benutzer_idx').on(t.benutzerId)]
);

/* ------------------------------------------------------------------ */
/* Lebensmittel – die gemeinsame Mitte                                 */
/* ------------------------------------------------------------------ */

export const lebensmittel = pgTable(
	'lebensmittel',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		/** Ordnet die Einkaufsliste nach dem Weg durch den Laden. */
		kategorie: text('kategorie').notNull().default('sonstiges'),
		standardEinheit: text('standard_einheit').notNull().default('Stück'),
		/**
		 * Gibt es das nur in einem Laden? Schlüssel aus `#lib/laeden`
		 * ("edeka", "aldi"), leer = überall (2026-12-04).
		 */
		laden: text('laden'),
		/**
		 * „Bald wieder dran“ hier nicht vorschlagen bis … – gesetzt mit
		 * „Diesmal nicht“ (2026-12-04, lib/server/rhythmus.ts).
		 */
		vorschlagPauseBis: timestamp('vorschlag_pause_bis', { withTimezone: true }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('lebensmittel_name_idx').on(t.name)]
);

/* ------------------------------------------------------------------ */
/* Vorrat                                                              */
/* ------------------------------------------------------------------ */

/**
 * Lagerorte (2026-12-18, vorher fest in lib/orte.ts): je Haushalt
 * einstellbar, lib/server/lagerorte.ts. `vorrat.ort`, `produkt.ort` und
 * `station.ort` zeigen per Text auf `schluessel`; der ändert sich beim
 * Umbenennen nicht. `sonstiges` gibt es immer, es steht zuletzt.
 */
export const lagerort = pgTable('lagerort', {
	schluessel: text('schluessel').primaryKey(),
	name: text('name').notNull(),
	/** Reihenfolge der Abschnitte im Vorrat; der erste Ort gilt für die Station ohne Kopplung. */
	rang: integer('rang').notNull().default(0),
	/** Vorauswahl beim Eintragen; genau einer. */
	vorauswahl: boolean('vorauswahl').notNull().default(false)
});
export type Lagerort = typeof lagerort.$inferSelect;

export const vorrat = pgTable(
	'vorrat',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		lebensmittelId: uuid('lebensmittel_id')
			.notNull()
			.references(() => lebensmittel.id, { onDelete: 'cascade' }),
		menge: doublePrecision('menge').notNull().default(0),
		einheit: text('einheit').notNull(),
		/** Unterschreitet `menge` diesen Wert, schlaegt Styr die Liste vor. */
		mindestmenge: doublePrecision('mindestmenge'),
		/**
		 * Seit 2026-12-18 (styr-intern #80) wie `menge` aus den Chargen abgeleitet: das
		 * früheste Datum einer Charge mit Bestand. Nur `lib/server/chargen.ts`
		 * schreibt es.
		 */
		haltbarBis: timestamp('haltbar_bis', { withTimezone: true }),
		/** Kühlschrank, Gefriertruhe, Keller, Speisekammer … */
		ort: text('ort'),
		notiz: text('notiz'),
		geaendertAm: timestamp('geaendert_am', { withTimezone: true }).notNull().defaultNow(),
		geaendertVon: uuid('geaendert_von').references(() => benutzer.id, {
			onDelete: 'set null'
		})
	},
	(t) => [
		index('vorrat_lebensmittel_idx').on(t.lebensmittelId),
		index('vorrat_haltbar_idx').on(t.haltbarBis)
	]
);

/**
 * Chargen (2026-12-18, styr-intern #80 und #81, lib/server/chargen.ts): Eine
 * Vorratszeile hält Packungen mit verschiedenem Datum, sechs Dosen, zwei
 * bis März und vier bis November. `vorrat.menge` ist die Summe der
 * Chargen, `vorrat.haltbar_bis` das früheste Datum mit Bestand; beides
 * wird in derselben Transaktion mitgeführt.
 *
 * Gleiches Datum, gleiche Art und gleiches Los an derselben Zeile sind
 * dieselbe Charge. Eine Packung mit Seriennummer ist immer eine eigene.
 * Eine leere Charge wird gelöscht; was mit ihr geschah, steht im Journal
 * (`vorrat_buchung.chargen`).
 */
export const vorratCharge = pgTable(
	'vorrat_charge',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		vorratId: uuid('vorrat_id')
			.notNull()
			.references(() => vorrat.id, { onDelete: 'cascade' }),
		menge: doublePrecision('menge').notNull(),
		/** Leer: Packung ohne Datum (EAN, Hand, Liste). */
		haltbarBis: timestamp('haltbar_bis', { withTimezone: true }),
		/** `mhd` (GS1 15, mindestens haltbar bis), `verbrauch` (GS1 17, zu verbrauchen bis), leer: von Hand oder unbekannt. */
		datumArt: text('datum_art'),
		/** Im Code stand Tag 00: bekannt ist nur der Monat, `haltbar_bis` ist sein letzter Tag. */
		nurMonat: boolean('nur_monat').notNull().default(false),
		/** GS1 10. */
		los: text('los'),
		/** GS1 21: diese eine Packung. */
		serie: text('serie'),
		eingeraeumtAm: timestamp('eingeraeumt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('vorrat_charge_vorrat_idx').on(t.vorratId, t.haltbarBis)]
);

/* ------------------------------------------------------------------ */
/* Scanstation (2026-12-06, styr-intern #62, #63, #71)                      */
/* ------------------------------------------------------------------ */

/**
 * Ein Produktcode und was er bei uns ist. Mehrere Codes dürfen auf
 * dasselbe Lebensmittel zeigen (Marken, Multipack). `code` ist die GTIN
 * mit 14 Stellen (lib/scan.ts, `gtin_normalisieren`), führende Nullen
 * eingeschlossen.
 *
 * Solange `lebensmittelId` leer ist, ist der Code bekannt, aber noch
 * nicht zugeordnet („Später zuordnen“); seine Scans warten in
 * `scan_eingang`.
 */
export const produkt = pgTable(
	'produkt',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		code: text('code').notNull(),
		lebensmittelId: uuid('lebensmittel_id').references(() => lebensmittel.id, {
			onDelete: 'set null'
		}),
		/** Name von Open Food Facts oder von Hand („Classic Spülmaschinentabs“). */
		bezeichnung: text('bezeichnung'),
		marke: text('marke'),
		/** Packungsgröße, wie Open Food Facts sie nennt („500 g“), nur zur Anzeige. */
		packung: text('packung'),
		/** Was ein Scan bucht: 1 Dose, 500 g, 6 Packungen (Multipack). */
		menge: doublePrecision('menge').notNull().default(1),
		einheit: text('einheit').notNull().default('Packung'),
		/** Wohin es kommt, wenn das Lebensmittel noch keine Vorratszeile hat. */
		ort: text('ort'),
		/** Open Food Facts: `gefunden`, `unbekannt` oder `fehler` (dann später noch einmal). */
		nachschlag: text('nachschlag'),
		nachgeschlagenAm: timestamp('nachgeschlagen_am', { withTimezone: true }),
		/**
		 * Foto von Open Food Facts (2026-12-06): `gefunden`, `keins` oder
		 * `fehler` (dann holt `produktbilder_nachziehen()` es später).
		 * Leer: noch nicht gefragt.
		 */
		bildNachschlag: text('bild_nachschlag'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('produkt_code_idx').on(t.code),
		index('produkt_lebensmittel_idx').on(t.lebensmittelId)
	]
);

/**
 * Ein Foto je Produkt (2026-12-06, lib/server/produktbild.ts). Von Open
 * Food Facts (`quelle` `off`, Vorderseite, 400 px) oder selbst
 * aufgenommen (`eigen`, im Browser auf 800 px verkleinert). Wie die
 * Rezeptbilder in der Datenbank, damit sie im täglichen Dump stecken;
 * ausgeliefert unter /produktbild/[produktId]. Ein eigenes Foto ersetzt
 * das von Open Food Facts und wird nie von ihm überschrieben.
 */
export const produktBild = pgTable('produkt_bild', {
	id: uuid('id').primaryKey().defaultRandom(),
	produktId: uuid('produkt_id')
		.notNull()
		.unique()
		.references(() => produkt.id, { onDelete: 'cascade' }),
	daten: bytea('daten').notNull(),
	typ: text('typ').notNull().default('image/jpeg'),
	groesse: integer('groesse').notNull(),
	quelle: text('quelle').notNull(),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
});

/**
 * Das Journal: jede Änderung an einer Vorratsmenge, von der Station,
 * von Hand (Plus, Minus, Eintragen) und vom Einräumen der Liste
 * (lib/server/vorrat.ts). `menge` ist die **tatsächlich** gebuchte
 * Differenz: Bei Bestand 3 und Entnahme 5 steht −3 hier, sonst machte
 * Rückgängig aus 0 eine 5.
 *
 * Überlebt das Löschen der Vorratszeile (`set null`) – was gebucht
 * wurde, bleibt für den Verbrauch später lesbar.
 */
export const vorratBuchung = pgTable(
	'vorrat_buchung',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		vorratId: uuid('vorrat_id').references(() => vorrat.id, { onDelete: 'set null' }),
		lebensmittelId: uuid('lebensmittel_id')
			.notNull()
			.references(() => lebensmittel.id, { onDelete: 'cascade' }),
		menge: doublePrecision('menge').notNull(),
		einheit: text('einheit').notNull(),
		ort: text('ort'),
		produktId: uuid('produkt_id').references(() => produkt.id, { onDelete: 'set null' }),
		/** `station`, `kamera`, `hand`, `liste`, `kochen`, `waage`, `bon` oder `umzug` (Lebensmittel zusammengeführt). */
		quelle: text('quelle').notNull(),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'set null' }),
		/** Name der Station („HWR“), wenn sie gebucht hat. */
		station: text('station'),
		/** Eindeutiger Schlüssel vom Gerät je Scan: zweimal gesendet bucht einmal. */
		schluessel: text('schluessel'),
		/** Wie viele Scans und wie viel je Scan – für + und − an der Station. */
		anzahl: doublePrecision('anzahl'),
		jeScan: doublePrecision('je_scan'),
		zeitpunkt: timestamp('zeitpunkt', { withTimezone: true }).notNull().defaultNow(),
		zurueckgenommenAm: timestamp('zurueckgenommen_am', { withTimezone: true }),
		/** Die Buchung hat die Vorratszeile angelegt: Rückgängig nimmt sie wieder weg. */
		zeileAngelegt: boolean('zeile_angelegt').notNull().default(false),
		/** Station im Einräumen: welcher Kauf damit eingeräumt ist. */
		kaufId: uuid('kauf_id'),
		/** Station im Einräumen: der Posten, der dabei aus dem Wagen ging (für Rückgängig). */
		postenZurueck: jsonb('posten_zurueck'),
		/** Die Buchung hat das Lebensmittel auf die Liste gesetzt (Mindestmenge). */
		postenAngelegt: uuid('posten_angelegt'),
		/** Nach dem Kochen abgebucht: zu welchem Kochen (für ein gemeinsames Rückgängig). */
		gekochtId: uuid('gekocht_id').references(() => gekocht.id, { onDelete: 'set null' }),
		/**
		 * Welche Chargen die Buchung bewegt hat, mit Datum, Art, Los und
		 * Seriennummer (`ChargenTeil[]`, lib/server/chargen.ts). So kann
		 * Rückgängig eine geleerte und gelöschte Charge wieder anlegen.
		 * Leer bei Buchungen vor dem 2026-12-18.
		 */
		chargen: jsonb('chargen'),
		/** Kennung des Kassenbons, der gebucht hat (Quelle `bon`, lib/server/bon_zeilen.ts). */
		beleg: text('beleg')
	},
	(t) => [
		uniqueIndex('vorrat_buchung_schluessel_idx').on(t.schluessel),
		index('vorrat_buchung_beleg_idx').on(t.beleg),
		index('vorrat_buchung_zeit_idx').on(t.zeitpunkt),
		/** Jeder Scan und jede Zeile eines Kassenbons fragt, was rund um einen Einkauf gebucht ist (bon_zeilen.ts › umfeld). */
		index('vorrat_buchung_lebensmittel_idx').on(t.lebensmittelId, t.zeitpunkt),
		index('vorrat_buchung_vorrat_idx').on(t.vorratId),
		index('vorrat_buchung_gekocht_idx').on(t.gekochtId)
	]
);

/**
 * Scans, deren Code noch keinem Lebensmittel zugeordnet ist (styr-intern #71).
 * „Später zuordnen“ an der Station legt sie hier ab, am iPhone werden
 * sie auf der Vorratsseite abgearbeitet. Zuordnen bucht nach, was beim
 * Einräumen gescannt wurde; Entnahmen werden nur zugeordnet.
 */
export const scanEingang = pgTable(
	'scan_eingang',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		produktId: uuid('produkt_id')
			.notNull()
			.references(() => produkt.id, { onDelete: 'cascade' }),
		/** `ein` oder `aus`. */
		richtung: text('richtung').notNull(),
		/** Vielfaches der Menge je Scan (×6 von der Befehlskarte). */
		anzahl: doublePrecision('anzahl').notNull().default(1),
		schluessel: text('schluessel'),
		station: text('station'),
		gescanntAm: timestamp('gescannt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('scan_eingang_schluessel_idx').on(t.schluessel),
		index('scan_eingang_produkt_idx').on(t.produktId)
	]
);

/**
 * Was ein Name auf dem Kassenbon bei uns ist (2026-12-26,
 * lib/server/kassenbon.ts), das Gegenstück zu `produkt` für Codes:
 * „G&G SPAGHETTI 500G“ bei EDEKA sind 500 g Spaghetti. Steht erst da, wenn
 * es ein Mensch bestätigt hat, danach fragt niemand mehr.
 */
export const bonName = pgTable(
	'bon_name',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Die Kette, vereinheitlicht (`laden_kennung()`), leer ohne Angabe. Derselbe Name kann anderswo etwas anderes sein. */
		laden: text('laden').notNull(),
		/** Nur Buchstaben und Ziffern, groß: Leerzeichen und Punkte liest niemand zweimal gleich. */
		kennung: text('kennung').notNull(),
		/** Wie er zuletzt gedruckt war, zum Zeigen. */
		text: text('text').notNull(),
		/** Leer: kommt nie in den Vorrat (Brötchen, Blumen). */
		lebensmittelId: uuid('lebensmittel_id').references(() => lebensmittel.id, { onDelete: 'cascade' }),
		/** Was ein Stück auf dem Bon im Vorrat ist: 500 g, 1 Packung. Leer bei Gewogenem, das in g oder kg geführt wird. */
		menge: doublePrecision('menge'),
		einheit: text('einheit'),
		/** `menge` gilt je Kilo: Bananen werden gewogen, im Vorrat zählen sie als Stück. */
		jeKilo: boolean('je_kilo').notNull().default(false),
		/** Wohin es kommt, wenn es noch keine Vorratszeile hat. */
		ort: text('ort'),
		/** Darf eine Vorratszeile anlegen, wenn es keine gibt: Das hat jemand so gesagt. Löscht jemand die Zeile, ist es vorbei (bestand.ts › zeile_loeschen). */
		anlegen: boolean('anlegen').notNull().default(false),
		/** Das Lebensmittel entstand erst dafür. War es ein Irrtum, geht es wieder mit. */
		lebensmittelNeu: boolean('lebensmittel_neu').notNull().default(false),
		/** Was hier stand, bevor es zuletzt jemand sagte, für Rückgängig (kassenbon.ts › Vorher). */
		vorher: jsonb('vorher'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztAm: timestamp('zuletzt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('bon_name_idx').on(t.laden, t.kennung), index('bon_name_lebensmittel_idx').on(t.lebensmittelId)]
);

/**
 * Was ein Kassenbon eingeräumt hat, je Zeile (2026-12-26, lib/server/bon_zeilen.ts).
 * `menge` ist, was die Zeile im Ganzen ausmacht. Was davon andere eingeräumt
 * haben, steht in `bon_deckung`, den Rest bucht der Bon selbst.
 */
export const bonZeile = pgTable(
	'bon_zeile',
	{
		/** Kennung beim Absender: „kvit:1234“. */
		beleg: text('beleg').notNull(),
		nr: integer('nr').notNull(),
		lebensmittelId: uuid('lebensmittel_id')
			.notNull()
			.references(() => lebensmittel.id, { onDelete: 'cascade' }),
		/** 0: Es ging nur von der Einkaufsliste, der Vorrat führt es nicht. */
		menge: doublePrecision('menge').notNull(),
		einheit: text('einheit').notNull(),
		/** Wie viele Stück das auf dem Bon sind. Daran misst sich, was in einer anderen Einheit gebucht ist. */
		anzahl: doublePrecision('anzahl').notNull().default(1),
		ort: text('ort'),
		/** Wann an der Kasse. Was drumherum gebucht wurde, gehört dazu (lib/kassenbon.ts › zeiten). */
		kasseAm: timestamp('kasse_am', { withTimezone: true }).notNull(),
		/** Die Uhrzeit stand auf dem Bon. Sonst ist es der Beginn des Tages. */
		genau: boolean('genau').notNull(),
		am: timestamp('am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.beleg, t.nr] }), index('bon_zeile_lebensmittel_idx').on(t.lebensmittelId, t.kasseAm)]
);
export type BonZeileRow = typeof bonZeile.$inferSelect;

/**
 * Wie viel es auf diesem einen Bon ist, wenn jemand die Menge berichtigt hat:
 * drei Packungen statt zwei. Fürs nächste Mal gilt das nicht, dafür steht in
 * `bon_name`, was ein Stück ist.
 */
export const bonMenge = pgTable(
	'bon_menge',
	{
		beleg: text('beleg').notNull(),
		nr: integer('nr').notNull(),
		/** Liest der Absender den Bon neu und zählt anders, gilt es für diese Nummer nicht mehr. */
		kennung: text('kennung').notNull(),
		menge: doublePrecision('menge').notNull(),
		einheit: text('einheit').notNull(),
		am: timestamp('am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.beleg, t.nr] })]
);

/** Wie viel einer fremden Buchung (Liste, Station, Kamera, Hand) welche Zeile welches Bons deckt. Jedes Gramm zählt nur einmal. */
export const bonDeckung = pgTable(
	'bon_deckung',
	{
		buchungId: uuid('buchung_id')
			.notNull()
			.references(() => vorratBuchung.id, { onDelete: 'cascade' }),
		beleg: text('beleg').notNull(),
		nr: integer('nr').notNull(),
		/** In der Einheit der Buchung. */
		menge: doublePrecision('menge').notNull(),
		/** Dasselbe in der Einheit der Zeile. */
		zaehlt: doublePrecision('zaehlt').notNull()
	},
	(t) => [
		primaryKey({ columns: [t.buchungId, t.beleg, t.nr] }),
		foreignKey({ columns: [t.beleg, t.nr], foreignColumns: [bonZeile.beleg, bonZeile.nr] }).onDelete('cascade'),
		index('bon_deckung_zeile_idx').on(t.beleg, t.nr)
	]
);

/* ------------------------------------------------------------------ */
/* Einkaufsliste                                                       */
/* ------------------------------------------------------------------ */

/**
 * Ein Posten haengt entweder an einem Lebensmittel oder ist Freitext
 * ("Blumen für Oma"). Genau eins von beiden ist gesetzt.
 */
export const einkaufsposten = pgTable(
	'einkaufsposten',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		lebensmittelId: uuid('lebensmittel_id').references(() => lebensmittel.id, {
			onDelete: 'cascade'
		}),
		freitext: text('freitext'),
		menge: doublePrecision('menge'),
		einheit: text('einheit'),
		notiz: text('notiz'),
		erledigt: boolean('erledigt').notNull().default(false),
		erledigtAm: timestamp('erledigt_am', { withTimezone: true }),
		erledigtVon: uuid('erledigt_von').references(() => benutzer.id, {
			onDelete: 'set null'
		}),
		hinzugefuegtVon: uuid('hinzugefuegt_von').references(() => benutzer.id, {
			onDelete: 'set null'
		}),
		hinzugefuegtAm: timestamp('hinzugefuegt_am', { withTimezone: true })
			.notNull()
			.defaultNow(),
		/**
		 * Schluessel des gespiegelten Eintrags in `todo.einkaufsliste`.
		 * Einbahnstrasse: Styr schreibt, HA liest. Siehe
		 * docs/architektur.md, Abschnitt Einkaufsliste.
		 */
		haUid: text('ha_uid')
	},
	(t) => [index('einkaufsposten_erledigt_idx').on(t.erledigt)]
);

/**
 * Wann was gekauft wurde (2026-12-04) – die Grundlage für „Bald wieder
 * dran“. Einkaufsposten taugen dafür nicht, „Aufräumen“ und „Einräumen“
 * löschen sie. Geschrieben beim Abhaken eines Postens, der an einem
 * Lebensmittel hängt; wird der Haken zurückgenommen, geht die Zeile
 * wieder weg (über `postenId`, ohne Fremdschlüssel, weil der Posten
 * später gelöscht wird und der Kauf bleiben soll).
 */
export const kauf = pgTable(
	'kauf',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		lebensmittelId: uuid('lebensmittel_id')
			.notNull()
			.references(() => lebensmittel.id, { onDelete: 'cascade' }),
		postenId: uuid('posten_id'),
		menge: doublePrecision('menge'),
		einheit: text('einheit'),
		gekauftAm: timestamp('gekauft_am', { withTimezone: true }).notNull().defaultNow(),
		gekauftVon: uuid('gekauft_von').references(() => benutzer.id, { onDelete: 'set null' }),
		/**
		 * Wann dieser Kauf im Vorrat angekommen ist (2026-12-06, Scanstation,
		 * styr-intern #58): gesetzt von „Einräumen“ auf der Liste für alles, was
		 * es gebucht hat, und von der Station beim Scan. Leer heißt: gekauft,
		 * aber noch nicht eingeräumt. Daran erkennt die Station einen
		 * frischen Einkauf, auch nachdem „Aufräumen“ die Posten gelöscht hat.
		 */
		eingeraeumtAm: timestamp('eingeraeumt_am', { withTimezone: true }),
		/** `liste`, `station`, `kamera` oder `bon`: Nur was die Liste eingeräumt hat, hält die Station beim Entnehmen auf. */
		eingeraeumtDurch: text('eingeraeumt_durch'),
		/** Der Kassenbon, auf dem dieser Kauf stand (2026-12-26, lib/server/kassenbon.ts). Führt der Vorrat es nicht, bleibt `eingeraeumt_am` leer. */
		beleg: text('beleg'),
		/** Stand nirgends abgehakt, nur auf dem Bon: Nimmt ihn jemand zurück, geht die Zeile weg. */
		belegAngelegt: boolean('beleg_angelegt').notNull().default(false),
		/** Der Posten, den der Bon dabei von der Liste nahm, für Rückgängig. */
		postenZurueck: jsonb('posten_zurueck'),
		/** Seit wann es auf der Liste stand. Erst nach der Kasse notiert, ist es ein anderer Einkauf. Leer bei Käufen von vor dem 2026-12-27. */
		notiertAm: timestamp('notiert_am', { withTimezone: true })
	},
	(t) => [
		index('kauf_lebensmittel_idx').on(t.lebensmittelId, t.gekauftAm),
		uniqueIndex('kauf_posten_idx').on(t.postenId)
	]
);

/* ------------------------------------------------------------------ */
/* Rezepte                                                             */
/* ------------------------------------------------------------------ */

/**
 * Ein Rezept. Schritte und Zutaten stehen in `rezept_schritt` und
 * `rezept_zutat`; geschrieben wird alles zusammen über das
 * Rezeptdokument (lib/server/rezept_dokument.ts).
 */
export const rezept = pgTable(
	'rezept',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		titel: text('titel').notNull(),
		beschreibung: text('beschreibung'),
		portionen: integer('portionen').notNull().default(4),
		dauerMinuten: integer('dauer_minuten'),
		/**
		 * Die Zubereitung als freier Text, wie sie bis 2026-12-23 geführt
		 * wurde. Gefüllt heißt: noch nicht in Schritte umgezogen
		 * (lib/server/rezept_umzug.ts). Danach leer, der Text steht in der
		 * ersten Fassung.
		 */
		anleitung: text('anleitung'),
		/** Woher das Rezept stammt: Kochbuch, Link, "von Mama". */
		quelle: text('quelle'),
		/** Das Titelbild. */
		bildId: uuid('bild_id').references((): AnyPgColumn => rezeptSchrittBild.id, { onDelete: 'set null' }),
		/** Zählt bei jedem Sichern hoch. Wer eine ältere schickt, bekommt 409. */
		version: integer('version').notNull().default(1),
		/**
		 * Die letzten Sicherungen des Editors, jede mit der Id, die er ihr gab,
		 * und der Version, die sie ergab. Ging die Antwort verloren, sieht er
		 * hier, ob sie ankam.
		 */
		sicherungen: jsonb('sicherungen').$type<{ id: string; version: number }[]>().notNull().default([]),
		/** Was noch jemand nachsehen soll, siehe `Rezeptdokument.fraglich`. */
		fraglich: jsonb('fraglich').$type<string[]>().notNull().default([]),
		/**
		 * Mit welcher Lesart von Zeit und Hitze es gesichert ist (2026-12-27,
		 * `LESART` in lib/schritt_details.ts). Ältere werden beim Lesen
		 * berichtigt. Wer 1 ist, sagt die Datenbank selbst, auch nach einem
		 * Zurückspielen.
		 */
		lesart: smallint('lesart').notNull().default(1),
		/** Noch nicht „Fertig“: steht nur in der Übersicht unter „Entwürfe“. */
		entwurf: boolean('entwurf').notNull().default(false),
		varianteVon: uuid('variante_von').references((): AnyPgColumn => rezept.id, { onDelete: 'set null' }),
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		/**
		 * Letzte Änderung, für LAST-MODIFIED im Kalender-Abo (2026-12-06,
		 * styr-intern #36). Drizzle setzt sie bei jedem `update()` selbst.
		 */
		geaendertAm: timestamp('geaendert_am', { withTimezone: true })
			.notNull()
			.defaultNow()
			.$onUpdate(() => new Date()),
		/** Wer zuletzt gesichert hat und wozu: Danach richtet sich, ob der Stand davor eine Fassung wird. */
		geaendertVon: uuid('geaendert_von').references(() => benutzer.id, { onDelete: 'set null' }),
		geaendertAnlass: text('geaendert_anlass')
	},
	(t) => [check('rezept_variante_check', sql`${t.varianteVon} <> ${t.id}`)]
);

/**
 * Alle Fotos eines Rezepts, das Titelbild und die der Schritte. Welches
 * wo hingehört, steht am Rezept (`rezept.bild_id`) und am Schritt
 * (`rezept_schritt.bild_id`). Gelöscht wird ein Foto erst, wenn weder
 * das Rezept noch eine Fassung es nennt (`fotos_aufraeumen()` in
 * lib/server/schrittbilder.ts).
 *
 * **In der Datenbank**, nicht als Datei daneben: So stecken sie in
 * demselben täglichen `pg_dump` wie alles andere (siehe docker/), und
 * eine Wiederherstellung bringt Rezept und Fotos zusammen zurück. Eigene
 * Tabelle, damit die Liste der Rezepte sie nicht mitlädt. Der Browser
 * verkleinert vor dem Hochladen (lib/bild.ts), eins wiegt ein paar
 * hundert Kilobyte.
 */
export const rezeptSchrittBild = pgTable(
	'rezept_schritt_bild',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		/**
		 * Stelle und Text des Schritts im alten freien Text. Der Umzug leert
		 * beide, sobald er das Foto zugeordnet hat. Gefüllt heißt: Zu diesem
		 * Foto fand sich kein Schritt, es wird behalten.
		 */
		nr: integer('nr'),
		schrittText: text('schritt_text'),
		daten: bytea('daten').notNull(),
		typ: text('typ').notNull().default('image/jpeg'),
		groesse: integer('groesse').notNull(),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('rezept_schritt_bild_rezept_idx').on(t.rezeptId)]
);

/**
 * Ein Schritt ist ein Datensatz und eine Seite, im Editor, im Kochmodus
 * und an der Waage gleich (2026-12-23). Die Felder erklärt
 * `Rezeptschritt` in lib/rezept_dokument.ts.
 */
export const rezeptSchritt = pgTable(
	'rezept_schritt',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		position: integer('position').notNull().default(0),
		/** Überschrift, die mit diesem Schritt beginnt. */
		abschnitt: text('abschnitt'),
		text: text('text').notNull().default(''),
		dauerSekunden: integer('dauer_sekunden'),
		laeuftAllein: boolean('laeuft_allein').notNull().default(false),
		/** `haende`, `herd`, `ofen` oder ein eigener Name. */
		platz: text('platz'),
		grad: integer('grad'),
		hitze: text('hitze'),
		/** Worauf der Schritt wartet. null: auf den vorigen. Leer: auf nichts. */
		nach: uuid('nach').array(),
		bildId: uuid('bild_id').references(() => rezeptSchrittBild.id, { onDelete: 'set null' }),
		/** Der Schritt steht für ein ganzes anderes Rezept. */
		unterrezeptId: uuid('unterrezept_id').references(() => rezept.id, { onDelete: 'set null' }),
		unterrezeptFaktor: doublePrecision('unterrezept_faktor').notNull().default(1),
		/** Aus einer Aufnahme, bis zum Durchsehen. */
		dauerGemessenS: integer('dauer_gemessen_s')
	},
	(t) => [
		index('rezept_schritt_rezept_idx').on(t.rezeptId, t.position),
		index('rezept_schritt_bild_idx').on(t.bildId),
		index('rezept_schritt_unterrezept_idx').on(t.unterrezeptId),
		check('rezept_schritt_dauer_check', sql`${t.dauerSekunden} > 0`),
		check('rezept_schritt_gemessen_check', sql`${t.dauerGemessenS} >= 0`),
		check('rezept_schritt_faktor_check', sql`${t.unterrezeptFaktor} > 0`),
		check('rezept_schritt_kreis_check', sql`${t.unterrezeptId} <> ${t.rezeptId}`)
	]
);

/**
 * Dieselbe Zutat in zwei Schritten sind zwei Zeilen; Listen fassen sie
 * zusammen (lib/server/rezept_entfalten.ts). Ohne `schritt_id` gehört
 * sie zu keinem Schritt.
 */
export const rezeptZutat = pgTable(
	'rezept_zutat',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		schrittId: uuid('schritt_id').references(() => rezeptSchritt.id, { onDelete: 'set null' }),
		lebensmittelId: uuid('lebensmittel_id').references(() => lebensmittel.id, {
			onDelete: 'set null'
		}),
		freitext: text('freitext'),
		menge: doublePrecision('menge'),
		einheit: text('einheit'),
		position: integer('position').notNull().default(0),
		/** Aus: bleibt bei anderer Portionszahl gleich („1 Lorbeerblatt“). */
		skaliert: boolean('skaliert').notNull().default(true),
		ersatz: text('ersatz'),
		/** Was die Waage beim Aufnehmen gemessen hat, bis zum Durchsehen. */
		gemessen: doublePrecision('gemessen')
	},
	(t) => [
		index('rezept_zutat_rezept_idx').on(t.rezeptId),
		index('rezept_zutat_schritt_idx').on(t.schrittId),
		check('rezept_zutat_gemessen_check', sql`${t.gemessen} >= 0`)
	]
);

/**
 * Frühere Stände eines Rezepts, je Bearbeitung einer
 * (lib/server/rezept_dokument.ts). `inhalt` ist das ganze Dokument.
 */
export const rezeptFassung = pgTable(
	'rezept_fassung',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		nr: integer('nr').notNull(),
		name: text('name'),
		/** Wobei der Stand entstanden ist: `bearbeitet`, `gekocht`, `aufnahme` oder `zurueckgeholt`. */
		anlass: text('anlass').notNull(),
		inhalt: jsonb('inhalt').$type<Fassungsinhalt>().notNull(),
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('rezept_fassung_nr_idx').on(t.rezeptId, t.nr),
		check('rezept_fassung_anlass_check', sql`${t.anlass} in ('bearbeitet', 'gekocht', 'aufnahme', 'zurueckgeholt')`)
	]
);

/**
 * Ein Rezept, das gerade beim Kochen aufgenommen wird. In der Datenbank,
 * nicht im Speicher: Eine Aufnahme überlebt einen Neustart.
 */
export const aufnahme = pgTable(
	'aufnahme',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		/** `neu` oder `nachkochen`. */
		art: text('art').notNull(),
		schrittId: uuid('schritt_id').references(() => rezeptSchritt.id, { onDelete: 'set null' }),
		schrittBeginn: timestamp('schritt_beginn', { withTimezone: true }),
		/** Alles Übrige aus `Aufnahmelage` (lib/aufnahme.ts): Phase, was nebenbei läuft, Herkunft. */
		lage: jsonb('lage').$type<Omit<Aufnahmelage, 'art' | 'jetzt'>>().notNull(),
		/** Nachkochen: die Kopie, wie sie zu Beginn war. Daran misst sich, was anders wurde. */
		vorlage: jsonb('vorlage').$type<Vorlage>(),
		/** Letzte Handlung. Eine vergessene Aufnahme soll die Waage nicht für immer belegen. */
		zuletztAm: timestamp('zuletzt_am', { withTimezone: true }).notNull().defaultNow(),
		begonnenVon: uuid('begonnen_von').references(() => benutzer.id, { onDelete: 'set null' }),
		begonnenAm: timestamp('begonnen_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('aufnahme_rezept_idx').on(t.rezeptId),
		check('aufnahme_art_check', sql`${t.art} in ('neu', 'nachkochen')`)
	]
);

/**
 * Was in einer Aufnahme geschah, in dieser Reihenfolge. `handlung` ist die
 * Id vom Gerät: Kommt dieselbe zweimal an, zählt sie einmal, auch nach
 * einem Neustart und nach dem Ende der Aufnahme. `vorher` und `nachher` sind die Stände davor und danach:
 * Rückgängig nimmt genau diesen Unterschied zurück. Beide leer, wenn die
 * Handlung zurückgenommen oder zu lange her ist.
 */
export const aufnahmeHandlung = pgTable(
	'aufnahme_handlung',
	{
		nr: bigint('nr', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		handlung: text('handlung').notNull(),
		/** Was es war, für „Zurückgenommen: 500 g Mehl“. */
		was: text('was').notNull(),
		/** Was dabei auf der Waage lag, in g: Beim Zurücknehmen liegt es wieder da. */
		gewogen: integer('gewogen'),
		vorher: jsonb('vorher').$type<Aufnahme>(),
		nachher: jsonb('nachher').$type<Aufnahme['dokument']>()
	},
	(t) => [uniqueIndex('aufnahme_handlung_idx').on(t.rezeptId, t.handlung)]
);

/* ------------------------------------------------------------------ */
/* Essensplan                                                          */
/* ------------------------------------------------------------------ */

/**
 * Was wann gekocht wird. Ein Eintrag je Essen, ein Essen je Tag ist
 * der Normalfall – mehrere am selben Tag verbietet nichts.
 *
 * `datum` ist ein **Kalendertag ohne Uhrzeit** (`date`, als Zeichenkette
 * gefuehrt). Alles andere waere hier falsch: Ein Essensplan kennt
 * keine Zeitzonen, und "Dienstag" soll Dienstag bleiben, egal von wo
 * jemand draufsieht.
 *
 * Entweder haengt der Eintrag an einem Rezept, oder er traegt
 * Freitext ("Reste", "essen gehen"). Wird ein Rezept geloescht,
 * verschwindet es auch aus dem Plan – ein Plan, der auf ein
 * geloeschtes Rezept zeigt, waere eine Luege.
 */
export const essensplan = pgTable(
	'essensplan',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		datum: date('datum', { mode: 'string' }).notNull(),
		rezeptId: uuid('rezept_id').references(() => rezept.id, { onDelete: 'cascade' }),
		freitext: text('freitext'),
		/** Für wie viele gekocht wird. Leer: wie im Rezept. */
		portionen: integer('portionen'),
		/** Fuer mehrere Essen am selben Tag. */
		position: integer('position').notNull().default(0),
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		/**
		 * Letzte Änderung, für LAST-MODIFIED im Kalender-Abo (2026-12-06,
		 * styr-intern #36). Drizzle setzt sie bei jedem `update()` selbst.
		 */
		geaendertAm: timestamp('geaendert_am', { withTimezone: true })
			.notNull()
			.defaultNow()
			.$onUpdate(() => new Date())
	},
	(t) => [
		index('essensplan_datum_idx').on(t.datum),
		check('essensplan_portionen_check', sql`${t.portionen} between 1 and 99`)
	]
);

/**
 * Ein Essen ist fertig gekocht (2026-12-14, lib/server/verbrauch.ts):
 * „Fertig“ nach dem letzten Schritt legt die Zeile an. Solange
 * `erledigtAm` leer ist, fragt Heute nach, was verbraucht ist.
 */
export const gekocht = pgTable(
	'gekocht',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		rezeptId: uuid('rezept_id')
			.notNull()
			.references(() => rezept.id, { onDelete: 'cascade' }),
		gekochtAm: timestamp('gekocht_am', { withTimezone: true }).notNull().defaultNow(),
		gekochtVon: uuid('gekocht_von').references(() => benutzer.id, { onDelete: 'set null' }),
		/** Für wie viele gekocht wurde. Leer: wie im Rezept. */
		portionen: doublePrecision('portionen'),
		/** Abgebucht oder „Nichts abbuchen“. Was gebucht ist, steht im Journal. */
		erledigtAm: timestamp('erledigt_am', { withTimezone: true }),
		erledigtVon: uuid('erledigt_von').references(() => benutzer.id, { onDelete: 'set null' })
	},
	(t) => [index('gekocht_rezept_idx').on(t.rezeptId, t.gekochtAm)]
);

/**
 * Eine laufende Kochsitzung (2026-12-27), damit sie einen Neustart übersteht:
 * Sonst klingelte ein Timer nie, wenn Styr eingespielt wird, während das
 * Handy gesperrt daneben liegt. Gelesen wird sie nur beim Start, geführt
 * wird sie im Speicher (lib/server/kochen.ts).
 */
export const kochsitzung = pgTable('kochsitzung', {
	rezeptId: uuid('rezept_id')
		.primaryKey()
		.references(() => rezept.id, { onDelete: 'cascade' }),
	stand: jsonb('stand').notNull(),
	geaendertAm: timestamp('geaendert_am', { withTimezone: true }).notNull().defaultNow()
});

/* ------------------------------------------------------------------ */
/* Push                                                                */
/* ------------------------------------------------------------------ */

/**
 * Ein Eintrag je Geraet, nicht je Benutzer: Viele haben iPhone und iPad.
 * Auf iOS entsteht eine Anmeldung erst, wenn die Seite ueber "Zum
 * Home-Bildschirm" installiert ist – im Safari-Tab gibt es keine
 * Erlaubnisabfrage.
 */
export const pushAnmeldung = pgTable(
	'push_anmeldung',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		endpunkt: text('endpunkt').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		geraetename: text('geraetename'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztBenutztAm: timestamp('zuletzt_benutzt_am', { withTimezone: true })
	},
	(t) => [uniqueIndex('push_endpunkt_idx').on(t.endpunkt)]
);

/**
 * Schlüssel für Kurzbefehle, Sprachassistenten und Integrationen (2026-12-04,
 * lib/server/api_schluessel.ts). Persönliche Schlüssel hängen an einer Person,
 * damit ein per Siri eingetragener Posten weiß, von wem er kommt.
 * Systemschlüssel (`system = true`, `benutzer_id = null`, z. B. für die
 * Home-Assistant-App) gehören dem Haushalt und blockieren keine Ersteinrichtung.
 * Gespeichert wird nur der SHA-256 des Schlüssels; im Klartext sieht man ihn
 * einmal beim Anlegen.
 */
export const apiSchluessel = pgTable(
	'api_schluessel',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'cascade' }),
		/** System-/Integrationsschlüssel ohne zugeordnete Person (z. B. Home Assistant App). */
		system: boolean('system').notNull().default(false),
		/** Wofür, frei gewählt: "Kurzbefehl iPhone", "Home Assistant (App)". */
		name: text('name').notNull(),
		hash: text('hash').notNull(),
		/** Die ersten Zeichen, um Schlüssel auseinanderzuhalten ("styr_Ab3x…"). */
		anfang: text('anfang').notNull(),
		/** Geltungsbereich: `liste` (nur /api/liste) oder `haushalt` (vollständige /api/v1/). */
		bereich: text('bereich').notNull().default('liste'),
		/** Nur bei einer Verbindung mit Home Assistant. Ohne Auswahl gilt der bisherige Bereich. */
		freigaben: jsonb('freigaben').$type<import('#lib/ha_freigaben').Freigaben>(),
		/** Vom Verbund für diese App ausgestellt (`pleje`, lib/server/verbund.ts); „Trennen“ löscht ihn mit. `kvit` nur an dem vom Anklopfen (lib/server/api_schluessel.ts). */
		fuer: text('fuer'),
		/**
		 * Wer ihn im Verbund entstehen ließ: die Person, die verbunden hat, oder
		 * der Schlüssel, über den Home Assistant vermittelt hat. Er endet mit
		 * ihnen, denn sie haben bestimmt, wohin er geht.
		 */
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		ueberId: uuid('ueber_id').references((): AnyPgColumn => apiSchluessel.id, { onDelete: 'cascade' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztBenutztAm: timestamp('zuletzt_benutzt_am', { withTimezone: true })
	},
	(t) => [uniqueIndex('api_schluessel_hash_idx').on(t.hash)]
);

/**
 * Gekoppelte Scanstationen (2026-12-06, styr-intern #74, lib/server/station_geraet.ts).
 * Ein Gerät an der Wand ist keine Person: Es meldet sich nicht als
 * Person an, sondern trägt ein eigenes Cookie, das nur die Stationsseite
 * öffnet. Gespeichert wird nur der SHA-256 des Schlüssels und des
 * Koppelcodes, wie bei `api_schluessel`.
 */
export const station = pgTable(
	'station',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Steht im Journal (`vorrat_buchung.station`) und oben an der Station: "HWR". */
		name: text('name').notNull(),
		/** Ort neuer Vorratszeilen und der beim Entnehmen bevorzugte (`lagerort`). */
		ort: text('ort').notNull().default('hwr'),
		/** Hash des Geräteschlüssels im Cookie; leer = (noch) nicht gekoppelt. */
		schluesselHash: text('schluessel_hash'),
		/** Hash des Koppelcodes, gilt einmal und bis `koppelBis`. */
		koppelHash: text('koppel_hash'),
		koppelBis: timestamp('koppel_bis', { withTimezone: true }),
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		gekoppeltAm: timestamp('gekoppelt_am', { withTimezone: true }),
		zuletztGesehen: timestamp('zuletzt_gesehen', { withTimezone: true })
	},
	(t) => [uniqueIndex('station_schluessel_idx').on(t.schluesselHash), uniqueIndex('station_koppel_idx').on(t.koppelHash)]
);
export type Station = typeof station.$inferSelect;

/**
 * Küchenwaagen (2026-12-18, docs/waage.md): gekoppelt wie die Station,
 * aber mit einem Schlüssel im Kopf `Authorization` statt eines Cookies
 * (lib/server/waage_geraet.ts). Fassung, Akku und Empfang meldet die
 * Waage selbst, nur für die Anzeige unter Einstellungen › Waagen.
 */
export const waage = pgTable(
	'waage',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		/** Hash des Geräteschlüssels `styrw_…`; leer = (noch) nicht gekoppelt. */
		schluesselHash: text('schluessel_hash'),
		/** Hash des Koppelcodes, gilt einmal und bis `koppelBis`. */
		koppelHash: text('koppel_hash'),
		koppelBis: timestamp('koppel_bis', { withTimezone: true }),
		angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		gekoppeltAm: timestamp('gekoppelt_am', { withTimezone: true }),
		zuletztGesehen: timestamp('zuletzt_gesehen', { withTimezone: true }),
		/** MAC des Moduls in Hex, nur zur Anzeige. */
		geraet: text('geraet'),
		/** Firmware, die die Waage zuletzt gemeldet hat. */
		fassung: text('fassung'),
		/** Kennzeichen der Platine („testboard“, „platine-a“), wie die Waage es meldet. */
		platine: text('platine'),
		/** 0 bis 100. */
		akku: integer('akku'),
		laedt: boolean('laedt'),
		rssi: integer('rssi')
	},
	(t) => [uniqueIndex('waage_schluessel_idx').on(t.schluesselHash), uniqueIndex('waage_koppel_idx').on(t.koppelHash)]
);
export type Waage = typeof waage.$inferSelect;

/**
 * Die Firmware, die Styr für die Waagen bereithält: je Platine genau
 * eine Fassung, wie die Rezeptbilder in der Datenbank, damit sie im
 * täglichen Dump steckt. Platine und Fassung stehen im Abbild selbst
 * (esp_app_desc_t) und werden beim Hochladen daraus gelesen.
 */
export const waageFirmware = pgTable(
	'waage_firmware',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Kennzeichen der Platine, z. B. „testboard“. */
		platine: text('platine').notNull(),
		fassung: text('fassung').notNull(),
		daten: bytea('daten').notNull(),
		groesse: integer('groesse').notNull(),
		/** SHA-256 des Abbilds in Hex, berechnet beim Hochladen. */
		sha256: text('sha256').notNull(),
		hochgeladenVon: uuid('hochgeladen_von').references(() => benutzer.id, { onDelete: 'set null' }),
		hochgeladenAm: timestamp('hochgeladen_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('waage_firmware_platine_idx').on(t.platine)]
);

/**
 * Was dem ganzen Haushalt gehört, nicht einer Person: genau eine Zeile
 * (id = 1). Trägt den Token des Kalender-Abos (lib/server/kalender_abo.ts),
 * die stabile Instanz-ID für Integrationen (/api/v1/info) und optional
 * den Namen des Haushalts.
 */
export const haushalt = pgTable('haushalt', {
	id: integer('id').primaryKey().default(1),
	/** Stabile Kennung dieser Styr-Instanz (einmalig erzeugt, /api/v1/info). */
	instanzId: uuid('instanz_id').notNull().defaultRandom(),
	/** Optionaler Name des Haushalts (z. B. für die Anzeige in Home Assistant). */
	name: text('name'),
	/** Geheimer Teil der Adresse /kalender/abo/<token>.ics; leer = Abo aus. */
	kalenderToken: text('kalender_token')
});

/**
 * Andere Apps, mit denen Styr verbunden ist (docs/api.md › Verbund):
 * `pleje`, die Pflege von Haus und Technik (lib/server/verbund.ts), und
 * `kvit`, das Kassenbons liest (lib/server/kvit.ts).
 */
export const verbindung = pgTable('verbindung', {
	app: text('app').primaryKey(),
	/** Unter dieser Adresse erreicht Styr die App. */
	url: text('url').notNull(),
	/** Ihr Schlüssel. Styr braucht ihn im Klartext, um sich dort anzumelden. */
	schluessel: text('schluessel').notNull(),
	/** Adresse für Browser; leer, wenn es nur die Seite in Home Assistant gibt. */
	link: text('link'),
	/** Seite in Home Assistant (`/app/…`), wenn die App dort läuft. */
	haPfad: text('ha_pfad'),
	instanzId: text('instanz_id'),
	/** Kennt die andere App Styr auch? */
	gegenseitig: boolean('gegenseitig').notNull().default(false),
	/**
	 * Nur `kvit`: mit welchem Schlüssel von Styr die App hereinkommt
	 * (2026-12-26). Styr fragt dort nie an, `schluessel` ist dann leer. Wird
	 * er widerrufen, ist auch die Verbindung weg.
	 */
	schluesselId: uuid('schluessel_id').references(() => apiSchluessel.id, { onDelete: 'cascade' }),
	geaendertAm: timestamp('geaendert_am', { withTimezone: true }).notNull().defaultNow()
});
export type Verbindung = typeof verbindung.$inferSelect;

export type Benutzer = typeof benutzer.$inferSelect;
export type Lebensmittel = typeof lebensmittel.$inferSelect;
export type Vorrat = typeof vorrat.$inferSelect;
export type Einkaufsposten = typeof einkaufsposten.$inferSelect;
export type Rezept = typeof rezept.$inferSelect;
export type RezeptZutat = typeof rezeptZutat.$inferSelect;
export type Essensplan = typeof essensplan.$inferSelect;
export type Produkt = typeof produkt.$inferSelect;
export type VorratBuchung = typeof vorratBuchung.$inferSelect;
export type BonName = typeof bonName.$inferSelect;
export type VorratCharge = typeof vorratCharge.$inferSelect;
