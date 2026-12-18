/** Das Foto eines Rezepts für „Entdecken“ an der Waage (lib/server/waage_bild.ts). */
import type { RequestHandler } from './$types';
import { bild_fuer_waage } from '#lib/server/waage_bild';

export const GET: RequestHandler = ({ params, url }) => bild_fuer_waage('rezept', params.id, url);
