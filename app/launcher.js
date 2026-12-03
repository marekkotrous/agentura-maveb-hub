// Eyes Hub – spouštěč a centrum aktualizací
// Tento soubor se při instalaci jednou zkompiluje do aplikace „Eyes Hub.app“.
// Samotnou aplikaci (hub.js) stahuje z GitHubu a sám ji aktualizuje.

ObjC.import('Foundation');
ObjC.import('AppKit');

var app = Application.currentApplication();
app.includeStandardAdditions = true;

var NAZEV = 'Eyes Hub';
var REPO = 'marekkotrous/agentura-maveb-hub';
// GitHub API vrací vždy aktuální soubory (raw.githubusercontent.com je drží až 5 minut v mezipaměti)
var API = 'https://api.github.com/repos/' + REPO + '/contents/';
var DIR = $.NSHomeDirectory().js + '/Library/Application Support/maveb Hub'; // interní složka s nastavením (název zůstává kvůli kompatibilitě)

function sh(c) { return app.doShellScript(c); }
function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function cti(p) {
	var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
	return s.isNil() ? null : s.js;
}
function json(p) { try { var t = cti(p); return t ? JSON.parse(t) : null; } catch (e) { return null; } }

function stahni(cesta, kam) {
	sh('/usr/bin/curl -fsSL --max-time 30 -H "Accept: application/vnd.github.raw" -H "Cache-Control: no-cache" -o ' + q(kam) + ' ' + q(API + cesta + '?ref=main&t=' + Date.now()));
}

function porovnej(a, b) {
	var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
	for (var i = 0; i < 3; i++) {
		if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
	}
	return 0;
}

function vzdalenyManifest() {
	try {
		stahni('manifest.json', DIR + '/manifest.novy.json');
		return json(DIR + '/manifest.novy.json');
	} catch (e) {
		return null;
	}
}

function nainstaluj(m) {
	stahni(m.soubor, DIR + '/hub.novy.js');
	var h = sh('/usr/bin/shasum -a 256 ' + q(DIR + '/hub.novy.js')).split(' ')[0];
	if (m.sha256 && h !== m.sha256) {
		throw new Error('Stažená aktualizace nesouhlasí s kontrolním součtem. Zkus to prosím znovu za pár minut.');
	}
	sh('mv -f ' + q(DIR + '/hub.novy.js') + ' ' + q(DIR + '/hub.js') +
		' && cp -f ' + q(DIR + '/manifest.novy.json') + ' ' + q(DIR + '/manifest.json'));
}

var STITKY = { pridano: 'Přidáno', upraveno: 'Upraveno', opraveno: 'Opraveno' };

function seznamZmen(m, od) {
	var t = [];
	(m.historie || []).forEach(function (v) {
		if (od && porovnej(v.verze, od) <= 0) return;
		if (t.length > 40) return;
		t.push('Verze ' + v.verze + ' (' + v.datum + ')');
		(v.zmeny || []).forEach(function (z) { t.push('  • ' + (STITKY[z[0]] || z[0]) + ': ' + z[1]); });
		t.push('');
	});
	return t.join('\n');
}

// Vrací true, když se nainstalovala nová verze.
function centrum(lokal, vzdal, jenKdyzJeNova) {
	if (!vzdal) {
		if (!jenKdyzJeNova) {
			app.displayDialog('Nepodařilo se zjistit, jestli je k dispozici nová verze. Zkontroluj připojení k internetu.\n\nNainstalovaná verze: ' + lokal.verze,
				{ withTitle: 'Centrum aktualizací', buttons: ['OK'], defaultButton: 'OK' });
		}
		return false;
	}
	if (porovnej(vzdal.verze, lokal.verze) > 0) {
		var r = app.displayDialog('Je k dispozici verze ' + vzdal.verze + ' (máš ' + lokal.verze + ').\n\nCo je nového:\n\n' + seznamZmen(vzdal, lokal.verze),
			{ withTitle: 'Centrum aktualizací', buttons: ['Později', 'Aktualizovat'], defaultButton: 'Aktualizovat' });
		if (r.buttonReturned !== 'Aktualizovat') return false;
		nainstaluj(vzdal);
		app.displayDialog('Hotovo, máš verzi ' + vzdal.verze + '.', { withTitle: 'Centrum aktualizací', buttons: ['OK'], defaultButton: 'OK', givingUpAfter: 3 });
		return true;
	}
	if (!jenKdyzJeNova) {
		app.displayDialog('Máš nejnovější verzi ' + lokal.verze + '.\n\nPoslední změny:\n\n' + seznamZmen(lokal, null).split('\n').slice(0, 25).join('\n'),
			{ withTitle: 'Centrum aktualizací', buttons: ['OK'], defaultButton: 'OK' });
	}
	return false;
}

// Spouštěč verze 2: „stále běžící“ applet. Skript jen otevře okno a skončí, aplikace pak běží jako běžná
// macOS aplikace – Ukončit z Docku, klik na ikonu i ⌘Q vyřizuje systém sám (dřív je applet držel ve frontě).
var SPOUSTEC = 2;
var HUB_ZIVY = null; // drží okno a jeho objekty naživu

function spustHub(lokal) {
	lokal = lokal || json(DIR + '/manifest.json') || { verze: '?' };
	var kod = cti(DIR + '/hub.js');
	var hub = eval('(function(){\n' + kod + '\nreturn mavebHub;\n})()');
	HUB_ZIVY = hub({
		app: app,
		verze: lokal.verze,
		dir: DIR,
		stayOpen: true,
		spoustec: SPOUSTEC,
		restart: function () { HUB_ZIVY = null; spustHub(null); },
		konec: function () { ObjC.import('AppKit'); $.NSApp.terminate(null); },
		centrum: function () {
			var v = vzdalenyManifest();
			var nova = centrum(lokal, v, false);
			if (nova) lokal = v;
			return nova;
		}
	});
}

function run() {
	try {
		sh('mkdir -p ' + q(DIR));
		// Aktualizace řeší Centrum aktualizací uvnitř aplikace; spouštěč jen poprvé stáhne aplikaci.
		var lokal = json(DIR + '/manifest.json');
		if (!lokal || !cti(DIR + '/hub.js')) {
			var vzdal = vzdalenyManifest();
			if (!vzdal) throw new Error('Nepodařilo se stáhnout aplikaci. Zkontroluj připojení k internetu a zkus to znovu.');
			nainstaluj(vzdal);
			lokal = vzdal;
		}
		spustHub(lokal);
	} catch (e) {
		if (e && e.errorNumber === -128) { ObjC.import('AppKit'); $.NSApp.terminate(null); return; }
		app.displayAlert(NAZEV, { message: String((e && e.message) || e), as: 'critical' });
		ObjC.import('AppKit'); $.NSApp.terminate(null);
	}
}

// klik na ikonu v Docku, když aplikace už běží
function reopen() {
	try { if (HUB_ZIVY && HUB_ZIVY.zobraz) HUB_ZIVY.zobraz(); } catch (e) { }
}
