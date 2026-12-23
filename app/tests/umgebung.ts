/**
 * Ersatz für `$app/env/private` in den Tests (vitest.config.ts). Alles
 * Freiwillige ist leer, damit nichts nach draußen schickt: kein Push,
 * keine Metriken, keine Spiegelung nach Home Assistant.
 */
export const DATABASE_URL = 'pglite://speicher';
export const DB_VERBINDUNGEN = 1;
export const SCHEIN_BENUTZER: string | undefined = undefined;
/* Anmeldung wie eine Instanz mit OIDC; Tests für andere Fälle setzen
   ihre eigene mit konfig_setzen() (lib/server/anmeldung_konfig.ts). */
export const OIDC_ISSUER: string | undefined = 'https://sso.test/realms/styr';
export const OIDC_CLIENT_ID: string | undefined = 'styr-test';
export const OIDC_CLIENT_SECRET: string | undefined = 'nicht-geheim';
export const OIDC_NAME = 'SSO';
export const OIDC_SCOPES: string[] | undefined = undefined;
export const OIDC_ANMELDUNG: 'eingeladen' | 'alle' | undefined = 'eingeladen';
export const OIDC_GRUPPEN: string[] = [];
export const OIDC_EMAILS: string[] = [];
export const LOKALE_KONTEN: boolean | undefined = undefined;
export const VAPID_PRIVATE_KEY: string | undefined = undefined;
export const VAPID_SUBJECT: string | undefined = undefined;
export const METRIK_URL: string | undefined = undefined;
export const HA_BASIS: string | undefined = undefined;
export const HA_TOKEN: string | undefined = undefined;
export const HA_LISTE = 'todo.einkaufsliste';
export const OPEN_FOOD_FACTS: 'an' | 'aus' | undefined = 'aus';
export const OFF_KONTAKT: string | undefined = undefined;
/* Aus; Tests setzen ihre eigene mit ki_setzen() (lib/server/ki_konfig.ts). */
export const KI_ANBIETER: 'aus' | 'claude' | 'openai' | 'kompatibel' | undefined = 'aus';
export const KI_SCHLUESSEL: string | undefined = undefined;
export const KI_MODELL: string | undefined = undefined;
export const KI_ADRESSE: string | undefined = undefined;
export const KI_SPRACHE_ADRESSE: string | undefined = undefined;
export const KI_SPRACHE_MODELL: string | undefined = undefined;
export const KI_SPRACHE_SCHLUESSEL: string | undefined = undefined;
export const HAUSHALT_NAME: string | undefined = undefined;
export const EIGENE_ADRESSE: string | undefined = undefined;
export const HA_APP_SLUG: string | undefined = undefined;
export const HA_INGRESS: 'an' | 'aus' | undefined = 'aus';
export const HA_INGRESS_VERTRAUT: string[] = ['172.30.32.2'];
export const HA_INGRESS_ANMELDUNG: 'eingeladen' | 'alle' | undefined = 'eingeladen';
/** Die Tests der Stationsseiten brauchen sie; aus prüft tests/station_geraet.test.ts eigens. */
export const STATIONEN: 'an' | 'aus' | undefined = 'an';
/** Aus prüft tests/waage.test.ts eigens. */
export const WAAGEN: 'an' | 'aus' | undefined = 'an';
export const WAAGE_CA_DATEI: string | undefined = undefined;
/** Aus `$app/env/public`; dasselbe Modul dient beiden Aliasen. */
export const VAPID_PUBLIC_KEY: string | undefined = undefined;
