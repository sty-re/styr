/**
 * Liest aus dem Quelltext, welche Formularfelder eine Aktion auswertet:
 * `daten.get('ort')`, `getAll`, `has` und `feld(d, 'ort')`, auch in den
 * Hilfsfunktionen derselben Datei, die sie aufruft.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';

type Quelle = { aktionen: Map<string, ts.Node>; namen: Map<string, ts.Node> };
const gelesen = new Map<string, Quelle>();

function lesen(datei: string): Quelle {
	const da = gelesen.get(datei);
	if (da) return da;
	const q: Quelle = { aktionen: new Map(), namen: new Map() };
	const quelle = ts.createSourceFile(datei, readFileSync(datei, 'utf8'), ts.ScriptTarget.Latest, true);
	for (const s of quelle.statements) {
		if (ts.isFunctionDeclaration(s) && s.name) q.namen.set(s.name.text, s);
		if (!ts.isVariableStatement(s)) continue;
		for (const d of s.declarationList.declarations) {
			if (!ts.isIdentifier(d.name) || !d.initializer) continue;
			q.namen.set(d.name.text, d.initializer);
			if (d.name.text !== 'actions' || !ts.isObjectLiteralExpression(d.initializer)) continue;
			for (const p of d.initializer.properties) if (ts.isPropertyAssignment(p)) q.aktionen.set(p.name.getText(), p.initializer);
		}
	}
	gelesen.set(datei, q);
	return q;
}

/** `/vorrat?/umbenennen` → ['lebensmittel', 'name'] */
export function formularfelder(aktion: string): string[] {
	const [weg, name] = aktion.split('?/');
	const seite = lesen(`src/routes${weg}/+page.server.ts`);
	// Die Aktionen zu Codes teilen sich zwei Seiten (`...code_aktionen`).
	const q = seite.aktionen.has(name) ? seite : lesen('src/lib/server/codes.ts');
	const wurzel = seite.aktionen.get(name) ?? q.namen.get(name);
	if (!wurzel) throw new Error(`Der Quelltext von ${aktion} ließ sich nicht finden.`);

	const felder = new Set<string>();
	const besucht = new Set<ts.Node>();
	const gehen = (k: ts.Node) => {
		if (ts.isCallExpression(k)) {
			const f = k.expression;
			const liest = ts.isPropertyAccessExpression(f) && ['get', 'getAll', 'has'].includes(f.name.text);
			const feld = liest ? k.arguments[0] : ts.isIdentifier(f) && f.text === 'feld' ? k.arguments[1] : undefined;
			if (feld && ts.isStringLiteral(feld)) felder.add(feld.text);
			const ziel = ts.isIdentifier(f) ? q.namen.get(f.text) : undefined;
			if (ziel && !besucht.has(ziel)) {
				besucht.add(ziel);
				gehen(ziel);
			}
		}
		ts.forEachChild(k, gehen);
	};
	gehen(wurzel);
	return [...felder].sort();
}
