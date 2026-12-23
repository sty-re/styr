/*
 * Seite um die Web-Demo der Styr-Waage. Die Waage selbst (Kern und
 * Oberfläche in C, LVGL) läuft als WebAssembly in styr-waage.js; hier
 * kommen nur Display, Drehknopf, Gewicht, Styr-Schalter, Ton und Speicher
 * dazu.
 */
(function () {
	'use strict';

	var SPEICHER = 'styr-waage-demo';
	var SPEICHER_TON = 'styr-waage-demo-ton';
	var LAST_MAX = 5500;
	var GRAD_JE_RASTE = 18;      /* 20 Rastungen je Umdrehung */
	var MEHL_G_JE_S = 150;       /* so schnell rieselt das Mehl */

	function lesen(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
	function schreiben(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ohne Speicher */ } }
	function loeschen(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ohne Speicher */ } }
	function $(id) { return document.getElementById(id); }

	var canvas = $('anzeige');
	var ctx = canvas.getContext('2d');
	var M = null;
	var bild = null;

	/* --- Ton --------------------------------------------------------- */

	var audio = null;
	var quellen = [];
	var tonAn = lesen(SPEICHER_TON) !== '0';
	$('ton').checked = tonAn;

	/* Browser erlauben Ton erst nach einer Berührung. */
	function audioStarten() {
		if (!audio) {
			var AC = window.AudioContext || window.webkitAudioContext;
			if (!AC) return;
			audio = new AC();
		}
		if (audio.state === 'suspended') audio.resume();
	}
	window.addEventListener('pointerdown', audioStarten, true);
	window.addEventListener('keydown', audioStarten, true);

	function tonStopp() {
		quellen.forEach(function (q) { try { q.stop(); } catch (e) { /* schon zu Ende */ } });
		quellen = [];
	}

	$('ton').addEventListener('change', function () {
		tonAn = this.checked;
		schreiben(SPEICHER_TON, tonAn ? '1' : '0');
		if (!tonAn) tonStopp();
	});

	/* --- Was die Waage von der Seite braucht ------------------------- */

	var bruecke = {
		zeichnen: function (x, y, b, h) {
			if (bild && b > 0 && h > 0) ctx.putImageData(bild, 0, 0, x, y, b, h);
		},
		anzeige: function (an, licht) {
			canvas.style.opacity = an ? '1' : '0';
			/* Das Licht des Panels: 10 bis 100 %. */
			canvas.style.filter = an && licht < 100 ? 'brightness(' + (0.55 + 0.45 * licht / 100).toFixed(2) + ')' : '';
		},
		ton: function (px, n, rate) {
			if (!tonAn || !audio || audio.state !== 'running' || n <= 0) return;
			var puffer = audio.createBuffer(1, n, rate);
			var d = puffer.getChannelData(0);
			var s = new Int16Array(M.HEAP16.buffer, px, n);
			for (var i = 0; i < n; i++) d[i] = s[i] / 32768;
			var q = audio.createBufferSource();
			q.buffer = puffer;
			q.connect(audio.destination);
			q.onended = function () { quellen = quellen.filter(function (x) { return x !== q; }); };
			q.start();
			quellen.push(q);
		},
		tonStopp: tonStopp,
		speichern: function (text) { schreiben(SPEICHER, text); }
	};

	/* --- Display: Größe und Berührung --------------------------------- */

	/* Ganzzahlig vergrößern, wenn das den Platz gut nutzt, sonst die
	 * ganze Breite. Ab zwei Gerätepixeln je Pixel ohne Weichzeichnen. */
	function groesse() {
		var geraet = document.querySelector('.geraet');
		var reihe = getComputedStyle(geraet).flexDirection === 'row';
		var knopfFeld = document.querySelector('.knopf-feld');
		var frei = geraet.clientWidth - (reihe ? knopfFeld.offsetWidth + parseFloat(getComputedStyle(geraet).columnGap || 0) : 0);
		var w = Math.max(160, Math.min(frei, 1200));
		var dpr = window.devicePixelRatio || 1;
		var k = Math.floor(w * dpr / 800);
		var css = w;
		var scharf = w * dpr / 800 >= 2;
		if (k >= 1 && 800 * k / dpr >= 0.8 * w) {
			css = 800 * k / dpr;
			scharf = true;
		}
		canvas.style.width = css + 'px';
		canvas.classList.toggle('scharf', scharf);
	}
	if (window.ResizeObserver) new ResizeObserver(groesse).observe(document.querySelector('.geraet'));
	window.addEventListener('resize', groesse);
	groesse();

	var finger = null;

	function punkt(e) {
		var r = canvas.getBoundingClientRect();
		return [Math.floor((e.clientX - r.left) * 800 / r.width), Math.floor((e.clientY - r.top) * 480 / r.height)];
	}

	canvas.addEventListener('pointerdown', function (e) {
		if (!M || finger !== null || e.button > 0) return;
		finger = e.pointerId;
		canvas.setPointerCapture(e.pointerId);
		var p = punkt(e);
		M._web_zeiger(p[0], p[1], 1);
		e.preventDefault();
	});
	canvas.addEventListener('pointermove', function (e) {
		if (!M || e.pointerId !== finger) return;
		var p = punkt(e);
		M._web_zeiger(p[0], p[1], 1);
	});
	function loslassen(e) {
		if (!M || e.pointerId !== finger) return;
		var p = punkt(e);
		M._web_zeiger(p[0], p[1], 0);
		finger = null;
	}
	canvas.addEventListener('pointerup', loslassen);
	canvas.addEventListener('pointercancel', loslassen);
	canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

	/* --- Drehknopf --------------------------------------------------- */

	var knopf = $('knopf');
	var kappe = $('knopf-kappe');
	var marke = $('knopf-marke');
	var winkel = 0;
	var radSumme = 0;
	var ziehen = null;           /* {id, winkel} beim Drehen am Rand */
	var druecker = null;         /* Zeiger, der die Mitte hält */
	var tasteUnten = false;

	function drehen(n) {
		if (!M || !n) return;
		M._web_drehen(n);
		winkel += n * GRAD_JE_RASTE;
		marke.style.transform = 'rotate(' + winkel + 'deg)';
	}

	/* Die Firmware entprellt 30 ms; ein kürzerer Druck (Tastatur, schneller
	 * Tipp) zählte sonst gar nicht. */
	var KNOPF_MIN_MS = 60;
	var knopfUntenSeit = 0;
	var knopfLosTimer = null;

	function knopfSetzen(unten) {
		if (!M) return;
		if (knopfLosTimer) { clearTimeout(knopfLosTimer); knopfLosTimer = null; }
		if (!unten) {
			var rest = KNOPF_MIN_MS - (performance.now() - knopfUntenSeit);
			if (rest > 0) {
				knopfLosTimer = setTimeout(function () { knopfLosTimer = null; knopfSetzen(false); }, rest);
				return;
			}
		} else {
			knopfUntenSeit = performance.now();
		}
		M._web_knopf(unten ? 1 : 0);
		knopf.classList.toggle('unten', unten);
	}

	function knopfWinkel(e) {
		var r = knopf.getBoundingClientRect();
		return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
	}

	/* Mausrad: eine Rastung je Raste des Rads, Trackpads sammeln. */
	knopf.addEventListener('wheel', function (e) {
		e.preventDefault();
		var d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
		if (Math.abs(d) >= 50) {
			radSumme = 0;
			drehen(d > 0 ? 1 : -1);
			return;
		}
		radSumme += d;
		while (radSumme >= 50) { drehen(1); radSumme -= 50; }
		while (radSumme <= -50) { drehen(-1); radSumme += 50; }
	}, { passive: false });

	knopf.addEventListener('pointerdown', function (e) {
		if (e.button > 0) return;
		e.preventDefault();
		knopf.focus({ preventScroll: true });
		knopf.setPointerCapture(e.pointerId);
		if (e.target === kappe) {
			druecker = e.pointerId;
			knopfSetzen(true);
		} else {
			ziehen = { id: e.pointerId, winkel: knopfWinkel(e), rest: 0 };
			knopf.classList.add('dreht');
		}
	});
	knopf.addEventListener('pointermove', function (e) {
		if (!ziehen || e.pointerId !== ziehen.id) return;
		var w = knopfWinkel(e);
		var d = w - ziehen.winkel;
		if (d > 180) d -= 360;
		if (d < -180) d += 360;
		ziehen.winkel = w;
		ziehen.rest += d;
		while (ziehen.rest >= GRAD_JE_RASTE) { drehen(1); ziehen.rest -= GRAD_JE_RASTE; }
		while (ziehen.rest <= -GRAD_JE_RASTE) { drehen(-1); ziehen.rest += GRAD_JE_RASTE; }
	});
	function knopfLos(e) {
		if (druecker === e.pointerId) {
			druecker = null;
			knopfSetzen(false);
		}
		if (ziehen && ziehen.id === e.pointerId) {
			ziehen = null;
			knopf.classList.remove('dreht');
		}
	}
	knopf.addEventListener('pointerup', knopfLos);
	knopf.addEventListener('pointercancel', knopfLos);
	knopf.addEventListener('contextmenu', function (e) { e.preventDefault(); });

	/* Tastatur: Pfeile drehen, Enter und Leertaste drücken, solange sie
	 * gehalten werden. Nicht, wenn ein Bedienelement der Seite den Fokus
	 * hat. */
	function tastenFrei(e) {
		var t = e.target;
		if (t === knopf || t === document.body || t === canvas) return true;
		return !(t instanceof HTMLInputElement || t instanceof HTMLButtonElement || t instanceof HTMLSelectElement ||
			t instanceof HTMLTextAreaElement);
	}
	document.addEventListener('keydown', function (e) {
		if (!tastenFrei(e) || e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { drehen(1); e.preventDefault(); }
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { drehen(-1); e.preventDefault(); }
		else if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			if (!e.repeat && !tasteUnten) { tasteUnten = true; knopfSetzen(true); }
		}
	});
	document.addEventListener('keyup', function (e) {
		if ((e.key === 'Enter' || e.key === ' ') && tasteUnten) {
			tasteUnten = false;
			knopfSetzen(false);
			e.preventDefault();
		}
	});
	window.addEventListener('blur', function () {
		if (tasteUnten) { tasteUnten = false; knopfSetzen(false); }
	});

	/* --- Gewicht ----------------------------------------------------- */

	var last = 0;
	var regler = $('last');

	function lastSetzen(g, rampeMs) {
		last = Math.max(0, Math.min(LAST_MAX, Math.round(g)));
		regler.value = String(last);
		$('last-wert').textContent = last.toLocaleString('de-DE') + ' g';
		if (M) M._web_last(last, rampeMs || 0);
	}

	regler.addEventListener('input', function () { lastSetzen(Number(regler.value), 0); });
	$('schuessel').addEventListener('click', function () { lastSetzen(last + 312, 0); });
	$('abnehmen').addEventListener('click', function () { lastSetzen(0, 0); });
	Array.prototype.forEach.call(document.querySelectorAll('[data-mehl]'), function (b) {
		b.addEventListener('click', function () {
			var g = Number(b.getAttribute('data-mehl'));
			lastSetzen(last + g, g * 1000 / MEHL_G_JE_S);
		});
	});

	/* --- Styr -------------------------------------------------------- */

	function styrSetzen() {
		if (M) M._web_styr($('erreichbar').checked ? 1 : 0, $('gekoppelt').checked ? 1 : 0);
	}
	$('erreichbar').addEventListener('change', styrSetzen);
	$('gekoppelt').addEventListener('change', styrSetzen);
	$('vorrat').addEventListener('click', function () { if (M) M._web_vorrat(); });

	/* Am Gerät gekoppelt: der Schalter folgt. */
	setInterval(function () {
		if (!M) return;
		var gekoppelt = (M._web_lage() & 1) !== 0;
		if ($('gekoppelt').checked !== gekoppelt) $('gekoppelt').checked = gekoppelt;
	}, 250);

	$('zuruecksetzen').addEventListener('click', function () {
		loeschen(SPEICHER);
		$('erreichbar').checked = true;
		$('gekoppelt').checked = true;
		lastSetzen(0, 0);
		if (!M) return;
		styrSetzen();
		M._web_zuruecksetzen();
	});

	/* --- Start ------------------------------------------------------- */

	function fehler(text) {
		var f = $('fehler');
		f.textContent = text;
		f.hidden = false;
	}

	if (typeof window.StyrWaage !== 'function') {
		fehler('Die Waage ließ sich nicht laden.');
		return;
	}
	window.StyrWaage({
		waage: bruecke,
		print: function (t) { console.log(t); },
		printErr: function (t) { console.warn(t); }
	}).then(function (m) {
		M = m;
		/* Messwerte der Oberfläche, in der Konsole: console.log(styrMessung()) */
		window.styrMessung = function () { return M.ccall('web_messung', 'string', [], []); };
		bild = new ImageData(new Uint8ClampedArray(M.HEAPU8.buffer, M._web_rgba(), 800 * 480 * 4), 800, 480);
		M.ccall('web_start', null, ['string', 'number', 'number'],
			[lesen(SPEICHER) || '', $('gekoppelt').checked ? 1 : 0, $('erreichbar').checked ? 1 : 0]);
		lastSetzen(last, 0);
	}, function () {
		fehler('Die Waage ließ sich nicht starten. Dieser Browser kann vermutlich kein WebAssembly.');
	});
})();
