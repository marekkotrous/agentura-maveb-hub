// Eyes Hub – hlavní část aplikace (stahuje ji a aktualizuje spouštěč launcher.js)
// Spouštěč zavolá mavebHub(ctx). Návratová hodnota 'restart' = po aktualizaci spustit znovu.

function mavebHub(ctx) {
	ObjC.import('Foundation');

	var app = ctx.app;
	var NAZEV = 'Eyes Hub';
	var DIR = ctx.dir;
	var SLUZBA = 'cz.maveb.hub';
	var NASTAVENI = DIR + '/nastaveni.json';
	var FREELO = 'https://api.freelo.io/v1';
	var FAKTUROID = 'https://app.fakturoid.cz/api/v3';
	var GRAPH = 'https://graph.microsoft.com/v1.0';
	var MS_SCOPE = 'offline_access Files.ReadWrite.All Sites.ReadWrite.All';
	var VYCHOZI_EXCEL = $.NSHomeDirectory().js + '/Library/CloudStorage/OneDrive-maveb.medias.r.o/Agentura maveb/Čísla projektů.xlsx';
	var VYCHOZI_SABLONA = 527290; // Grafické studio: Nový projekt
	var VYCHOZI_MAJITEL = 37848; // Vašek Blažek – kapitán týmu, projekty se zakládají na jeho tarif

	/* ── Pomocné funkce ── */

	function sh(c) { return app.doShellScript(c); }
	function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
	function cti(p) {
		var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
		return s.isNil() ? null : s.js;
	}
	function zapis(p, t) {
		$.NSString.alloc.initWithUTF8String(String(t)).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
	}
	function base64(t, urlSafe) {
		var b = $.NSString.alloc.initWithUTF8String(String(t)).dataUsingEncoding($.NSUTF8StringEncoding).base64EncodedStringWithOptions(0).js;
		return urlSafe ? b.replace(/\+/g, '-').replace(/\//g, '_') : b;
	}
	function bezDiakritiky(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
	function slug(s) { return bezDiakritiky(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
	function kc(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' Kč'; }

	function nactiNastaveni() { try { var t = cti(NASTAVENI); return t ? JSON.parse(t) : {}; } catch (e) { return {}; } }
	function ulozNastaveni() { sh('mkdir -p ' + q(DIR)); zapis(NASTAVENI, JSON.stringify(N, null, 2)); }
	var N = nactiNastaveni();

	function klicCti(ucet) {
		try { return sh('/usr/bin/security find-generic-password -s ' + q(SLUZBA) + ' -a ' + q(ucet) + ' -w'); } catch (e) { return ''; }
	}
	function klicUloz(ucet, hodnota) {
		sh('/usr/bin/security add-generic-password -U -s ' + q(SLUZBA) + ' -a ' + q(ucet) + ' -w ' + q(hodnota));
	}

	/* ── Dialogy ── */

	function popredi() { try { app.activate(); } catch (e) { } }

	function zeptej(text, vychozi, skryte, tlacitka) {
		popredi();
		var b = tlacitka || ['Zrušit', 'Pokračovat'];
		var r = app.displayDialog(text, {
			defaultAnswer: vychozi || '', hiddenAnswer: !!skryte, withTitle: NAZEV,
			buttons: b, defaultButton: b[b.length - 1], cancelButton: 'Zrušit'
		});
		return { text: String(r.textReturned).trim(), tlacitko: r.buttonReturned };
	}
	function oznam(text, tlacitka, vychozi) {
		popredi();
		var b = tlacitka || ['OK'];
		var o = { withTitle: NAZEV, buttons: b, defaultButton: vychozi || b[b.length - 1] };
		if (b.indexOf('Zrušit') >= 0) o.cancelButton = 'Zrušit';
		return app.displayDialog(text, o).buttonReturned;
	}
	function vyber(polozky, vyzva, vychozi) {
		popredi();
		var o = { withTitle: NAZEV, withPrompt: vyzva, OKButtonName: 'Vybrat', cancelButtonName: 'Zrušit' };
		if (vychozi) o.defaultItems = [vychozi];
		var r = app.chooseFromList(polozky, o);
		if (r === false) { var e = new Error('Zrušeno'); e.errorNumber = -128; throw e; }
		return r[0];
	}
	function prubeh(text) {
		// krátké nevtíravé upozornění vpravo nahoře
		try { app.displayNotification(text, { withTitle: NAZEV }); } catch (e) { }
	}

	/* ── HTTP přes curl (citlivé údaje jdou přes konfigurační soubor, ne přes příkazovou řádku) ── */

	function http(metoda, url, o) {
		o = o || {};
		var tmp = $.NSTemporaryDirectory().js + 'mvbhub-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);
		var esc = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); };
		var r = [
			'url = "' + esc(url) + '"',
			'request = "' + metoda + '"',
			'silent', 'show-error', 'globoff',
			'max-time = 90',
			'header = "Accept: application/json"',
			'header = "User-Agent: maveb Eyes Hub/' + ctx.verze + ' (' + esc(N.freeloEmail || 'info@maveb.cz') + ')"'
		];
		(o.headers || []).forEach(function (h) { r.push('header = "' + esc(h) + '"'); });
		if (o.user) r.push('user = "' + esc(o.user) + '"');
		if (o.json !== undefined) {
			zapis(tmp + '.body', JSON.stringify(o.json));
			r.push('header = "Content-Type: application/json"');
			r.push('data-binary = "@' + esc(tmp + '.body') + '"');
		} else if (o.form) {
			zapis(tmp + '.body', Object.keys(o.form).map(function (k) {
				return encodeURIComponent(k) + '=' + encodeURIComponent(o.form[k]);
			}).join('&'));
			r.push('header = "Content-Type: application/x-www-form-urlencoded"');
			r.push('data-binary = "@' + esc(tmp + '.body') + '"');
		}
		r.push('dump-header = "' + esc(tmp + '.hdr') + '"');
		r.push('output = "' + esc(tmp + '.out') + '"');
		r.push('write-out = "%{http_code}"');
		zapis(tmp + '.cfg', r.join('\n') + '\n');
		var kod;
		try {
			kod = parseInt(sh('/usr/bin/curl -K ' + q(tmp + '.cfg')), 10);
		} catch (e) {
			sh('rm -f ' + q(tmp) + '.*');
			throw new Error('Spojení se nepodařilo (' + url.split('/')[2] + '). Zkontroluj internet.');
		}
		var text = cti(tmp + '.out') || '';
		var hlavicky = cti(tmp + '.hdr') || '';
		sh('rm -f ' + q(tmp) + '.*');
		var data = null;
		try { data = text ? JSON.parse(text) : null; } catch (e) { }
		return { kod: kod, data: data, text: text, hlavicky: hlavicky };
	}

	/* ── Freelo ── */

	function freelo(metoda, cesta, telo) {
		var r = http(metoda, FREELO + cesta, { user: N.freeloEmail + ':' + klicCti('freelo'), json: telo });
		if (r.kod < 200 || r.kod >= 300) {
			var m = '';
			if (r.data) {
				m = r.data.error || (r.data.errors && r.data.errors[0] && r.data.errors[0].message) || '';
				if (typeof m !== 'string') m = JSON.stringify(m);
			}
			if (r.kod === 401) m = 'Freelo nepřijalo e-mail nebo API klíč (Nastavení → Freelo).';
			if (!m && r.text) m = r.text.slice(0, 300);
			var e = new Error('Freelo vrátilo chybu ' + r.kod + '. ' + m);
			e.kod = r.kod; e.data = r.data;
			throw e;
		}
		return r.data || {};
	}

	function freeloStrankovane(cesta, klic) {
		var vse = [];
		for (var p = 0; p < 50; p++) {
			var d = freelo('GET', cesta + (cesta.indexOf('?') < 0 ? '?' : '&') + 'p=' + p);
			var pole = (d.data && d.data[klic]) || [];
			vse = vse.concat(pole);
			if (!pole.length || !d.total || vse.length >= d.total) break;
		}
		return vse;
	}

	/* ── Fakturoid ── */

	var fakturoidToken = null;
	function fakturoidPrihlas() {
		if (!fakturoidToken) {
			var r = http('POST', FAKTUROID + '/oauth/token', {
				headers: ['Authorization: Basic ' + base64(N.fakturoid.clientId + ':' + klicCti('fakturoid'), true)],
				json: { grant_type: 'client_credentials' }
			});
			if (r.kod !== 200 || !r.data || !r.data.access_token) {
				throw new Error('Fakturoid nepřijal Client ID nebo Client Secret (Nastavení → Fakturoid). Kód ' + r.kod + '.');
			}
			fakturoidToken = r.data.access_token;
		}
		return fakturoidToken;
	}

	function fakturoid(cesta) {
		fakturoidPrihlas();
		var o = http('GET', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken] });
		if (o.kod < 200 || o.kod >= 300) throw new Error('Fakturoid vrátil chybu ' + o.kod + '.');
		return o.data;
	}

	function fakturoidPost(cesta, telo) {
		fakturoidPrihlas();
		var o = http('POST', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken], json: telo });
		if (o.kod < 200 || o.kod >= 300) {
			var m = o.data && o.data.errors ? JSON.stringify(o.data.errors) : '';
			throw new Error('Fakturoid klienta nezaložil (' + o.kod + '). ' + m);
		}
		return o.data;
	}

	function fakturoidKlienti() {
		var vse = [];
		for (var p = 1; p <= 60; p++) {
			var d = fakturoid('/accounts/' + N.fakturoid.slug + '/subjects.json?page=' + p) || [];
			vse = vse.concat(d);
			if (d.length < 40) break;
		}
		return vse.filter(function (s) { return s.type !== 'supplier'; });
	}

	/* ── Microsoft 365 (SharePoint) ── */

	var msToken = null;
	function microsoft() {
		if (msToken) return msToken;
		var tokenUrl = 'https://login.microsoftonline.com/' + N.ms.tenant + '/oauth2/v2.0';
		var rt = klicCti('microsoft');
		if (rt) {
			var r = http('POST', tokenUrl + '/token', { form: { client_id: N.ms.client, grant_type: 'refresh_token', refresh_token: rt, scope: MS_SCOPE } });
			if (r.kod === 200 && r.data && r.data.access_token) {
				if (r.data.refresh_token) klicUloz('microsoft', r.data.refresh_token);
				msToken = r.data.access_token;
				return msToken;
			}
		}
		throw new Error('Nejsi přihlášený k Microsoft 365. Přihlas se v Nastavení → Microsoft 365 a SharePoint.');
	}

	// Přihlášení k Microsoftu přímo v aplikaci (device code): začátek a dokončení
	function msZacit() {
		if (!N.ms || !N.ms.tenant || !N.ms.client) throw new Error('Nejdřív vyplň a ulož ID tenanta a ID aplikace.');
		var d = http('POST', 'https://login.microsoftonline.com/' + N.ms.tenant + '/oauth2/v2.0/devicecode', { form: { client_id: N.ms.client, scope: MS_SCOPE } });
		if (d.kod !== 200 || !d.data) throw new Error('Přihlášení nejde spustit: ' + ((d.data && d.data.error_description) || d.kod));
		app.setTheClipboardTo(d.data.user_code);
		app.openLocation(d.data.verification_uri);
		return { kod: d.data.user_code, url: d.data.verification_uri, device: d.data.device_code, interval: d.data.interval || 5 };
	}
	function msDokoncit(device) {
		var t = http('POST', 'https://login.microsoftonline.com/' + N.ms.tenant + '/oauth2/v2.0/token', {
			form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: N.ms.client, device_code: device }
		});
		if (t.kod === 200 && t.data && t.data.access_token) {
			klicUloz('microsoft', t.data.refresh_token);
			msToken = t.data.access_token;
			return { hotovo: true };
		}
		var e = t.data && t.data.error;
		if (e === 'authorization_pending' || e === 'slow_down') return { cekam: true };
		throw new Error('Přihlášení se nepovedlo: ' + ((t.data && t.data.error_description) || t.kod));
	}

	function graph(metoda, cesta, telo) {
		return http(metoda, cesta.indexOf('http') === 0 ? cesta : GRAPH + cesta, {
			headers: ['Authorization: Bearer ' + microsoft()], json: telo
		});
	}

	// Najde složku na SharePointu podle odkazu (sdílený odkaz i adresa z prohlížeče).
	function najdiSlozku(url) {
		var s = graph('GET', '/shares/u!' + base64(url, true).replace(/=+$/, '') + '/driveItem');
		if (s.kod === 200 && s.data && s.data.id) {
			return { driveId: s.data.parentReference.driveId, id: s.data.id, nazev: s.data.name, webUrl: s.data.webUrl };
		}
		var m = String(url).match(/^https:\/\/([^\/]+)(\/[^?#]*)(\?[^#]*)?/);
		if (!m) throw new Error('Tohle nevypadá jako odkaz na SharePoint: ' + url);
		var host = m[1];
		var cesta = decodeURIComponent(m[2]);
		var idParam = (m[3] || '').match(/[?&]id=([^&]+)/);
		if (idParam) cesta = decodeURIComponent(idParam[1].replace(/\+/g, ' '));
		var web = cesta.match(/^\/(sites|teams)\/[^\/]+/);
		var site = graph('GET', '/sites/' + host + ':' + (web ? web[0] : '/'));
		if (site.kod !== 200) throw new Error('SharePoint web pro odkaz nejde najít (' + site.kod + ').');
		var drives = graph('GET', '/sites/' + site.data.id + '/drives');
		var nalez = null;
		((drives.data && drives.data.value) || []).forEach(function (d) {
			var dp = decodeURIComponent(String(d.webUrl).replace(/^https:\/\/[^\/]+/, ''));
			if ((cesta === dp || cesta.indexOf(dp + '/') === 0) && (!nalez || dp.length > nalez.dp.length)) nalez = { d: d, dp: dp };
		});
		if (!nalez) throw new Error('V odkazu nejde najít knihovnu dokumentů: ' + url);
		var zbytek = cesta.substr(nalez.dp.length).replace(/^\/+|\/+$/g, '');
		var it = graph('GET', '/drives/' + nalez.d.id + (zbytek ? '/root:/' + zbytek.split('/').map(encodeURIComponent).join('/') : '/root'));
		if (it.kod !== 200) throw new Error('Složka z odkazu nejde najít (' + it.kod + '): ' + url);
		return { driveId: nalez.d.id, id: it.data.id, nazev: it.data.name, webUrl: it.data.webUrl };
	}

	/* Struktura SharePointu maveb:
	   web Agentura maveb → knihovna A-F / G-L / M-R / S-Z → ivar-cs → podklady-maveb → 2026 → 0264-26-IVAR-CS-nazev */

	var SKUPINY = [['A-F', 'ABCDEF'], ['G-L', 'GHIJKL'], ['M-R', 'MNOPQR'], ['S-Z', 'STUVWXYZ']];

	function skupina(klient) {
		var p = bezDiakritiky(klient).trim().charAt(0).toUpperCase();
		for (var i = 0; i < SKUPINY.length; i++) if (SKUPINY[i][1].indexOf(p) >= 0) return SKUPINY[i][0];
		return 'A-F'; // čísla a ostatní znaky
	}

	function najdiWeb(url) {
		var m = String(url).match(/^https:\/\/([^\/]+)(\/(?:sites|teams)\/[^\/?#]+)?/);
		if (!m) throw new Error('Tohle nevypadá jako odkaz na SharePoint: ' + url);
		var site = graph('GET', '/sites/' + m[1] + ':' + (m[2] ? decodeURIComponent(m[2]) : '/'));
		if (site.kod !== 200) throw new Error('SharePoint web pro odkaz nejde najít (' + site.kod + ').');
		var drives = graph('GET', '/sites/' + site.data.id + '/drives?$select=id,name');
		var knihovny = {};
		((drives.data && drives.data.value) || []).forEach(function (d) { knihovny[d.name] = d.id; });
		SKUPINY.forEach(function (s) {
			if (!knihovny[s[0]]) throw new Error('Na webu „' + site.data.displayName + '“ chybí knihovna dokumentů ' + s[0] + '.');
		});
		return { id: site.data.id, nazev: site.data.displayName, knihovny: knihovny };
	}

	function polozka(driveId, rodic, nazev) {
		var r = graph('GET', '/drives/' + driveId + '/' + (rodic ? 'items/' + rodic + ':/' : 'root:/') + encodeURIComponent(nazev));
		if (r.kod === 200) return r.data;
		if (r.kod === 404) return null;
		throw new Error('SharePoint vrátil chybu ' + r.kod + ' u složky „' + nazev + '“.');
	}

	function zajistiSlozku(driveId, rodic, nazev) {
		var it = polozka(driveId, rodic, nazev);
		if (it) return it;
		var r = graph('POST', '/drives/' + driveId + '/' + (rodic ? 'items/' + rodic : 'root') + '/children', {
			name: nazev, folder: {}, '@microsoft.graph.conflictBehavior': 'fail'
		});
		if (r.kod !== 201 && r.kod !== 200) throw new Error('Složku „' + nazev + '“ se nepodařilo založit (' + r.kod + ').');
		return r.data;
	}

	function slozkyKnihovny(driveId) {
		var vse = [];
		var url = '/drives/' + driveId + '/root/children?$select=id,name,folder&$top=999';
		while (url) {
			var r = graph('GET', url);
			if (r.kod !== 200) break;
			vse = vse.concat((r.data.value || []).filter(function (x) { return x.folder; }));
			url = r.data['@odata.nextLink'] || null;
		}
		return vse;
	}

	// Bez dialogů: zjistí, jestli má klient složku. Vrací { nalezeno, nazev, navrh, knihovna, slozky }.
	function infoSlozkyKlienta(kratky) {
		if (!N.sp.web) { N.sp.web = najdiWeb(N.sp.webUrl); ulozNastaveni(); }
		var knihovna = skupina(kratky);
		var driveId = N.sp.web.knihovny[knihovna];
		var navrh = slug(kratky).toLowerCase();
		var it = polozka(driveId, null, navrh);
		if (it) return { nalezeno: true, nazev: it.name, knihovna: knihovna };
		var vse = slozkyKnihovny(driveId);
		var shoda = vse.filter(function (x) { return slug(x.name).toLowerCase() === navrh; })[0];
		if (shoda) return { nalezeno: true, nazev: shoda.name, knihovna: knihovna };
		return {
			nalezeno: false, navrh: navrh, knihovna: knihovna,
			slozky: vse.map(function (x) { return x.name; }).sort(function (a, b) { return a.localeCompare(b, 'cs'); })
		};
	}

	// volba = { nazev: 'ivar-cs', nova: false }
	function slozkaKlienta(driveId, volba) {
		var it = polozka(driveId, null, volba.nazev);
		if (it) return it;
		if (!volba.nova) throw new Error('Složka klienta „' + volba.nazev + '“ na SharePointu není.');
		if (N.sp.klientVzorUrl) {
			if (!N.sp.klientVzor) { N.sp.klientVzor = najdiSlozku(N.sp.klientVzorUrl); ulozNastaveni(); }
			var root = graph('GET', '/drives/' + driveId + '/root');
			return kopiruj(N.sp.klientVzor, driveId, root.data.id, volba.nazev);
		}
		return zajistiSlozku(driveId, null, volba.nazev);
	}

	// Zkopíruje složku (i s obsahem) pod nový název a počká, než SharePoint kopírování dokončí.
	function kopiruj(zdroj, driveId, rodic, nazev) {
		var r = graph('POST', '/drives/' + zdroj.driveId + '/items/' + zdroj.id + '/copy', {
			parentReference: { driveId: driveId, id: rodic }, name: nazev
		});
		if (r.kod === 409) throw new Error('Složka „' + nazev + '“ už na SharePointu existuje.');
		if (r.kod !== 202) throw new Error('Kopírování složky se nepovedlo (' + r.kod + '). ' + ((r.data && r.data.error && r.data.error.message) || ''));
		var mon = (r.hlavicky.match(/^location:\s*(\S+)/im) || [])[1];
		var konec = Date.now() + 120000;
		while (mon && Date.now() < konec) {
			var st = (http('GET', mon).data || {}).status;
			if (st === 'completed') break;
			if (st === 'failed') throw new Error('Kopírování složky na SharePointu selhalo.');
			delay(2);
		}
		var it = polozka(driveId, rodic, nazev);
		if (!it) throw new Error('Složka „' + nazev + '“ se kopíruje, ale zatím ji nejde najít. Zkontroluj ji na SharePointu za chvíli.');
		return it;
	}

	function zalozSlozkuProjektu(nazev, kratky, rok, volba) {
		if (!N.sp.web) { N.sp.web = najdiWeb(N.sp.webUrl); ulozNastaveni(); }
		var driveId = N.sp.web.knihovny[skupina(kratky)];
		var k = slozkaKlienta(driveId, volba);
		var podklady = zajistiSlozku(driveId, k.id, 'podklady-maveb');
		var roku = zajistiSlozku(driveId, podklady.id, rok);
		if (polozka(driveId, roku.id, nazev)) throw new Error('Složka „' + nazev + '“ už na SharePointu existuje.');
		var projekt = zajistiSlozku(driveId, roku.id, nazev);
		podslozky().forEach(function (p) { zajistiSlozku(driveId, projekt.id, p); });
		return projekt.webUrl;
	}

	function podslozky() {
		return (N.sp.podslozky || 'Náhledy, Výstup').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
	}

	/* ── Excel (přes aplikaci Microsoft Excel, aby zůstalo formátování) ── */

	function asText(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

	function applescript(zdroj) {
		var chyba = Ref();
		var v = $.NSAppleScript.alloc.initWithSource(zdroj).executeAndReturnError(chyba);
		if (v.isNil()) {
			var d = ObjC.deepUnwrap(chyba[0]) || {};
			var cislo = d.NSAppleScriptErrorNumber;
			if (cislo === -1743) throw new Error('macOS nepovolil ovládání Excelu. Povol ho v Nastavení systému → Soukromí a zabezpečení → Automatizace → Eyes Hub → Microsoft Excel.');
			throw new Error('Excel: ' + (d.NSAppleScriptErrorMessage || 'neznámá chyba') + (cislo ? ' (' + cislo + ')' : ''));
		}
		var t = v.stringValue;
		return t.isNil() ? '' : t.js;
	}

	function excel(telo) {
		return applescript([
			'on txt(x)',
			'	if x is missing value then return ""',
			'	try',
			'		return x as text',
			'	on error',
			'		return ""',
			'	end try',
			'end txt',
			'set vysledek to ""',
			'set f to POSIX file ' + asText(N.excel) + ' as alias',
			'tell application "Microsoft Excel"',
			'	set pocet to count of workbooks',
			'	open f',
			'	set wb to active workbook',
			'	set otevrel to ((count of workbooks) > pocet)',
			telo,
			'	if otevrel then close wb saving no',
			'end tell',
			'return vysledek'
		].join('\n'));
	}

	var US = String.fromCharCode(31), RS = String.fromCharCode(30), GS = String.fromCharCode(29);

	// Vrací { '2026': { r0, c0, radky: [[...], ...] }, ... }
	function excelCti(listy) {
		var t = excel([
			'	repeat with sn in {' + listy.map(asText).join(', ') + '}',
			'		set sn to sn as text',
			'		if exists worksheet sn of wb then',
			'			set ws to worksheet sn of wb',
			'			set ur to used range of ws',
			'			set v to value of ur',
			'			set vysledek to vysledek & sn & (character id 31) & (first row index of ur) & (character id 31) & (first column index of ur) & (character id 30)',
			'			repeat with radek in v',
			'				set t to ""',
			'				repeat with bunka in radek',
			'					set t to t & my txt(contents of bunka) & (character id 31)',
			'				end repeat',
			'				set vysledek to vysledek & t & (character id 30)',
			'			end repeat',
			'			set vysledek to vysledek & (character id 29)',
			'		end if',
			'	end repeat'
		].join('\n'));
		var out = {};
		t.split(GS).forEach(function (blok) {
			if (!blok) return;
			var radky = blok.split(RS);
			var meta = radky.shift().split(US);
			out[meta[0]] = {
				r0: parseInt(meta[1], 10), c0: parseInt(meta[2], 10),
				radky: radky.filter(function (r) { return r !== ''; }).map(function (r) { return r.split(US).slice(0, -1); })
			};
		});
		return out;
	}

	// Čtení xlsx přímo ze souboru (unzip + XML), bez otevírání Excelu. Stejný výstup jako excelCti.
	function xmlText(s) {
		return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
			.replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
			.replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
			.replace(/&amp;/g, '&');
	}
	function atributy(tag) {
		var a = {}, re = /([\w:]+)="([^"]*)"/g, m;
		while ((m = re.exec(tag))) a[m[1]] = xmlText(m[2]);
		return a;
	}
	function unzipCti(cesta) {
		try { return sh('/usr/bin/unzip -p ' + q(N.excel) + ' ' + q(cesta)); } catch (e) { return ''; }
	}
	function xlsxCti(listy) {
		var wb = unzipCti('xl/workbook.xml');
		if (!wb) throw new Error('Tabulku nejde přečíst: ' + N.excel);
		var rels = {};
		(unzipCti('xl/_rels/workbook.xml.rels').match(/<Relationship\b[^>]*>/g) || []).forEach(function (t) {
			var a = atributy(t); rels[a.Id] = a.Target;
		});
		var sdilene = [];
		var ss = unzipCti('xl/sharedStrings.xml');
		(ss.match(/<si>[\s\S]*?<\/si>/g) || []).forEach(function (si) {
			var t = '';
			(si.match(/<t\b[^>]*>[\s\S]*?<\/t>|<t\b[^>]*\/>/g) || []).forEach(function (x) {
				t += xmlText(x.replace(/^<t\b[^>]*>|<\/t>$|^<t\b[^>]*\/>$/g, ''));
			});
			sdilene.push(t);
		});
		var out = {};
		(wb.match(/<sheet\b[^>]*>/g) || []).forEach(function (t) {
			var a = atributy(t);
			if (listy.indexOf(a.name) < 0) return;
			var cil = rels[a['r:id']] || '';
			cil = cil.replace(/^\//, '');
			if (cil.indexOf('xl/') !== 0) cil = 'xl/' + cil;
			var xml = unzipCti(cil);
			var mrizka = [], maxSl = 0;
			var re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, m;
			while ((m = re.exec(xml))) {
				var ca = atributy(m[1]);
				var ref = (ca.r || '').match(/^([A-Z]+)(\d+)$/);
				if (!ref) continue;
				var sl = 0;
				for (var i = 0; i < ref[1].length; i++) sl = sl * 26 + (ref[1].charCodeAt(i) - 64);
				var rd = parseInt(ref[2], 10);
				var obsah = m[2] || '', hodnota = '';
				var v = obsah.match(/<v>([\s\S]*?)<\/v>/);
				if (ca.t === 's' && v) hodnota = sdilene[parseInt(v[1], 10)] || '';
				else if (ca.t === 'inlineStr') hodnota = xmlText((obsah.match(/<t\b[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
				else if (v) hodnota = xmlText(v[1]);
				(mrizka[rd - 1] = mrizka[rd - 1] || [])[sl - 1] = hodnota;
				if (sl > maxSl) maxSl = sl;
			}
			var radky = [];
			for (var r = 0; r < mrizka.length; r++) {
				var radek = [];
				for (var c = 0; c < Math.max(maxSl, 3); c++) radek.push((mrizka[r] && mrizka[r][c]) || '');
				radky.push(radek);
			}
			out[a.name] = { r0: 1, c0: 1, radky: radky };
		});
		return out;
	}

	function sloupce(list) {
		// najde sloupce podle hlavičky; výchozí A = název, B = číslo, C = klient
		var s = { nazev: 0, cislo: 1, klient: 2 };
		var h = (list && list.radky[0]) || [];
		h.forEach(function (bunka, i) {
			var b = bezDiakritiky(bunka).toLowerCase();
			if (b.indexOf('nazev') >= 0) s.nazev = i;
			else if (b.indexOf('cislo') >= 0) s.cislo = i;
			else if (b.indexOf('klient') >= 0) s.klient = i;
		});
		return s;
	}

	function pismeno(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

	function dalsiCislo(list, rok2) {
		var max = 0, posledni = 0;
		if (list) {
			var s = sloupce(list);
			list.radky.forEach(function (r, i) {
				var m = String(r[s.cislo] || '').match(/^(\d+)-(\d{2})$/);
				if (m && m[2] === rok2) max = Math.max(max, parseInt(m[1], 10));
				if (r.some(function (b) { return String(b).trim() !== ''; })) posledni = i;
			});
		}
		return { cislo: ('000' + (max + 1)).slice(-4) + '-' + rok2, radek: list ? list.r0 + posledni + 1 : 2 };
	}

	function excelZapis(rok, radek, nazev, cislo, klient) {
		var aktualni = excelCti([rok])[rok];
		var s = sloupce(aktualni);
		var c0 = aktualni ? aktualni.c0 : 1;
		var bunka = function (i) { return asText(pismeno(c0 + i) + radek); };
		excel([
			'	if not (exists worksheet ' + asText(rok) + ' of wb) then',
			'		try',
			'			set ws to make new worksheet at beginning of wb',
			'		on error',
			'			set ws to make new worksheet at end of wb',
			'		end try',
			'		set name of ws to ' + asText(rok),
			'		set value of range "A1" of ws to "Název zakázky"',
			'		set value of range "B1" of ws to "Číslo zakázky"',
			'		set value of range "C1" of ws to "Klient"',
			'	end if',
			'	set ws to worksheet ' + asText(rok) + ' of wb',
			'	set number format of range ' + bunka(s.cislo) + ' of ws to "@"',
			'	set value of range ' + bunka(s.nazev) + ' of ws to ' + asText(nazev),
			'	set value of range ' + bunka(s.cislo) + ' of ws to ' + asText(cislo),
			'	set value of range ' + bunka(s.klient) + ' of ws to ' + asText(klient),
			'	save wb'
		].join('\n'));
	}

	/* ── Nastavení ── */

	function nastavFreelo() {
		var e = zeptej('Freelo – e-mail, kterým se přihlašuješ:', N.freeloEmail || '');
		var k = zeptej('Freelo – API klíč.\n\nNajdeš ho ve Freelu v Nastavení profilu → API. Uloží se do Klíčenky.', '', true);
		N.freeloEmail = e.text;
		if (k.text) klicUloz('freelo', k.text);
		ulozNastaveni();
		var ja = freelo('GET', '/users/me');
		oznam('Freelo je připojené' + (ja && ja.user && ja.user.fullname ? ' (' + ja.user.fullname + ')' : '') + '.');
	}

	function nastavSablonu() {
		var sablony = freelo('GET', '/template-projects');
		var pole = Array.isArray(sablony) ? sablony : ((sablony.data && (sablony.data.projects || sablony.data)) || sablony.projects || []);
		if (!pole.length) { N.freeloSablona = VYCHOZI_SABLONA; ulozNastaveni(); return; }
		var jmena = pole.map(function (p) { return p.name + '  ·  #' + p.id; });
		var vychozi = jmena.filter(function (j) { return j.indexOf('#' + (N.freeloSablona || VYCHOZI_SABLONA)) >= 0; })[0];
		var v = vyber(jmena, 'Ze které šablony ve Freelu zakládat nové projekty?', vychozi);
		N.freeloSablona = parseInt(v.split('#').pop(), 10);
		ulozNastaveni();
	}

	function nastavFakturoid() {
		N.fakturoid = N.fakturoid || {};
		var id = zeptej('Fakturoid – Client ID.\n\nVe Fakturoidu: Nastavení → Uživatelský účet → API v3 → vytvořit přístup (Client Credentials).', N.fakturoid.clientId || '');
		var sec = zeptej('Fakturoid – Client Secret. Uloží se do Klíčenky.', '', true);
		N.fakturoid.clientId = id.text;
		if (sec.text) klicUloz('fakturoid', sec.text);
		fakturoidToken = null;
		var u = http('POST', FAKTUROID + '/oauth/token', {
			headers: ['Authorization: Basic ' + base64(N.fakturoid.clientId + ':' + klicCti('fakturoid'), true)],
			json: { grant_type: 'client_credentials' }
		});
		if (u.kod !== 200) throw new Error('Fakturoid nepřijal Client ID nebo Secret (kód ' + u.kod + ').');
		fakturoidToken = u.data.access_token;
		var ja = http('GET', FAKTUROID + '/user.json', { headers: ['Authorization: Bearer ' + fakturoidToken] });
		var ucty = (ja.data && ja.data.accounts) || [];
		if (ucty.length === 1) N.fakturoid.slug = ucty[0].slug;
		else if (ucty.length > 1) {
			var v = vyber(ucty.map(function (a) { return a.name + '  ·  ' + a.slug; }), 'Který účet ve Fakturoidu?');
			N.fakturoid.slug = v.split('  ·  ').pop();
		} else {
			N.fakturoid.slug = zeptej('Název účtu ve Fakturoidu (je v adrese: app.fakturoid.cz/NAZEV/…):', N.fakturoid.slug || '').text;
		}
		ulozNastaveni();
		oznam('Fakturoid je připojený (účet ' + N.fakturoid.slug + ').');
	}

	function nastavMicrosoft() {
		N.ms = N.ms || {};
		N.sp = N.sp || {};
		N.ms.tenant = zeptej('Microsoft 365 – ID adresáře (tenanta).\n\nNajdeš ho v Entra → Registrace aplikací → maveb aplikace → Přehled.', N.ms.tenant || '').text;
		N.ms.client = zeptej('Microsoft 365 – ID aplikace (klienta):', N.ms.client || '').text;
		var web = zeptej('SharePoint – odkaz na web „Agentura maveb“ (ten s knihovnami A-F, G-L, M-R, S-Z).\n\nStačí zkopírovat adresu z prohlížeče, třeba https://maveb.sharepoint.com/sites/…', N.sp.webUrl || '').text;
		var vzor = zeptej('SharePoint – vzorová složka KLIENTA (nepovinné).\n\nZkopíruje se jen tehdy, když klient na SharePointu ještě nemá svou složku (třeba 00-klient-vzorova-slozka). Nech prázdné, pokud se má založit prázdná složka.', N.sp.klientVzorUrl || '').text;
		var pod = zeptej('Podsložky, které se založí v každém novém projektu (oddělené čárkou):', N.sp.podslozky || 'Náhledy, Výstup').text;
		if (web !== N.sp.webUrl) { N.sp.webUrl = web; delete N.sp.web; }
		if (vzor !== (N.sp.klientVzorUrl || '')) { N.sp.klientVzorUrl = vzor; delete N.sp.klientVzor; }
		N.sp.podslozky = pod;
		delete N.sp.sablonaUrl; delete N.sp.sablona; delete N.sp.cil; delete N.sp.cilUrl;
		ulozNastaveni();
		msToken = null;
		N.sp.web = najdiWeb(N.sp.webUrl);
		if (N.sp.klientVzorUrl) N.sp.klientVzor = najdiSlozku(N.sp.klientVzorUrl);
		ulozNastaveni();
		oznam('SharePoint je připojený.\n\nWeb: ' + N.sp.web.nazev + ' (knihovny A-F, G-L, M-R, S-Z)\n' +
			'Vzor složky klienta: ' + (N.sp.klientVzor ? N.sp.klientVzor.nazev : 'prázdná složka') + '\n' +
			'Podsložky projektu: ' + podslozky().join(', '));
	}

	function nastavExcel() {
		var t = zeptej('Cesta k tabulce s čísly projektů:', N.excel || VYCHOZI_EXCEL).text;
		N.excel = t;
		ulozNastaveni();
	}

	function chybi() {
		var c = [];
		if (!N.freeloEmail || !klicCti('freelo')) c.push('freelo');
		if (!N.freeloSablona) c.push('sablona');
		if (!N.fakturoid || !N.fakturoid.slug || !klicCti('fakturoid')) c.push('fakturoid');
		if (!N.ms || !N.ms.client || !N.sp || !N.sp.webUrl) c.push('microsoft');
		if (!N.excel) c.push('excel');
		return c;
	}

	function pruvodce() {
		var JMENA = { excel: 'Tabulka s čísly projektů', freelo: 'Freelo', sablona: 'Šablona projektu ve Freelu', fakturoid: 'Fakturoid', microsoft: 'Microsoft 365 a SharePoint' };
		var zbyva = chybi();
		if (zbyva.length >= 4) {
			oznam('Vítej v Eyes Hubu – aplikaci agentury maveb pro projekty a přehled.\n\nNejdřív jednou propojíme Freelo, Fakturoid, Microsoft 365 a tabulku s čísly projektů. Hesla a klíče se uloží do Klíčenky na tomhle Macu.', ['Zrušit', 'Začít']);
		} else {
			oznam('Nastavení ještě není dokončené. Zbývá:\n\n• ' + zbyva.map(function (k) { return JMENA[k]; }).join('\n• ') +
				'\n\nCo už máš vyplněné, zůstává uložené.', ['Zrušit', 'Pokračovat']);
		}
		var kroky = { excel: nastavExcel, freelo: nastavFreelo, sablona: nastavSablonu, fakturoid: nastavFakturoid, microsoft: nastavMicrosoft };
		['excel', 'freelo', 'sablona', 'fakturoid', 'microsoft'].forEach(function (k) {
			if (chybi().indexOf(k) < 0) return;
			for (var pokus = 0; pokus < 3; pokus++) {
				try { kroky[k](); break; } catch (e) {
					if (e.errorNumber === -128) throw e;
					oznam(String(e.message), ['Zrušit', 'Zkusit znovu']);
				}
			}
		});
	}

	function kratkeNazvy() {
		var m = N.kratkeNazvy || {};
		var klice = Object.keys(m);
		if (!klice.length) { oznam('Zatím nemáš uložené žádné krátké názvy. Aplikace se na ně zeptá při zakládání projektu.'); return; }
		var pol = klice.map(function (k) { return m[k] + '  ·  ' + (/^\d+$/.test(k) ? 'IČO ' + k : k); });
		var v = vyber(pol, 'Který krátký název chceš upravit?');
		var k = klice[pol.indexOf(v)];
		var t = zeptej('Krátký název (v tabulce, ve Freelu a na SharePointu). Prázdné = zeptat se znovu při dalším projektu.', m[k]).text;
		if (t) m[k] = t; else delete m[k];
		N.kratkeNazvy = m;
		ulozNastaveni();
	}

	function nastaveni() {
		var moznosti = [
			'Freelo (e-mail a API klíč)',
			'Šablona projektu ve Freelu',
			'Fakturoid',
			'Microsoft 365 a SharePoint',
			'Tabulka s čísly projektů',
			'Krátké názvy klientů',
			'Odhlásit Microsoft 365 (přihlásit znovu)'
		];
		var v = vyber(moznosti, 'Co chceš nastavit?');
		try {
			if (v === moznosti[0]) nastavFreelo();
			else if (v === moznosti[1]) nastavSablonu();
			else if (v === moznosti[2]) nastavFakturoid();
			else if (v === moznosti[3]) nastavMicrosoft();
			else if (v === moznosti[4]) nastavExcel();
			else if (v === moznosti[5]) kratkeNazvy();
			else if (v === moznosti[6]) { try { sh('/usr/bin/security delete-generic-password -s ' + q(SLUZBA) + ' -a microsoft'); } catch (e) { } msToken = null; oznam('Při příštím zakládání projektu se znovu přihlásíš.'); }
		} catch (e) {
			if (e.errorNumber === -128) return;
			oznam(String(e.message));
		}
	}

	/* ── Nový projekt ── */

	// Krátký název klienta pro tabulku, název projektu ve Freelu a SharePoint (IVAR CS spol. s r.o. → IVAR CS).
	var PRAVNI_FORMA = /[,\s]+(spol\.?\s*s\s*r\.?\s*o\.?|s\.?\s*r\.?\s*o\.?|a\.\s*s\.?|as|k\.\s*s\.?|v\.\s*o\.\s*s\.?|z\.\s*s\.?|z\.\s*ú\.?|o\.\s*p\.\s*s\.?|s\.\s*p\.?|se|gmbh|ltd\.?|inc\.?|llc)\s*$/i;
	function bezPravniFormy(n) {
		var t = String(n).trim();
		for (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();
		return t.replace(/[,\s]+$/, '') || String(n).trim();
	}

	function freeloKlient(k) {
		var vsichni = freeloStrankovane('/clients', 'clients');
		var ico = String(k.registration_no || '').replace(/\s/g, '');
		var nalez = vsichni.filter(function (c) {
			return ico ? String(c.company_id || '').replace(/\s/g, '') === ico : false;
		})[0] || vsichni.filter(function (c) {
			return String(c.company || c.name || '').trim().toLowerCase() === String(k.name).trim().toLowerCase();
		})[0];
		if (nalez) return nalez.id;
		var telo = {
			company: k.name,
			company_id: ico || null,
			company_tax_id: k.vat_no || null,
			street: k.street || null,
			town: k.city || null,
			zip: k.zip || null,
			email: k.email || null
		};
		try {
			var r = freelo('POST', '/clients', telo);
			return r.id || (r.client && r.client.id) || (r.data && r.data.id);
		} catch (e) {
			if (e.kod === 409 && e.data && e.data.existing_client_id) return e.data.existing_client_id;
			throw e;
		}
	}

	/* ── Klienti z Fakturoidu (mezipaměť, aby byl našeptávač okamžitý) ── */

	function zkratKlienta(k) {
		return {
			id: k.id, name: k.name, ico: k.registration_no || '', dic: k.vat_no || '',
			street: k.street || '', city: k.city || '', zip: k.zip || '', email: k.email || '', type: k.type || 'customer'
		};
	}

	function klientiZFakturoidu() {
		var cesta = DIR + '/klienti.json';
		var cache = null;
		try { cache = JSON.parse(cti(cesta) || 'null'); } catch (e) { }
		var ted = new Date().toISOString();
		var mapa = {};
		if (cache && cache.klienti && cache.sync) {
			cache.klienti.forEach(function (k) { mapa[k.id] = k; });
			for (var p = 1; p <= 20; p++) {
				var d = fakturoid('/accounts/' + N.fakturoid.slug + '/subjects.json?updated_since=' + encodeURIComponent(cache.sync) + '&page=' + p) || [];
				d.forEach(function (k) { mapa[k.id] = zkratKlienta(k); });
				if (d.length < 40) break;
			}
		} else {
			fakturoidKlienti().forEach(function (k) { mapa[k.id] = zkratKlienta(k); });
		}
		var klienti = Object.keys(mapa).map(function (i) { return mapa[i]; }).filter(function (k) { return k.type !== 'supplier'; });
		zapis(cesta, JSON.stringify({ sync: ted, klienti: klienti }));
		return klienti;
	}

	function aresKlient(ico) {
		ico = ('0000000' + String(ico).replace(/\s/g, '')).slice(-8);
		var a = http('GET', 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/' + ico);
		if (a.kod === 404) throw new Error('IČO ' + ico + ' v registru ARES není. Zkontroluj ho, nebo vyplň údaje ručně.');
		if (a.kod !== 200 || !a.data) throw new Error('ARES teď neodpovídá (' + a.kod + '). Vyplň údaje ručně.');
		var s = a.data.sidlo || {};
		var cislo = [s.cisloDomovni, s.cisloOrientacni].filter(Boolean).join('/');
		return {
			ico: ico, name: a.data.obchodniJmeno || '', dic: a.data.dic || '',
			street: ((s.nazevUlice || s.nazevCastiObce || s.nazevObce || '') + ' ' + cislo).trim(),
			city: s.nazevObce || '', zip: s.psc ? String(s.psc) : ''
		};
	}

	/* ── Okno aplikace (WebKit) ── */

	function hlavniMenu() {
		var hlavni = $.NSMenu.alloc.init;
		var aplikace = $.NSMenuItem.alloc.init;
		hlavni.addItem(aplikace);
		var am = $.NSMenu.alloc.init;
		am.addItemWithTitleActionKeyEquivalent('Ukončit ' + NAZEV, 'performClose:', 'q');
		aplikace.submenu = am;
		var upravy = $.NSMenuItem.alloc.init;
		hlavni.addItem(upravy);
		var um = $.NSMenu.alloc.initWithTitle('Úpravy');
		[['Zpět', 'undo:', 'z'], ['Vyjmout', 'cut:', 'x'], ['Kopírovat', 'copy:', 'c'], ['Vložit', 'paste:', 'v'], ['Vybrat vše', 'selectAll:', 'a']]
			.forEach(function (i) { um.addItemWithTitleActionKeyEquivalent(i[0], i[1], i[2]); });
		upravy.submenu = um;
		$.NSApp.mainMenu = hlavni;
	}

	// Otevře okno s HTML a čeká, dokud se nezavře. obsluha(akce, data, stav) vyřizuje zprávy ze stránky.
	function log(t) {
		try { sh('/bin/echo ' + q(new Date().toISOString() + '  ' + t) + ' >> ' + q(DIR + '/log.txt')); } catch (e) { }
	}

	// Otevře okno s HTML a čeká, dokud se nezavře.
	// Stránka posílá zprávy přes window.webkit.messageHandlers.hub, odpověď jde zpět přes evaluateJavaScript
	// (completion handler musí být skutečná JS funkce – null/nil shodí aplikaci).
	function okno(html, titulek, sirka, vyska, obsluha) {
		ObjC.import('Cocoa');
		ObjC.import('WebKit');
		var stav = { win: null, web: null, html: html, zavreno: false };
		var trida = 'EyesHubMost' + Date.now() + Math.floor(Math.random() * 1000);
		var hotovo = function (vysledek, chyba) { };

		ObjC.registerSubclass({
			name: trida,
			superclass: 'NSObject',
			protocols: ['WKScriptMessageHandler', 'NSWindowDelegate'],
			methods: {
				'userContentController:didReceiveScriptMessage:': {
					types: ['void', ['id', 'id']],
					implementation: function (ucc, zprava) {
						var z = null, odpoved;
						try {
							z = JSON.parse(ObjC.unwrap(zprava.body));
							log('akce ' + z.akce);
							odpoved = { id: z.id, ok: true, data: obsluha(z.akce, z.data || {}, stav) };
						} catch (e) {
							log('chyba ' + (z && z.akce) + ': ' + ((e && e.message) || e));
							odpoved = { id: z && z.id, ok: false, chyba: String((e && e.message) || e) };
						}
						if (stav.zavreno) return;
						$.NSApp.activateIgnoringOtherApps(true);
						stav.win.makeKeyAndOrderFront(null);
						try {
							stav.web.evaluateJavaScriptCompletionHandler('window.__odpoved(' + JSON.stringify(odpoved === undefined ? null : odpoved) + ');1', hotovo);
						} catch (e) { log('odpověď selhala: ' + e); }
					}
				},
				'handleQuit:withReply:': {
					types: ['void', ['id', 'id']],
					implementation: function () {
						log('ukončení z Docku / ⌘Q');
						stav.zavreno = true;
						$.NSApp.stopModal;
						try { stav.win.orderOut(null); } catch (e) { }
					}
				},
				'windowWillEnterFullScreen:': {
					types: ['void', ['id']],
					implementation: function () { try { stav.win.toolbar = $(); } catch (e) { log('fs toolbar: ' + e); } }
				},
				'windowDidExitFullScreen:': {
					types: ['void', ['id']],
					implementation: function () { pridejListu(); }
				},
				'windowWillClose:': {
					types: ['void', ['id']],
					implementation: function () { stav.zavreno = true; $.NSApp.stopModal; }
				}
			}
		});
		var most = $[trida].alloc.init;
		stav.most = most;
		var cfg = $.WKWebViewConfiguration.alloc.init;
		cfg.userContentController.addScriptMessageHandlerName(most, 'hub');
		var ramec = $.NSMakeRect(0, 0, sirka, vyska);
		// titled | closable | miniaturizable | resizable | fullSizeContentView
		var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(ramec, 1 | 2 | 4 | 8 | 32768, 2, false);
		win.title = titulek;
		win.titlebarAppearsTransparent = true;
		win.titleVisibility = 1; // skrytý titulek
		// prázdný „unified“ toolbar zvýší záhlaví na 52 px a tlačítka okna se svisle vycentrují (jako v aplikaci Claude);
		// v režimu celé obrazovky se toolbar odebírá, aby nahoře nebyl prázdný pruh
		function pridejListu() {
			try {
				var lista = $.NSToolbar.alloc.initWithIdentifier('EyesHubLista');
				lista.showsBaselineSeparator = false;
				lista.allowsUserCustomization = false;
				stav.win.toolbar = lista;
				stav.win.toolbarStyle = 3; // NSWindowToolbarStyleUnified
			} catch (e) { log('toolbar: ' + e); }
		}
		stav.win = win;
		pridejListu();
		win.collectionBehavior = 128; // podpora režimu celé obrazovky
		win.setFrameAutosaveName('EyesHubOkno');
		win.releasedWhenClosed = false;
		win.minSize = $.NSMakeSize(980, 660);
		win.delegate = most;
		var web = $.WKWebView.alloc.initWithFrameConfiguration(ramec, cfg);
		web.autoresizingMask = 2 | 16;
		// kontejner: webview + průhledný pruh nahoře (52 px), za který jde okno táhnout a dvojklikem maximalizovat
		var obal = $.NSView.alloc.initWithFrame(ramec);
		obal.autoresizesSubviews = true;
		obal.addSubview(web);
		var tahTrida = 'EyesHubTah' + Date.now() + Math.floor(Math.random() * 1000);
		ObjC.registerSubclass({
			name: tahTrida,
			superclass: 'NSView',
			methods: {
				'mouseDown:': {
					types: ['void', ['id']],
					implementation: function (ev) {
						if (ev.clickCount >= 2) stav.win.performZoom(null);
						else stav.win.performWindowDragWithEvent(ev);
					}
				},
				'mouseDownCanMoveWindow': { types: ['bool', []], implementation: function () { return true; } }
			}
		});
		var tah = $[tahTrida].alloc.initWithFrame($.NSMakeRect(248, vyska - 52, sirka - 248, 52));
		tah.autoresizingMask = 2 | 8; // šířka se natahuje, drží se horního okraje
		var tahMenu = $[tahTrida].alloc.initWithFrame($.NSMakeRect(80, vyska - 40, 168, 40));
		tahMenu.autoresizingMask = 8;
		obal.addSubview(tah);
		obal.addSubview(tahMenu);
		stav.tah = [tah, tahMenu];
		win.contentView = obal;
		web.loadHTMLStringBaseURL(html, $());
		stav.win = win;
		stav.web = web;
		hlavniMenu();
		try {
			$.NSAppleEventManager.sharedAppleEventManager.setEventHandlerAndSelectorForEventClassAndEventID(most, 'handleQuit:withReply:', 0x61657674, 0x71756974);
		} catch (e) { log('quit handler: ' + e); }
		$.NSApp.setActivationPolicy(0);
		if (!$.NSUserDefaults.standardUserDefaults.objectForKey('NSWindow Frame EyesHubOkno')) win.center;
		$.NSApp.activateIgnoringOtherApps(true);
		win.makeKeyAndOrderFront(null);
		log('okno otevřeno: ' + titulek + ' (verze ' + ctx.verze + ')');
		$.NSApp.runModalForWindow(win);
		log('okno zavřeno');
		win.orderOut(null);
		return stav;
	}

	/* ── Nový projekt ── */

	var UI_APLIKACE = "<!DOCTYPE html>\n<html lang=\"cs\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n/* Material Symbols Rounded (Google, Apache 2.0) – podmnožina použitých ikon, vložená přímo, funguje i offline */\n@font-face { font-family: 'Material Symbols Rounded'; font-style: normal; font-weight: 400 600; font-display: block; src: url(data:font/woff2;base64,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) format('woff2'); }\n:root {\n\tcolor-scheme: light dark;\n\t--bg: #f4f3ef; --karta: #fff; --text: #16161a; --sede: #6d6d75; --linka: #e4e2dc;\n\t--panel: #ebe9e2; --pole: #fff; --hover: rgba(0,0,0,.05); --mekke: #fafaf7; --tl-hover: #f7f7f4;\n\t--hl-bg: #16161a; --hl-fg: #fff; --hl-hover: #000; --vyber: #eef7fd; --vyber-text: #0b6fa3; --mark: #fff1c2;\n\t--loni: #d9d6ce; --av: #e4e2dc; --neutral: #d8d6cf; --slaby: #aaa; --text2: #333;\n\t--chyba-bg: #fdecea; --chyba-fg: #a5251c; --chyba-linka: #f6c9c4;\n\t--banner-bg: #fff7dd; --banner-linka: #f3dfa0; --banner-fg: #7a5a00;\n\t--ok-bg: #e2f6ea; --ok-fg: #137a3c; --pill: #eee; --pill-fg: #555; --stin: rgba(0,0,0,.12);\n\t--zluta: #ffc21a; --modra: #1aa3e8; --cervena: #ee4036; --zelena: #22b45e; --fokus: #1aa3e8;\n}\n@media (prefers-color-scheme: dark) {\n\t:root {\n\t\t--bg: #1d1c1a; --karta: #272624; --text: #ecebe7; --sede: #9d9b95; --linka: #3a3935;\n\t\t--panel: #171615; --pole: #201f1d; --hover: rgba(255,255,255,.06); --mekke: #23221f; --tl-hover: #2f2e2b;\n\t\t--hl-bg: #ecebe7; --hl-fg: #1a1918; --hl-hover: #fff; --vyber: #1d3443; --vyber-text: #7cc6f0; --mark: #5a4710;\n\t\t--loni: #4a4843; --av: #3a3935; --neutral: #4a4843; --slaby: #6c6a65; --text2: #cfcdc8;\n\t\t--chyba-bg: #3a1f1c; --chyba-fg: #ffb4aa; --chyba-linka: #5c2c27;\n\t\t--banner-bg: #352c18; --banner-linka: #574722; --banner-fg: #f1d48d;\n\t\t--ok-bg: #17331f; --ok-fg: #7fdc9e; --pill: #33322f; --pill-fg: #c9c7c2; --stin: rgba(0,0,0,.45);\n\t}\n\t.nav.aktivni { box-shadow: none; }\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; height: 100%; }\nbody {\n\tfont: 14px/1.45 -apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Helvetica Neue\", sans-serif;\n\tcolor: var(--text); background: var(--bg); -webkit-user-select: none; user-select: none;\n}\ninput, textarea { -webkit-user-select: text; user-select: text; }\n.appka { min-height: 100vh; }\naside { position: fixed; left: 0; top: 0; bottom: 0; width: 248px; padding-top: 52px !important; background: var(--panel); border-right: 1px solid var(--linka); display: flex; flex-direction: column; padding: 18px 12px 14px; z-index: 20; }\n.znacka { display: flex; align-items: center; gap: 10px; padding: 4px 10px 18px; font-weight: 700; font-size: 15px; }\n.nav { white-space: nowrap; display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 9px; cursor: pointer; color: var(--text); font-weight: 500; }\n.nav:hover { background: var(--hover); }\n.nav.aktivni { background: var(--karta); box-shadow: 0 1px 2px rgba(0,0,0,.06); }\n.ms { font-family: 'Material Symbols Rounded'; font-weight: normal; font-style: normal; font-size: 20px; line-height: 1; letter-spacing: normal; text-transform: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; white-space: nowrap; direction: ltr; -webkit-font-smoothing: antialiased; font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 20; flex: none; }\n.nav .ms { color: var(--sede); }\n.nav.aktivni .ms { color: var(--text); font-variation-settings: 'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni .ms { font-variation-settings: 'FILL' 0, 'wght' 600, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; background: var(--hl-bg); color: var(--hl-fg); font-weight: 600; cursor: pointer; margin-bottom: 14px; }\n.akce-hlavni:hover { background: var(--hl-hover); }\n.skupina { font-size: 11px; font-weight: 600; color: var(--sede); text-transform: uppercase; letter-spacing: .06em; padding: 14px 10px 6px; }\n.dole { margin-top: auto; border-top: 1px solid var(--linka); padding-top: 10px; }\n.dole .verze-mala { font-size: 11px; color: var(--sede); padding: 6px 10px 0; }\nmain { margin-left: 248px; position: relative; min-height: 100vh; padding-top: 52px; }\n.horni { position: fixed; top: 0; left: 248px; right: 0; height: 52px; display: flex; align-items: center; padding: 0 24px; background: var(--bg); border-bottom: 1px solid var(--linka); z-index: 15; font-size: 14px; color: var(--sede); }\n.horni b { color: var(--text); font-weight: 600; }\n.horni .lomitko { margin: 0 10px; opacity: .5; }\n.obal { max-width: 1080px !important; }\n#vNovy .obal, #vNastaveni .obal, #vAktualizace .obal { max-width: 820px !important; }\n.obal { padding: 26px 32px 100px; max-width: 820px; margin: 0 auto; }\n.mrizka { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 14px; }\n.kpi .hodnota { font-size: 30px; font-weight: 700; letter-spacing: -.02em; margin: 4px 0 2px; }\n.kpi .popisek { color: var(--sede); font-size: 12px; }\n.trend { font-size: 12px; font-weight: 600; }\n.trend.nahoru { color: var(--zelena); } .trend.dolu { color: var(--cervena); } .trend.stejne { color: var(--sede); }\n.graf { display: flex; align-items: flex-end; gap: 10px; height: 170px; padding-top: 10px; }\n.graf .sl { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; justify-content: flex-end; }\n.graf .dvojice { display: flex; align-items: flex-end; gap: 3px; width: 100%; justify-content: center; flex: 1; }\n.graf .bar { width: 42%; border-radius: 5px 5px 2px 2px; background: var(--modra); min-height: 2px; position: relative; }\n.graf .bar.loni { background: var(--loni); }\n.graf .bar span { position: absolute; top: -17px; left: 50%; transform: translateX(-50%); font-size: 11px; color: var(--sede); }\n.graf .mes { font-size: 11px; color: var(--sede); }\n.legenda { display: flex; gap: 14px; font-size: 12px; color: var(--sede); }\n.legenda i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }\n.dva { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }\n.tabulka { width: 100%; border-collapse: collapse; font-size: 13px; }\n.tabulka td { padding: 7px 0; border-bottom: 1px solid var(--linka); }\n.tabulka tr:last-child td { border-bottom: 0; }\n.tabulka td.pr { text-align: right; color: var(--sede); font-variant-numeric: tabular-nums; }\n.tabulka .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: var(--sede); padding-right: 10px; white-space: nowrap; }\n.pruh { height: 6px; border-radius: 3px; background: var(--zluta); margin-top: 4px; }\n.lide { display: flex; flex-wrap: wrap; gap: 8px; }\n.clovek { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--linka); border-radius: 999px; cursor: pointer; background: var(--pole); }\n.clovek .av { width: 24px; height: 24px; border-radius: 50%; background: var(--av); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; }\n.clovek.zvoleny { border-color: var(--hl-bg); background: var(--hl-bg); color: var(--hl-fg); }\n.clovek.zvoleny .av { background: var(--hl-fg); color: var(--hl-bg); }\n.banner { background: var(--banner-bg); border: 1px solid var(--banner-linka); color: var(--banner-fg); padding: 12px 14px; border-radius: 12px; margin-bottom: 14px; display: flex; align-items: center; gap: 12px; }\n.banner .tlacitko { margin-left: auto; padding: 8px 14px; }\n.stav { font-size: 12px; margin-top: 10px; min-height: 16px; }\n.stav.ok { color: var(--zelena); } .stav.ne { color: var(--chyba-fg); }\n.kod { font: 700 26px ui-monospace, Menlo, monospace; letter-spacing: .12em; background: var(--pole); border: 1px dashed var(--linka); border-radius: 10px; padding: 10px 16px; display: inline-block; -webkit-user-select: text; user-select: text; }\n.zmeny h4 { margin: 14px 0 6px; font-size: 13px; }\n.zmeny ul { margin: 0; padding-left: 18px; color: var(--text2); font-size: 13px; }\n.zmeny li { margin: 3px 0; }\n.pill { display: inline-block; font-size: 11px; padding: 2px 7px; border-radius: 20px; background: var(--pill); color: var(--pill-fg); margin-right: 6px; }\n.pill.pridano { background: var(--ok-bg); color: var(--ok-fg); } .pill.upraveno { background: var(--vyber); color: var(--vyber-text); } .pill.opraveno { background: var(--chyba-bg); color: var(--chyba-fg); }\nselect.pole { -webkit-appearance: none; appearance: none; }\n.filtry { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }\n.chip { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--linka); background: var(--pole); cursor: pointer; font-size: 13px; font-weight: 500; }\n.chip.aktivni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.chip .n { opacity: .6; margin-left: 4px; font-variant-numeric: tabular-nums; }\n.seznam { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; overflow: hidden; }\n.pr-radek { display: grid; grid-template-columns: 1fr 140px 120px 132px 32px; gap: 12px; align-items: center; padding: 11px 16px; border-bottom: 1px solid var(--linka); cursor: pointer; }\n.pr-radek:hover { background: var(--mekke); }\n.pr-radek:last-child { border-bottom: 0; }\n.termin { display: inline-flex; align-items: center; gap: 4px; justify-self: start; font-size: 12px; font-weight: 600; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--linka); color: var(--sede); white-space: nowrap; font-variant-numeric: tabular-nums; }\n.termin .ms { font-size: 14px; width: 14px; height: 14px; }\n.termin.po { background: #fdecea; border-color: #f3b4ad; color: #c0362a; }\n.termin.dnes { background: #fff4dc; border-color: #f2cf86; color: #9a6300; }\n.termin.cas { background: var(--vyber); border-color: #a9d6f3; color: var(--vyber-text); }\n.termin.hotovo { opacity: .55; }\n@media (prefers-color-scheme: dark) { .termin.po { background: #3a1f1c; border-color: #6a2d27; color: #ff9b90; } .termin.dnes { background: #352c18; border-color: #5c4a1f; color: #f1d48d; } .termin.cas { border-color: #2a5878; } }\n.razeni { margin-left: auto; font-size: 12px; color: var(--sede); display: flex; gap: 4px; align-items: center; }\n.razeni span { cursor: pointer; padding: 4px 8px; border-radius: 6px; }\n.razeni span.aktivni { background: var(--karta); color: var(--text); box-shadow: 0 0 0 1px var(--linka); }\n.pr-nazev { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.pr-kontakt { color: var(--sede); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.pr-resitel { color: var(--sede); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.stav-sel { font: 600 12px inherit; font-family: inherit; border: 0; border-radius: 999px; padding: 5px 10px; cursor: pointer; -webkit-appearance: none; appearance: none; width: 100%; text-align: center; }\n.st-Poptavky { background: var(--vyber); color: var(--vyber-text); }\n.st-Zpracovavame { background: var(--banner-bg); color: var(--banner-fg); }\n.st-Odeslano { background: #efe7fb; color: #6b3fb5; }\n.st-Vyhrano { background: var(--ok-bg); color: var(--ok-fg); }\n.st-Ztraceno { background: var(--pill); color: var(--pill-fg); }\n@media (prefers-color-scheme: dark) { .st-Odeslano { background: #2d2340; color: #c7a8f5; } }\n.pr-detail { padding: 4px 16px 16px 16px; border-bottom: 1px solid var(--linka); background: var(--mekke); font-size: 13px; }\n.pr-detail .popis-ulohy { max-height: 320px; overflow: auto; -webkit-user-select: text; user-select: text; line-height: 1.55; }\n.pr-detail .popis-ulohy p { margin: 0 0 6px; }\n.ikona-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; color: var(--sede); }\n.ikona-btn:hover { background: var(--hover); color: var(--text); }\n.web-stitek { display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; padding: 1px 6px; border-radius: 4px; background: var(--zluta); color: #3a2a00; margin-left: 6px; vertical-align: 1px; }\nh2 { font-size: 22px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\nheader { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }\n.oci { display: grid; grid-template-columns: 9px 9px; gap: 3px; }\n.oci i { width: 9px; height: 9px; border-radius: 50%; display: block; }\nh1 { font-size: 20px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\n.verze { color: var(--sede); font-size: 12px; margin-left: auto; }\n.cislo { font: 600 13px/1 ui-monospace, \"SF Mono\", Menlo, monospace; background: var(--hl-bg); color: var(--hl-fg); padding: 7px 10px; border-radius: 8px; }\n.karta { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; margin-bottom: 14px; }\nlabel.popis { display: block; font-weight: 600; margin: 0 0 6px; }\n.napoveda { color: var(--sede); font-size: 12px; margin-top: 5px; }\n.pole { width: 100%; font: inherit; padding: 10px 12px; border: 1px solid var(--linka); border-radius: 10px; background: var(--pole); color: var(--text); outline: none; transition: border-color .12s, box-shadow .12s; }\n.pole:focus { border-color: var(--fokus); box-shadow: 0 0 0 3px rgba(26,163,232,.18); }\n.radek { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n.radek3 { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 12px; }\n.mezera { height: 14px; }\n.hledani { position: relative; }\n.hledani .pole { padding-left: 34px; }\n.lupa { position: absolute; left: 12px; top: 11px; width: 14px; height: 14px; border: 2px solid var(--sede); border-radius: 50%; }\n.lupa:after { content: \"\"; position: absolute; width: 2px; height: 6px; background: var(--sede); right: -4px; bottom: -6px; transform: rotate(-45deg); }\n.naseptavac { position: absolute; left: 0; right: 0; top: calc(100% + 6px); background: var(--karta); border: 1px solid var(--linka); border-radius: 12px; box-shadow: 0 12px 32px var(--stin); overflow: hidden; z-index: 10; max-height: 420px; overflow-y: auto; display: none; }\n.naseptavac.otevreny { display: block; }\n.polozka { display: flex; align-items: baseline; gap: 10px; padding: 9px 14px; cursor: pointer; }\n.polozka .jm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.polozka .ico { color: var(--sede); font: 12px ui-monospace, Menlo, monospace; }\n.polozka.aktivni { background: var(--vyber); }\n.polozka mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 1px; }\n.polozka.nova { border-top: 1px solid var(--linka); color: var(--modra); font-weight: 600; }\n.prazdne { padding: 12px 14px; color: var(--sede); }\n.vybrany { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--linka); border-radius: 10px; background: var(--mekke); }\n.vybrany .jm { font-weight: 600; }\n.vybrany .detail { color: var(--sede); font-size: 12px; }\n.odkaz { color: var(--modra); cursor: pointer; font-weight: 500; margin-left: auto; white-space: nowrap; }\n.tlacitko { font: 600 14px/1 inherit; font-family: inherit; padding: 11px 18px; border-radius: 10px; border: 1px solid var(--linka); background: var(--pole); color: var(--text); cursor: pointer; }\n.tlacitko:hover { background: var(--tl-hover); }\n.tlacitko.hlavni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.tlacitko.hlavni:hover { background: var(--hl-hover); }\n.tlacitko:disabled { opacity: .35; cursor: default; }\n.tlacitka { display: flex; gap: 10px; justify-content: flex-end; margin-top: 14px; }\n.nahled { font-size: 13px; }\n.nahled dt { color: var(--sede); font-size: 12px; margin-top: 10px; }\n.nahled dt:first-child { margin-top: 0; }\n.nahled dd { margin: 2px 0 0; font-family: ui-monospace, \"SF Mono\", Menlo, monospace; font-size: 12.5px; word-break: break-all; }\n.nahled dd .cesta { color: var(--sede); }\n.lista { position: sticky; bottom: 0; background: var(--bg); border-top: 1px solid var(--linka); padding: 14px 26px; display: flex; align-items: center; gap: 12px; }\n.lista .info { color: var(--sede); font-size: 12px; flex: 1; }\n.chyba { background: var(--chyba-bg); color: var(--chyba-fg); border: 1px solid var(--chyba-linka); padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; display: none; white-space: pre-wrap; -webkit-user-select: text; user-select: text; }\n.chyba.vid { display: block; }\n.nacitani { position: fixed; top: 52px; bottom: 0; right: 0; left: 248px; background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; color: var(--sede); z-index: 50; }\n.oko { --v: 64px; width: var(--v); height: var(--v); border-radius: 50%; background: #000; position: relative; flex: none; }\n.oko::before { content: \"\"; position: absolute; inset: 13.2%; border-radius: 50%; background: #fff; }\n.oko i { position: absolute; left: 50%; top: 50%; width: 31.3%; height: 31.3%; margin: -15.65% 0 0 -15.65%; border-radius: 50%; background: #000; animation: zornice 1.1s linear infinite; }\n@keyframes zornice { from { transform: rotate(0deg) translateX(calc(var(--v) * .17)); } to { transform: rotate(360deg) translateX(calc(var(--v) * .17)); } }\n@media (prefers-color-scheme: dark) { .oko { background: #fff; } .oko::before { background: #000; } .oko i { background: #fff; } }\n.oci-anim { display: flex; gap: 8px; }\n.oci-anim i { width: 14px; height: 14px; border-radius: 50%; animation: skok 1s infinite ease-in-out; }\n.oci-anim i:nth-child(2) { animation-delay: .12s; } .oci-anim i:nth-child(3) { animation-delay: .24s; } .oci-anim i:nth-child(4) { animation-delay: .36s; }\n@keyframes skok { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }\n.skryte { display: none !important; }\n.kroky { list-style: none; padding: 0; margin: 0; }\n.kroky li { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--linka); }\n.kroky li:last-child { border-bottom: 0; }\n.znak { width: 22px; height: 22px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #fff; background: var(--neutral); }\n.znak.bezi { background: transparent; border: 2px solid var(--modra); border-right-color: transparent; animation: toc .8s linear infinite; }\n.znak.ok { background: var(--zelena); } .znak.ne { background: var(--cervena); } .znak.preskoceno { background: var(--slaby); }\n@keyframes toc { to { transform: rotate(360deg); } }\n.kroky .pozn { color: var(--sede); font-size: 12px; -webkit-user-select: text; user-select: text; }\n.seznam-slozek { max-height: 220px; overflow-y: auto; border: 1px solid var(--linka); border-radius: 10px; margin-top: 10px; }\n.seznam-slozek .polozka { padding: 7px 12px; }\n.stitek { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 20px; background: var(--vyber); color: var(--vyber-text); margin-left: 6px; }\n</style>\n</head>\n<body>\n<div class=\"appka\">\n<aside>\n\t<div class=\"znacka\" style=\"display:none\"><div class=\"oci\"><i style=\"background:var(--zluta)\"></i><i style=\"background:var(--modra)\"></i><i style=\"background:var(--cervena)\"></i><i style=\"background:var(--zelena)\"></i></div>Eyes Hub</div>\n\t<div class=\"akce-hlavni\" id=\"mNovy\"><span class=\"ms\">&#xe145;</span>Založit nový projekt</div>\n\t<div class=\"skupina\">Přehled</div>\n\t<div class=\"nav aktivni\" id=\"mPrehled\"><span class=\"ms\">&#xe66b;</span>Dashboard</div>\n\t<div class=\"nav\" id=\"mPoptavky\"><span class=\"ms\">&#xe156;</span>Poptávky<span class=\"stitek skryte\" id=\"mPoptavkyPocet\" style=\"margin-left:auto\"></span></div>\n\t<div class=\"dole\">\n\t\t<div class=\"nav\" id=\"mNastaveni\"><span class=\"ms\">&#xe8b8;</span>Nastavení</div>\n\t\t<div class=\"nav\" id=\"mAktualizace\"><span class=\"ms\">&#xe8d7;</span>Centrum aktualizací<span class=\"stitek skryte\" id=\"mNova\" style=\"margin-left:auto;white-space:nowrap\">nová</span></div>\n\t\t<div class=\"verze-mala\" id=\"verze\"></div>\n\t</div>\n</aside>\n<div class=\"horni\"><span>Eyes Hub</span><span class=\"lomitko\">/</span><b id=\"drobek\">Dashboard</b></div>\n<main id=\"hlavni\">\n<section id=\"vPrehled\">\n\t<div class=\"obal\">\n\t\t<header><h2 id=\"pozdrav\">Přehled</h2><span class=\"verze\" id=\"prehledStav\"></span><button class=\"tlacitko\" id=\"obnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"chybaPrehled\"></div>\n\t\t<div class=\"banner skryte\" id=\"msBanner\">Nejsi přihlášený k Microsoft 365 – bez toho se nezaloží složka na SharePointu.<button class=\"tlacitko\" id=\"msBannerBtn\">Přihlásit</button></div>\n\t\t<div class=\"mrizka\">\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty tento měsíc</div><div class=\"hodnota\" id=\"kMesic\">–</div><div class=\"trend\" id=\"tMesic\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty letos</div><div class=\"hodnota\" id=\"kRok\">–</div><div class=\"trend\" id=\"tRok\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Čísla zakázek letos</div><div class=\"hodnota\" id=\"kZakazky\">–</div><div class=\"trend\" id=\"tZakazky\"></div></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;margin-bottom:6px\">\n\t\t\t\t<label class=\"popis\" style=\"margin:0\">Nové projekty ve Freelu po měsících</label>\n\t\t\t\t<div class=\"legenda\" style=\"margin-left:auto\"><span><i style=\"background:var(--modra)\"></i>posledních 12 měsíců</span><span><i style=\"background:var(--loni)\"></i>o rok dříve</span></div>\n\t\t\t</div>\n\t\t\t<div class=\"graf\" id=\"graf\"></div>\n\t\t</div>\n\t\t<div class=\"dva\">\n\t\t\t<div class=\"karta\"><label class=\"popis\">Nejčastější klienti letos</label><table class=\"tabulka\" id=\"topKlienti\"></table></div>\n\t\t\t<div class=\"karta\"><label class=\"popis\">Poslední zakázky</label><table class=\"tabulka\" id=\"posledni\"></table></div>\n\t\t</div>\n\t</div>\n</section>\n<section id=\"vNovy\" class=\"skryte\">\n<div class=\"nacitani skryte\" id=\"nacitani\">\n\t<div class=\"oko\"><i></i></div>\n\t<div id=\"nacitaniText\">Načítám číslo projektu a klienty…</div>\n</div>\n\n<div class=\"obal\">\n\t<header>\n\t\t<h1 id=\"nadpis\">Nový projekt</h1>\n\t\t<span class=\"cislo\" id=\"cislo\">—</span>\n\t</header>\n\n\t<div class=\"chyba\" id=\"chyba\"></div>\n\n\t<!-- FORMULÁŘ -->\n\t<section id=\"formular\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"nazev\">Název zakázky</label>\n\t\t\t<input class=\"pole\" id=\"nazev\" placeholder=\"např. Stánek PIXLIP Thermia\" autocomplete=\"off\">\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"hledat\">Klient</label>\n\t\t\t<div id=\"hledaniObal\" class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"hledat\" placeholder=\"Hledej podle názvu nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t\t<div class=\"naseptavac\" id=\"naseptavac\"></div>\n\t\t\t</div>\n\t\t\t<div id=\"vybranyObal\" class=\"skryte\">\n\t\t\t\t<div class=\"vybrany\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<div class=\"jm\" id=\"vybranyJmeno\"></div>\n\t\t\t\t\t\t<div class=\"detail\" id=\"vybranyDetail\"></div>\n\t\t\t\t\t</div>\n\t\t\t\t\t<span class=\"odkaz\" id=\"zmenitKlienta\">Změnit</span>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"kratky\">Krátký název klienta</label>\n\t\t\t\t<input class=\"pole\" id=\"kratky\" autocomplete=\"off\">\n\t\t\t\t<div class=\"napoveda\">Použije se v tabulce, v názvu projektu ve Freelu a na SharePointu.</div>\n\t\t\t</div>\n\n\t\t\t<!-- nový klient -->\n\t\t\t<div id=\"novyKlient\" class=\"skryte\">\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<label class=\"popis\" for=\"nkIco\">IČO</label>\n\t\t\t\t\t\t<input class=\"pole\" id=\"nkIco\" placeholder=\"8 číslic\" autocomplete=\"off\" inputmode=\"numeric\">\n\t\t\t\t\t</div>\n\t\t\t\t\t<div style=\"display:flex;align-items:flex-end\">\n\t\t\t\t\t\t<button class=\"tlacitko\" id=\"nkAres\">Načíst z ARES</button>\n\t\t\t\t\t</div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"nkNazev\">Oficiální název</label>\n\t\t\t\t<input class=\"pole\" id=\"nkNazev\" autocomplete=\"off\">\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek3\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkUlice\">Ulice</label><input class=\"pole\" id=\"nkUlice\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkMesto\">Město</label><input class=\"pole\" id=\"nkMesto\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkPsc\">PSČ</label><input class=\"pole\" id=\"nkPsc\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkDic\">DIČ</label><input class=\"pole\" id=\"nkDic\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkEmail\">E-mail pro faktury</label><input class=\"pole\" id=\"nkEmail\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"tlacitka\">\n\t\t\t\t\t<button class=\"tlacitko\" id=\"nkZrusit\">Zpět</button>\n\t\t\t\t\t<button class=\"tlacitko hlavni\" id=\"nkUlozit\">Uložit do Fakturoidu</button>\n\t\t\t\t</div>\n\t\t\t</div>\n\t\t</div>\n\n\t\t<div class=\"karta\" id=\"tymKarta\">\n\t\t\t<label class=\"popis\">Spolupracovníci z Creative Lab</label>\n\t\t\t<div class=\"lide\" id=\"tym\"></div>\n\t\t\t<div class=\"napoveda\">Vybraní lidé se přidají do projektu ve Freelu. Ty a kapitán jste v projektu vždy.</div>\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"budget\">Budget <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<div style=\"position:relative\">\n\t\t\t\t<input class=\"pole\" id=\"budget\" placeholder=\"0\" autocomplete=\"off\" inputmode=\"numeric\" style=\"padding-right:44px\">\n\t\t\t\t<span style=\"position:absolute;right:14px;top:10px;color:var(--sede)\">Kč</span>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">Bez DPH. Čerpá se podle natrackovaných hodin a sazby v projektu.</div>\n\t\t</div>\n\n\t\t<div class=\"karta nahled\">\n\t\t\t<label class=\"popis\">Co se založí</label>\n\t\t\t<dl id=\"nahled\"></dl>\n\t\t</div>\n\t</section>\n\n\t<!-- SLOŽKA KLIENTA NENALEZENA -->\n\t<section id=\"slozkaKlienta\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" id=\"skTitulek\"></label>\n\t\t\t<div class=\"napoveda\" id=\"skText\" style=\"margin:0 0 12px\"></div>\n\t\t\t<button class=\"tlacitko hlavni\" id=\"skNova\"></button>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"skHledat\" placeholder=\"…nebo vyber existující složku\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t</div>\n\t\t\t<div class=\"seznam-slozek\" id=\"skSeznam\"></div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko\" id=\"skZpet\">Zpět k formuláři</button></div>\n\t\t</div>\n\t</section>\n\n\t<!-- PRŮBĚH -->\n\t<section id=\"prubeh\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<ul class=\"kroky\" id=\"kroky\"></ul>\n\t\t</div>\n\t\t<div class=\"tlacitka\" id=\"vysledekTlacitka\"></div>\n\t</section>\n</div>\n\n<div class=\"lista\" id=\"lista\">\n\t<div class=\"info\" id=\"listaInfo\">Vyplň název zakázky a vyber klienta.</div>\n\t<button class=\"tlacitko\" id=\"zavrit\">Zrušit</button>\n\t<button class=\"tlacitko hlavni\" id=\"zalozit\" disabled>Založit projekt</button>\n</div>\n\n</section>\n<section id=\"vPoptavky\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Poptávky</h2><span class=\"verze\" id=\"popStav\"></span><button class=\"tlacitko\" id=\"popObnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"popChyba\"></div>\n\t\t<div class=\"filtry\" id=\"popFiltry\"></div>\n\t\t<div class=\"hledani\" style=\"margin-bottom:12px\"><span class=\"lupa\"></span><input class=\"pole\" id=\"popHledat\" placeholder=\"Hledat v poptávkách…\" autocomplete=\"off\" spellcheck=\"false\"></div>\n\t\t<div class=\"seznam\" id=\"popSeznam\"></div>\n\t\t<div class=\"tlacitka\" style=\"justify-content:center\"><button class=\"tlacitko skryte\" id=\"popDalsi\">Načíst starší</button></div>\n\t</div>\n</section>\n\n<section id=\"vNastaveni\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Nastavení</h2></header>\n\t\t<div class=\"banner skryte\" id=\"nastBanner\">Pro zakládání projektů ještě dokonči nastavení níže.</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Freelo</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloEmail\" style=\"font-weight:500\">Přihlašovací e-mail</label><input class=\"pole\" id=\"sFreeloEmail\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloKlic\" style=\"font-weight:500\">API klíč</label><input class=\"pole\" id=\"sFreeloKlic\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">API klíč najdeš ve Freelu v Nastavení profilu → API. Ukládá se do Klíčenky.</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sSablona\" style=\"font-weight:500\">Šablona nového projektu</label>\n\t\t\t<select class=\"pole\" id=\"sSablona\"></select>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"freelo\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-freelo\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Fakturoid</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFakId\" style=\"font-weight:500\">Client ID</label><input class=\"pole\" id=\"sFakId\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFakSecret\" style=\"font-weight:500\">Client Secret</label><input class=\"pole\" id=\"sFakSecret\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sFakSlug\" style=\"font-weight:500\">Účet <span style=\"font-weight:400;color:var(--sede)\">(z adresy app.fakturoid.cz/ÚČET, nech prázdné = automaticky)</span></label>\n\t\t\t<input class=\"pole\" id=\"sFakSlug\" autocomplete=\"off\">\n\t\t\t<div class=\"napoveda\">Ve Fakturoidu: Nastavení → Uživatelský účet → API v3.</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"fakturoid\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-fakturoid\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Microsoft 365 a SharePoint</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sTenant\" style=\"font-weight:500\">ID adresáře (tenanta)</label><input class=\"pole\" id=\"sTenant\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sClient\" style=\"font-weight:500\">ID aplikace (klienta)</label><input class=\"pole\" id=\"sClient\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sWeb\" style=\"font-weight:500\">Web Agentura maveb (s knihovnami A-F, G-L, M-R, S-Z)</label>\n\t\t\t<input class=\"pole\" id=\"sWeb\" autocomplete=\"off\" placeholder=\"https://maveb.sharepoint.com/sites/ma-maveb\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sVzor\" style=\"font-weight:500\">Vzorová složka nového klienta <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<input class=\"pole\" id=\"sVzor\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sPodslozky\" style=\"font-weight:500\">Podsložky každého projektu</label>\n\t\t\t<input class=\"pole\" id=\"sPodslozky\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div id=\"msStav\" class=\"vybrany\"></div>\n\t\t\t<div id=\"msKod\" class=\"skryte\" style=\"margin-top:12px\">\n\t\t\t\t<div class=\"napoveda\" style=\"margin-bottom:8px\">V prohlížeči se otevřela stránka Microsoftu. Vlož tam tento kód (už je ve schránce) a přihlas se účtem maveb:</div>\n\t\t\t\t<span class=\"kod\" id=\"msKodText\"></span>\n\t\t\t\t<div class=\"napoveda\" id=\"msCekam\" style=\"margin-top:8px\">Čekám na přihlášení…</div>\n\t\t\t</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"microsoft\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-microsoft\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"sExcel\">Tabulka s čísly projektů</label>\n\t\t\t<input class=\"pole\" id=\"sExcel\" autocomplete=\"off\">\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"excel\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-excel\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Krátké názvy klientů</label>\n\t\t\t<div class=\"napoveda\" style=\"margin:0 0 10px\">Jak klient vystupuje v tabulce, ve Freelu a na SharePointu. Smazáním názvu se aplikace příště zeptá znovu.</div>\n\t\t\t<table class=\"tabulka\" id=\"sKratke\"></table>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"kratke\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-kratke\"></div>\n\t\t</div>\n\t</div>\n</section>\n\n<section id=\"vAktualizace\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Centrum aktualizací</h2></header>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;gap:12px\">\n\t\t\t\t<div><div class=\"popis\" style=\"font-weight:600\" id=\"aStav\">Zjišťuji…</div><div class=\"napoveda\" id=\"aVerze\"></div></div>\n\t\t\t\t<button class=\"tlacitko\" id=\"aZkontrolovat\" style=\"margin-left:auto\">Zkontrolovat</button>\n\t\t\t\t<button class=\"tlacitko hlavni skryte\" id=\"aAktualizovat\">Aktualizovat</button>\n\t\t\t</div>\n\t\t</div>\n\t\t<div class=\"karta zmeny\"><label class=\"popis\">Historie změn</label><div id=\"aZmeny\"></div></div>\n\t</div>\n</section>\n</main>\n</div>\n\n<script>\n(function () {\n\t'use strict';\n\n\t/* ── most do aplikace ── */\n\tvar poradi = 0, cekajici = {};\n\twindow.__odpoved = function (o) {\n\t\tif (!o) return;\n\t\tvar c = cekajici[o.id]; delete cekajici[o.id];\n\t\tif (!c) return;\n\t\tif (o.ok) c.ok(o.data); else c.chyba(o);\n\t};\n\tfunction hub(akce, data) {\n\t\treturn new Promise(function (ok, chyba) {\n\t\t\tvar id = ++poradi;\n\t\t\tcekajici[id] = { ok: ok, chyba: chyba };\n\t\t\t// nech okno nejdřív překreslit (aplikace během práce stojí)\n\t\t\trequestAnimationFrame(function () { setTimeout(function () {\n\t\t\t\ttry {\n\t\t\t\t\twindow.webkit.messageHandlers.hub.postMessage(JSON.stringify({ id: id, akce: akce, data: data || {} }));\n\t\t\t\t} catch (e) { delete cekajici[id]; chyba({ chyba: 'Spojení s aplikací selhalo: ' + e }); }\n\t\t\t}, 30); });\n\t\t});\n\t}\n\n\tfunction $(id) { return document.getElementById(id); }\n\tfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n\tfunction norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }\n\tfunction slug(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }\n\tvar PRAVNI_FORMA = /[,\\s]+(spol\\.?\\s*s\\s*r\\.?\\s*o\\.?|s\\.?\\s*r\\.?\\s*o\\.?|a\\.\\s*s\\.?|as|k\\.\\s*s\\.?|v\\.\\s*o\\.\\s*s\\.?|z\\.\\s*s\\.?|z\\.\\s*ú\\.?|o\\.\\s*p\\.\\s*s\\.?|s\\.\\s*p\\.?|se|gmbh|ltd\\.?|inc\\.?|llc)\\s*$/i;\n\tfunction bezPravniFormy(n) {\n\t\tvar t = String(n).trim();\n\t\tfor (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();\n\t\treturn t.replace(/[,\\s]+$/, '') || String(n).trim();\n\t}\n\tvar SKUPINY = [['A-F', 'ABCDEF'], ['G-L', 'GHIJKL'], ['M-R', 'MNOPQR'], ['S-Z', 'STUVWXYZ']];\n\tfunction skupina(k) {\n\t\tvar p = norm(k).trim().charAt(0).toUpperCase();\n\t\tfor (var i = 0; i < SKUPINY.length; i++) if (SKUPINY[i][1].indexOf(p) >= 0) return SKUPINY[i][0];\n\t\treturn 'A-F';\n\t}\n\tfunction chyba(text) { var e = $('chyba'); e.textContent = text || ''; e.classList.toggle('vid', !!text); if (text) window.scrollTo(0, 0); }\n\n\tvar S = { klienti: [], kratke: {}, excelKlienti: [], cislo: '', rok: '', podslozky: [], klient: null, volbaSlozky: null, tym: [], vybrani: [] };\n\tfunction vykresliTym() {\n\t\t$('tymKarta').classList.toggle('skryte', !S.tym.length);\n\t\t$('tym').innerHTML = S.tym.map(function (c) {\n\t\t\tvar ini = c.jmeno.split(/\\s+/).map(function (x) { return x.charAt(0); }).join('').slice(0, 2).toUpperCase();\n\t\t\treturn '<div class=\"clovek' + (S.vybrani.indexOf(c.id) >= 0 ? ' zvoleny' : '') + '\" data-id=\"' + c.id + '\"><span class=\"av\">' + esc(ini) + '</span>' + esc(c.jmeno) + '</div>';\n\t\t}).join('');\n\t}\n\n\t/* ── navigace ── */\n\tvar nacteno = false;\n\tfunction ukaz(pohled) {\n\t\t$('vPrehled').classList.toggle('skryte', pohled !== 'prehled');\n\t\t$('vNovy').classList.toggle('skryte', pohled !== 'novy');\n\t\t$('vNastaveni').classList.toggle('skryte', pohled !== 'nastaveni');\n\t\t$('vPoptavky').classList.toggle('skryte', pohled !== 'poptavky');\n\t\t$('mPoptavky').classList.toggle('aktivni', pohled === 'poptavky');\n\t\t$('vAktualizace').classList.toggle('skryte', pohled !== 'aktualizace');\n\t\t$('mPrehled').classList.toggle('aktivni', pohled === 'prehled');\n\t\t$('mNastaveni').classList.toggle('aktivni', pohled === 'nastaveni');\n\t\t$('mAktualizace').classList.toggle('aktivni', pohled === 'aktualizace');\n\t\t$('drobek').textContent = { prehled: 'Dashboard', poptavky: 'Poptávky', novy: 'Nový projekt', nastaveni: 'Nastavení', aktualizace: 'Centrum aktualizací' }[pohled];\n\t\twindow.scrollTo(0, 0);\n\t\tif (pohled === 'novy') {\n\t\t\tif (!nacteno) nactiFormular(); else $('nazev').focus();\n\t\t}\n\t}\n\t$('mPrehled').addEventListener('click', function () { ukaz('prehled'); nactiPrehled(); });\n\twindow.addEventListener('keydown', function (e) { if (e.metaKey && e.key === 'r') { e.preventDefault(); if (!$('vPrehled').classList.contains('skryte')) nactiPrehled(true); } });\n\t$('mNovy').addEventListener('click', function () { resetFormular(); ukaz('novy'); });\n\t$('mNastaveni').addEventListener('click', function () { ukaz('nastaveni'); nactiNastaveni(); });\n\t$('mAktualizace').addEventListener('click', function () { ukaz('aktualizace'); zkontrolujAktualizace(); });\n\n\t/* ── poptávky ── */\n\tvar P = { ulohy: [], stavy: [], strana: 0, filtr: '', otevrena: null, nacteno: false, razeni: 'termin' };\n\tfunction stavTrida(n) { return 'st-' + norm(n).replace(/[^a-z]/g, '').replace(/^./, function (c) { return c.toUpperCase(); }); }\n\tvar DNY = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];\n\tfunction dnesIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }\n\tfunction kratkeDatum(iso, sDnem) {\n\t\tvar x = String(iso).split('-'); if (x.length !== 3) return iso;\n\t\tvar d = new Date(+x[0], +x[1] - 1, +x[2]);\n\t\treturn (sDnem ? DNY[d.getDay()] + ' ' : '') + (+x[2]) + '. ' + (+x[1]) + '.' + (+x[0] !== new Date().getFullYear() ? ' ' + x[0].slice(2) : '');\n\t}\n\tfunction dnyDo(iso) { var a = new Date(dnesIso() + 'T00:00:00'), b = new Date(iso + 'T00:00:00'); return Math.round((b - a) / 86400000); }\n\tfunction uzavrenaPoptavka(u) { return /^(vyhr|ztrac)/.test(norm(u.stav)); }\n\tfunction terminHtml(u) {\n\t\tif (!u.termin && !u.terminDo) return '<span class=\"termin\" style=\"opacity:.45\">bez termínu</span>';\n\t\tvar konec = u.terminDo || u.termin, zbyva = dnyDo(konec);\n\t\tvar uzavrena = u.hotovo || uzavrenaPoptavka(u);\n\t\tvar stav = uzavrena ? 'hotovo' : zbyva < 0 ? 'po' : zbyva === 0 ? 'dnes' : 'cas';\n\t\tvar text = u.terminDo && u.terminDo !== u.termin ? kratkeDatum(u.termin) + ' → ' + kratkeDatum(u.terminDo) : kratkeDatum(konec, true);\n\t\tvar tip = uzavrena ? 'Uzavřená poptávka' : zbyva < 0 ? (-zbyva) + ' ' + (-zbyva === 1 ? 'den' : -zbyva < 5 ? 'dny' : 'dní') + ' po termínu' : zbyva === 0 ? 'Termín je dnes' : 'Zbývá ' + zbyva + ' ' + (zbyva === 1 ? 'den' : zbyva < 5 ? 'dny' : 'dní');\n\t\treturn '<span class=\"termin ' + stav + '\" title=\"' + tip + '\"><span class=\"ms\">&#xe935;</span>' + esc(text) + '</span>';\n\t}\n\tfunction datumCz(d) { var x = String(d).split('-'); return x.length === 3 ? parseInt(x[2], 10) + '. ' + parseInt(x[1], 10) + '.' : d; }\n\tfunction nactiPoptavky(znovu) {\n\t\tif (znovu) { P.ulohy = []; P.strana = 0; }\n\t\t$('popStav').textContent = 'Načítám…';\n\t\thub('poptavky', { strana: P.strana }).then(function (r) {\n\t\t\tP.stavy = r.stavy; P.nacteno = true;\n\t\t\tvar ids = {}; P.ulohy.forEach(function (u) { ids[u.id] = 1; });\n\t\t\tr.ulohy.forEach(function (u) { if (!ids[u.id]) P.ulohy.push(u); });\n\t\t\t$('popDalsi').classList.toggle('skryte', !r.dalsi);\n\t\t\t$('popStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('popChyba').classList.remove('vid');\n\t\t\tvykresliPoptavky();\n\t\t}, function (e) { $('popStav').textContent = ''; var c = $('popChyba'); c.textContent = 'Poptávky se nepodařilo načíst: ' + e.chyba; c.classList.add('vid'); });\n\t}\n\tfunction vykresliPoptavky() {\n\t\tvar pocty = {};\n\t\tP.ulohy.forEach(function (u) { pocty[u.stav] = (pocty[u.stav] || 0) + 1; });\n\t\tvar nove = pocty['Poptávky'] || 0;\n\t\t$('mPoptavkyPocet').textContent = nove; $('mPoptavkyPocet').classList.toggle('skryte', !nove);\n\t\tvar razeni = '<span class=\"razeni\">Řadit: <span data-r=\"termin\" class=\"' + (P.razeni === 'termin' ? 'aktivni' : '') + '\">podle termínu</span><span data-r=\"nove\" class=\"' + (P.razeni === 'nove' ? 'aktivni' : '') + '\">nejnovější</span></span>';\n\t\t$('popFiltry').innerHTML = '<span class=\"chip' + (!P.filtr ? ' aktivni' : '') + '\" data-f=\"\">Vše<span class=\"n\">' + P.ulohy.length + '</span></span>' +\n\t\t\tP.stavy.map(function (s) { return '<span class=\"chip' + (P.filtr === s.nazev ? ' aktivni' : '') + '\" data-f=\"' + esc(s.nazev) + '\">' + esc(s.nazev) + '<span class=\"n\">' + (pocty[s.nazev] || 0) + '</span></span>'; }).join('') + razeni;\n\t\tvar q = norm($('popHledat').value).trim();\n\t\tvar vyber = P.ulohy.filter(function (u) {\n\t\t\treturn (!P.filtr || u.stav === P.filtr) && (!q || norm(u.nazev + ' ' + u.email + ' ' + u.telefon + ' ' + u.resitel).indexOf(q) >= 0);\n\t\t});\n\t\tif (P.razeni === 'termin') vyber.sort(function (a, b) {\n\t\t\tvar ua = a.hotovo || uzavrenaPoptavka(a), ub = b.hotovo || uzavrenaPoptavka(b);\n\t\t\tif (ua !== ub) return ua ? 1 : -1;\n\t\t\tvar x = a.terminDo || a.termin || '9999', y = b.terminDo || b.termin || '9999';\n\t\t\treturn x < y ? -1 : x > y ? 1 : 0;\n\t\t});\n\t\t$('popSeznam').innerHTML = vyber.length ? vyber.map(function (u) {\n\t\t\tvar moznosti = P.stavy.map(function (s) { return '<option value=\"' + s.id + '\"' + (s.id === u.stavId ? ' selected' : '') + '>' + esc(s.nazev) + '</option>'; }).join('');\n\t\t\tif (!P.stavy.some(function (s) { return s.id === u.stavId; })) moznosti = '<option selected>' + esc(u.stav) + '</option>' + moznosti;\n\t\t\tvar kontakt = [u.email, u.telefon].filter(Boolean).join(' · ') || (u.stitky.length ? u.stitky.join(', ') : '');\n\t\t\treturn '<div class=\"pr-radek\" data-id=\"' + u.id + '\">' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(u.nazev) + (u.web ? '<span class=\"web-stitek\">web</span>' : '') + '</div>' +\n\t\t\t\t(kontakt ? '<div class=\"pr-kontakt\">' + esc(kontakt) + '</div>' : '') + '</div>' +\n\t\t\t\tterminHtml(u) +\n\t\t\t\t'<div class=\"pr-resitel\">' + esc(u.resitel || '—') + '</div>' +\n\t\t\t\t'<select class=\"stav-sel ' + stavTrida(u.stav) + '\" data-id=\"' + u.id + '\">' + moznosti + '</select>' +\n\t\t\t\t'<span class=\"ikona-btn\" data-otevrit=\"' + u.id + '\" title=\"Otevřít ve Freelu\"><span class=\"ms\" style=\"font-size:18px\">&#xe895;</span></span>' +\n\t\t\t\t'</div>' + (P.otevrena === u.id ? '<div class=\"pr-detail\" id=\"popDetail\"><div class=\"popis-ulohy\">Načítám…</div></div>' : '');\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:20px\">Žádné poptávky.</div>';\n\t\tif (P.otevrena) nactiDetail(P.otevrena);\n\t}\n\tfunction nactiDetail(id) {\n\t\thub('poptavkaDetail', { id: id }).then(function (d) {\n\t\t\tvar el = $('popDetail'); if (!el) return;\n\t\t\tvar div = document.createElement('div'); div.innerHTML = d.html || '';\n\t\t\tdiv.querySelectorAll('script,style,iframe').forEach(function (x) { x.remove(); });\n\t\t\tdiv.querySelectorAll('a').forEach(function (a) { a.removeAttribute('href'); });\n\t\t\tel.querySelector('.popis-ulohy').innerHTML = div.innerHTML.trim() || '<span style=\"color:var(--sede)\">Poptávka nemá popis.</span>';\n\t\t}, function (e) { var el = $('popDetail'); if (el) el.querySelector('.popis-ulohy').textContent = e.chyba; });\n\t}\n\t$('popFiltry').addEventListener('click', function (e) {\n\t\tvar r = e.target.closest('[data-r]'); if (r) { P.razeni = r.getAttribute('data-r'); vykresliPoptavky(); return; }\n\t\tvar c = e.target.closest('.chip'); if (!c) return; P.filtr = c.getAttribute('data-f'); vykresliPoptavky();\n\t});\n\t$('popHledat').addEventListener('input', vykresliPoptavky);\n\t$('popObnovit').addEventListener('click', function () { nactiPoptavky(true); });\n\t$('popDalsi').addEventListener('click', function () { P.strana++; nactiPoptavky(false); });\n\t$('popSeznam').addEventListener('click', function (e) {\n\t\tif (e.target.closest('select')) return;\n\t\tvar o = e.target.closest('[data-otevrit]');\n\t\tif (o) { hub('otevri', { url: 'https://app.freelo.io/task/' + o.getAttribute('data-otevrit') }); return; }\n\t\tvar r = e.target.closest('.pr-radek'); if (!r) return;\n\t\tvar id = parseInt(r.getAttribute('data-id'), 10);\n\t\tP.otevrena = P.otevrena === id ? null : id;\n\t\tvykresliPoptavky();\n\t});\n\t$('popSeznam').addEventListener('change', function (e) {\n\t\tvar sel = e.target.closest('.stav-sel'); if (!sel) return;\n\t\tvar id = parseInt(sel.getAttribute('data-id'), 10), tl = parseInt(sel.value, 10);\n\t\tvar u = P.ulohy.filter(function (x) { return x.id === id; })[0];\n\t\tvar stary = u.stav, staryId = u.stavId;\n\t\tvar novy = P.stavy.filter(function (s) { return s.id === tl; })[0];\n\t\tu.stav = novy.nazev; u.stavId = novy.id; vykresliPoptavky();\n\t\thub('poptavkaPresun', { id: id, tasklistId: tl }).then(function () { }, function (er) {\n\t\t\tu.stav = stary; u.stavId = staryId; vykresliPoptavky();\n\t\t\tvar c = $('popChyba'); c.textContent = 'Stav se nepodařilo změnit: ' + er.chyba; c.classList.add('vid');\n\t\t});\n\t});\n\t$('mPoptavky').addEventListener('click', function () { ukaz('poptavky'); nactiPoptavky(true); });\n\n\t/* ── nastavení ── */\n\tvar NS = {};\n\tfunction stav(sekce, text, ok) { var e = $('st-' + sekce); e.textContent = text || ''; e.className = 'stav ' + (ok === true ? 'ok' : ok === false ? 'ne' : ''); }\n\tfunction nactiNastaveni() {\n\t\thub('nastaveniNacti').then(function (n) {\n\t\t\tNS = n;\n\t\t\t$('nastBanner').classList.toggle('skryte', !n.chybi.length);\n\t\t\t$('sFreeloEmail').value = n.freeloEmail;\n\t\t\t$('sFreeloKlic').value = ''; $('sFreeloKlic').placeholder = n.freeloKlic ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož API klíč';\n\t\t\tvar sab = n.sablony.length ? n.sablony : [{ id: n.freeloSablona, name: 'Šablona #' + n.freeloSablona }];\n\t\t\t$('sSablona').innerHTML = sab.map(function (x) { return '<option value=\"' + x.id + '\"' + (x.id == n.freeloSablona ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');\n\t\t\t$('sFakId').value = n.fakturoidId;\n\t\t\t$('sFakSecret').value = ''; $('sFakSecret').placeholder = n.fakturoidSecret ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož Client Secret';\n\t\t\t$('sFakSlug').value = n.fakturoidSlug;\n\t\t\t$('sTenant').value = n.tenant; $('sClient').value = n.client;\n\t\t\t$('sWeb').value = n.webUrl; $('sVzor').value = n.klientVzorUrl; $('sPodslozky').value = n.podslozky;\n\t\t\t$('sExcel').value = n.excel;\n\t\t\tvykresliMs(n.msPrihlasen);\n\t\t\tvar k = Object.keys(n.kratke || {});\n\t\t\t$('sKratke').innerHTML = k.length ? k.map(function (klic) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(/^\\d+$/.test(klic) ? 'IČO ' + klic : klic) + '</td><td><input class=\"pole\" data-klic=\"' + esc(klic) + '\" value=\"' + esc(n.kratke[klic]) + '\"></td></tr>';\n\t\t\t}).join('') : '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné – ukládají se při zakládání projektů.</td></tr>';\n\t\t}, function (e) { stav('freelo', e.chyba, false); });\n\t}\n\tfunction vykresliMs(prihlasen) {\n\t\t$('msStav').innerHTML = prihlasen\n\t\t\t? '<div><div class=\"jm\">Přihlášeno k Microsoft 365</div><div class=\"detail\">Přístup k SharePointu je aktivní.</div></div><span class=\"odkaz\" id=\"msOdhlasit\">Odhlásit</span>'\n\t\t\t: '<div><div class=\"jm\">Nepřihlášeno k Microsoft 365</div><div class=\"detail\">Bez přihlášení se nezaloží složka na SharePointu.</div></div><span class=\"odkaz\" id=\"msPrihlasit\">Přihlásit</span>';\n\t\tvar o = $('msOdhlasit'); if (o) o.onclick = function () { hub('msOdhlasit').then(function () { vykresliMs(false); }); };\n\t\tvar p = $('msPrihlasit'); if (p) p.onclick = prihlasMs;\n\t}\n\tfunction prihlasMs() {\n\t\tstav('microsoft', '');\n\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t.then(function () { return hub('msZacit'); })\n\t\t\t.then(function (r) {\n\t\t\t\t$('msKod').classList.remove('skryte'); $('msKodText').textContent = r.kod;\n\t\t\t\tvar konec = Date.now() + 15 * 60 * 1000;\n\t\t\t\t(function cekej() {\n\t\t\t\t\tsetTimeout(function () {\n\t\t\t\t\t\thub('msDokoncit', { device: r.device }).then(function (x) {\n\t\t\t\t\t\t\tif (x.hotovo) {\n\t\t\t\t\t\t\t\t$('msKod').classList.add('skryte'); vykresliMs(true);\n\t\t\t\t\t\t\t\tstav('microsoft', 'Přihlášeno. Ověřuji SharePoint…');\n\t\t\t\t\t\t\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t\t\t\t\t\t\t.then(function (t) { stav('microsoft', t, true); }, function (e) { stav('microsoft', e.chyba, false); });\n\t\t\t\t\t\t\t} else if (Date.now() < konec) cekej();\n\t\t\t\t\t\t\telse { $('msKod').classList.add('skryte'); stav('microsoft', 'Přihlášení vypršelo, zkus to znovu.', false); }\n\t\t\t\t\t\t}, function (e) { $('msKod').classList.add('skryte'); stav('microsoft', e.chyba, false); });\n\t\t\t\t\t}, (r.interval || 5) * 1000);\n\t\t\t\t})();\n\t\t\t}, function (e) { stav('microsoft', e.chyba, false); });\n\t}\n\tdocument.querySelectorAll('[data-uloz]').forEach(function (b) {\n\t\tb.addEventListener('click', function () {\n\t\t\tvar sekce = b.getAttribute('data-uloz'), d = { sekce: sekce };\n\t\t\tif (sekce === 'freelo') { d.email = $('sFreeloEmail').value; d.klic = $('sFreeloKlic').value; d.sablona = $('sSablona').value; }\n\t\t\tif (sekce === 'fakturoid') { d.clientId = $('sFakId').value; d.secret = $('sFakSecret').value; d.slug = $('sFakSlug').value; }\n\t\t\tif (sekce === 'microsoft') { d.tenant = $('sTenant').value; d.client = $('sClient').value; d.webUrl = $('sWeb').value; d.klientVzorUrl = $('sVzor').value; d.podslozky = $('sPodslozky').value; }\n\t\t\tif (sekce === 'excel') d.cesta = $('sExcel').value;\n\t\t\tif (sekce === 'kratke') {\n\t\t\t\td.mapa = {};\n\t\t\t\tdocument.querySelectorAll('#sKratke input[data-klic]').forEach(function (i) { if (i.value.trim()) d.mapa[i.getAttribute('data-klic')] = i.value.trim(); });\n\t\t\t}\n\t\t\tstav(sekce, 'Ukládám…');\n\t\t\tb.disabled = true;\n\t\t\thub('nastaveniUloz', d).then(function (t) {\n\t\t\t\tb.disabled = false; stav(sekce, t, true); nacteno = false; nactiNastaveni();\n\t\t\t}, function (e) { b.disabled = false; stav(sekce, e.chyba, false); });\n\t\t});\n\t});\n\n\t/* ── aktualizace ── */\n\tvar STITKY = { pridano: 'Přidáno', upraveno: 'Upraveno', opraveno: 'Opraveno' };\n\tfunction zkontrolujAktualizace() {\n\t\t$('aStav').textContent = 'Zjišťuji…'; $('aAktualizovat').classList.add('skryte');\n\t\thub('aktualizaceInfo').then(function (a) {\n\t\t\t$('aStav').textContent = a.nova ? 'Je k dispozici verze ' + a.nejnovejsi : 'Máš nejnovější verzi';\n\t\t\t$('aVerze').textContent = 'Nainstalovaná verze ' + a.verze;\n\t\t\t$('aAktualizovat').classList.toggle('skryte', !a.nova);\n\t\t\t$('aZmeny').innerHTML = a.historie.map(function (v) {\n\t\t\t\treturn '<h4>Verze ' + esc(v.verze) + ' <span style=\"color:var(--sede);font-weight:400\">· ' + esc(v.datum) + '</span></h4><ul>' +\n\t\t\t\t\t(v.zmeny || []).map(function (z) { return '<li><span class=\"pill ' + esc(z[0]) + '\">' + esc(STITKY[z[0]] || z[0]) + '</span>' + esc(z[1]) + '</li>'; }).join('') + '</ul>';\n\t\t\t}).join('');\n\t\t}, function (e) { $('aStav').textContent = 'Aktualizace nejde zjistit'; $('aVerze').textContent = e.chyba; });\n\t}\n\t$('aZkontrolovat').addEventListener('click', zkontrolujAktualizace);\n\t$('aAktualizovat').addEventListener('click', function () {\n\t\t$('aStav').textContent = 'Instaluji…'; $('aAktualizovat').disabled = true;\n\t\thub('aktualizovat').then(function () { }, function (e) { $('aAktualizovat').disabled = false; $('aStav').textContent = 'Aktualizace se nepovedla'; $('aVerze').textContent = e.chyba; });\n\t});\n\n\t/* ── načtení formuláře ── */\n\tfunction nactiFormular() {\n\t\t$('nacitani').classList.remove('skryte');\n\t\thub('init').then(function (d) {\n\t\t\tnacteno = true;\n\t\t\tS.klienti = d.klienti; S.kratke = d.kratke || {}; S.excelKlienti = d.excelKlienti || [];\n\t\t\tS.cislo = d.cislo; S.rok = d.rok; S.podslozky = d.podslozky || []; S.tym = d.tym || [];\n\t\t\tvykresliTym();\n\t\t\t$('cislo').textContent = d.cislo;\n\t\t\t$('verze').textContent = 'Verze ' + d.verze + ' · ' + d.klienti.length + ' klientů';\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\t$('nazev').focus();\n\t\t\tprekresli();\n\t\t}, function (e) {\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\tchyba('Nepodařilo se načíst data: ' + e.chyba);\n\t\t});\n\t}\n\n\tfunction resetFormular() {\n\t\tchyba('');\n\t\tS.klient = null; S.volbaSlozky = null; S.vybrani = []; vykresliTym();\n\t\t['nazev', 'hledat', 'kratky', 'budget'].forEach(function (i) { $(i).value = ''; });\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\t$('prubeh').classList.add('skryte'); $('slozkaKlienta').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte'); $('vybranyObal').classList.add('skryte'); $('novyKlient').classList.add('skryte');\n\t\t$('nadpis').textContent = 'Nový projekt';\n\t\tprekresli();\n\t}\n\n\t/* ── přehled ── */\n\tvar MESICE = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];\n\tfunction trend(el, ted, pred, popis) {\n\t\tvar e = $(el);\n\t\tif (!pred && !ted) { e.className = 'trend stejne'; e.textContent = popis; return; }\n\t\tvar rozdil = ted - pred, pct = pred ? Math.round(rozdil / pred * 100) : null;\n\t\te.className = 'trend ' + (rozdil > 0 ? 'nahoru' : rozdil < 0 ? 'dolu' : 'stejne');\n\t\te.textContent = (rozdil > 0 ? '▲ ' : rozdil < 0 ? '▼ ' : '= ') + (rozdil > 0 ? '+' : '') + rozdil + (pct !== null ? ' (' + (pct > 0 ? '+' : '') + pct + ' %)' : '') + ' ' + popis;\n\t}\n\t$('obnovit').addEventListener('click', function () { nactiPrehled(true); });\n\tfunction nactiPrehled(obnovit) {\n\t\t$('prehledStav').textContent = obnovit ? 'Načítám z Freela…' : 'Načítám…';\n\t\tvar h = new Date().getHours();\n\t\t$('pozdrav').textContent = h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer';\n\t\thub('prehled', { obnovit: !!obnovit }).then(function (p) {\n\t\t\t$('prehledStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('chybaPrehled').classList.remove('vid');\n\t\t\t$('kMesic').textContent = p.tentoMesic;\n\t\t\ttrend('tMesic', p.tentoMesic, p.minulyDoDne, 'oproti stejnému dni minulého měsíce');\n\t\t\t$('kRok').textContent = p.letos;\n\t\t\ttrend('tRok', p.letos, p.loniStejne, 'oproti loňsku ke stejnému dni');\n\t\t\t$('kZakazky').textContent = p.zakazkyLetos;\n\t\t\t$('tZakazky').className = 'trend stejne';\n\t\t\t$('tZakazky').textContent = 'loni celkem ' + p.zakazkyLoni;\n\t\t\tvar max = Math.max.apply(null, p.mesice.map(function (m) { return Math.max(m.pocet, m.loni); }).concat([1]));\n\t\t\t$('graf').innerHTML = p.mesice.map(function (m) {\n\t\t\t\tvar mes = MESICE[parseInt(m.klic.slice(5), 10) - 1];\n\t\t\t\treturn '<div class=\"sl\"><div class=\"dvojice\">' +\n\t\t\t\t\t'<div class=\"bar loni\" style=\"height:' + (m.loni / max * 100) + '%\" title=\"o rok dříve: ' + m.loni + '\"></div>' +\n\t\t\t\t\t'<div class=\"bar\" style=\"height:' + (m.pocet / max * 100) + '%\" title=\"' + m.pocet + '\"><span>' + (m.pocet || '') + '</span></div>' +\n\t\t\t\t\t'</div><div class=\"mes\">' + mes + '</div></div>';\n\t\t\t}).join('');\n\t\t\tvar maxK = p.topKlienti.length ? p.topKlienti[0][1] : 1;\n\t\t\t$('topKlienti').innerHTML = p.topKlienti.map(function (k) {\n\t\t\t\treturn '<tr><td>' + esc(k[0]) + '<div class=\"pruh\" style=\"width:' + (k[1] / maxK * 100) + '%\"></div></td><td class=\"pr\">' + k[1] + '</td></tr>';\n\t\t\t}).join('') || '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné zakázky.</td></tr>';\n\t\t\t$('posledni').innerHTML = p.posledni.map(function (z) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(z.cislo) + '</td><td>' + esc(z.nazev) + '<div style=\"color:var(--sede);font-size:12px\">' + esc(z.klient) + '</div></td></tr>';\n\t\t\t}).join('');\n\t\t}, function (e) {\n\t\t\t$('prehledStav').textContent = '';\n\t\t\tvar c = $('chybaPrehled'); c.textContent = 'Přehled se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\tsetTimeout(function () { hub('aktualizaceTicho').then(function (n) { $('mNova').classList.toggle('skryte', !n); }); }, 4000);\n\thub('info').then(function (i) {\n\t\t$('verze').textContent = 'Verze ' + i.verze;\n\t\tif (i.chybi.length) { ukaz('nastaveni'); nactiNastaveni(); return; }\n\t\tif (!i.msPrihlasen) {\n\t\t\tvar b = $('msBanner'); b.classList.remove('skryte');\n\t\t\t$('msBannerBtn').onclick = function () { ukaz('nastaveni'); nactiNastaveni(); };\n\t\t}\n\t\tnactiPrehled();\n\t}, function () { nactiPrehled(); });\n\n\t/* ── našeptávač klientů ── */\n\tvar nalezeno = [], aktivni = 0;\n\tfunction hledej(q) {\n\t\tvar n = norm(q).trim();\n\t\tif (!n) return [];\n\t\tvar cisla = n.replace(/\\s/g, '');\n\t\tvar slova = n.split(/\\s+/);\n\t\tvar out = [];\n\t\tS.klienti.forEach(function (k) {\n\t\t\tvar jm = norm(k.name), skore = -1;\n\t\t\tif (/^\\d+$/.test(cisla) && k.ico && k.ico.indexOf(cisla) >= 0) skore = k.ico.indexOf(cisla) === 0 ? 0 : 2;\n\t\t\telse if (slova.every(function (s) { return jm.indexOf(s) >= 0; })) skore = jm.indexOf(n) === 0 ? 0 : (jm.indexOf(' ' + slova[0]) >= 0 ? 1 : 2);\n\t\t\tif (skore >= 0) out.push({ k: k, s: skore });\n\t\t});\n\t\tout.sort(function (a, b) { return a.s - b.s || a.k.name.localeCompare(b.k.name, 'cs'); });\n\t\treturn out.slice(0, 20).map(function (x) { return x.k; });\n\t}\n\tfunction zvyrazni(text, q) {\n\t\tvar n = norm(q).trim(); if (!n) return esc(text);\n\t\tvar t = norm(text), i = t.indexOf(n);\n\t\tif (i < 0) return esc(text);\n\t\treturn esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + n.length)) + '</mark>' + esc(text.slice(i + n.length));\n\t}\n\tfunction vykresliNaseptavac() {\n\t\tvar q = $('hledat').value, box = $('naseptavac');\n\t\tif (!q.trim()) { box.classList.remove('otevreny'); return; }\n\t\tnalezeno = hledej(q);\n\t\tif (aktivni > nalezeno.length) aktivni = 0;\n\t\tvar h = '';\n\t\tif (!nalezeno.length) h += '<div class=\"prazdne\">Klient „' + esc(q) + '“ ve Fakturoidu není.</div>';\n\t\tnalezeno.forEach(function (k, i) {\n\t\t\th += '<div class=\"polozka' + (i === aktivni ? ' aktivni' : '') + '\" data-i=\"' + i + '\"><span class=\"jm\">' + zvyrazni(k.name, q) + '</span>' +\n\t\t\t\t(k.ico ? '<span class=\"ico\">' + zvyrazni(k.ico, q.replace(/\\s/g, '')) + '</span>' : '') + '</div>';\n\t\t});\n\t\th += '<div class=\"polozka nova' + (aktivni === nalezeno.length ? ' aktivni' : '') + '\" data-i=\"' + nalezeno.length + '\">＋ Založit nového klienta' + (q.trim() ? ' „' + esc(q.trim()) + '“' : '') + '</div>';\n\t\tbox.innerHTML = h;\n\t\tbox.classList.add('otevreny');\n\t\tvar a = box.querySelector('.aktivni'); if (a) a.scrollIntoView({ block: 'nearest' });\n\t}\n\t$('hledat').addEventListener('input', function () { aktivni = 0; vykresliNaseptavac(); });\n\t$('hledat').addEventListener('focus', vykresliNaseptavac);\n\t$('hledat').addEventListener('keydown', function (e) {\n\t\tvar max = nalezeno.length;\n\t\tif (e.key === 'ArrowDown') { aktivni = Math.min(max, aktivni + 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'ArrowUp') { aktivni = Math.max(0, aktivni - 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'Enter') { e.preventDefault(); zvol(aktivni); }\n\t\telse if (e.key === 'Escape') { $('naseptavac').classList.remove('otevreny'); }\n\t});\n\t$('naseptavac').addEventListener('mousedown', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\te.preventDefault(); zvol(parseInt(p.getAttribute('data-i'), 10));\n\t});\n\tdocument.addEventListener('mousedown', function (e) { if (!e.target.closest('#hledaniObal')) $('naseptavac').classList.remove('otevreny'); });\n\n\tfunction zvol(i) {\n\t\t$('naseptavac').classList.remove('otevreny');\n\t\tif (i >= nalezeno.length) { otevriNovehoKlienta($('hledat').value.trim()); return; }\n\t\tvyberKlienta(nalezeno[i]);\n\t}\n\n\tfunction navrhKratkeho(k) {\n\t\tvar klic = k.ico || k.name;\n\t\tif (S.kratke[klic]) return S.kratke[klic];\n\t\tvar navrh = bezPravniFormy(k.name);\n\t\tS.excelKlienti.forEach(function (x) { if (slug(x).toLowerCase() === slug(navrh).toLowerCase()) navrh = x; });\n\t\treturn navrh;\n\t}\n\tfunction vyberKlienta(k) {\n\t\tS.klient = k; S.volbaSlozky = null;\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('vybranyObal').classList.remove('skryte');\n\t\t$('vybranyJmeno').textContent = k.name;\n\t\t$('vybranyDetail').textContent = [k.ico ? 'IČO ' + k.ico : 'bez IČO', [k.street, [k.zip, k.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ');\n\t\t$('kratky').value = navrhKratkeho(k);\n\t\tprekresli();\n\t\t$('budget').focus();\n\t}\n\t$('zmenitKlienta').addEventListener('click', function () {\n\t\tS.klient = null;\n\t\t$('vybranyObal').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus(); $('hledat').select();\n\t\tprekresli();\n\t});\n\n\t/* ── nový klient ── */\n\tfunction otevriNovehoKlienta(dotaz) {\n\t\tchyba('');\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.remove('skryte');\n\t\t['nkIco', 'nkNazev', 'nkUlice', 'nkMesto', 'nkPsc', 'nkDic', 'nkEmail'].forEach(function (i) { $(i).value = ''; });\n\t\tvar cisla = (dotaz || '').replace(/\\s/g, '');\n\t\tif (/^\\d{6,8}$/.test(cisla)) { $('nkIco').value = cisla; nactiAres(); }\n\t\telse { $('nkNazev').value = dotaz || ''; $('nkIco').focus(); }\n\t}\n\tfunction nactiAres() {\n\t\tvar ico = $('nkIco').value.replace(/\\s/g, '');\n\t\tif (!/^\\d{1,8}$/.test(ico)) { chyba('IČO musí mít až 8 číslic.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkAres'); b.disabled = true; b.textContent = 'Načítám…';\n\t\thub('ares', { ico: ico }).then(function (k) {\n\t\t\tb.disabled = false; b.textContent = 'Načíst z ARES';\n\t\t\tif (k.existujici) { vyberKlienta(k.existujici); return; }\n\t\t\t$('nkIco').value = k.ico || ico; $('nkNazev').value = k.name || ''; $('nkUlice').value = k.street || '';\n\t\t\t$('nkMesto').value = k.city || ''; $('nkPsc').value = k.zip || ''; $('nkDic').value = k.dic || '';\n\t\t\t$('nkEmail').focus();\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Načíst z ARES'; chyba(e.chyba); $('nkNazev').focus(); });\n\t}\n\t$('nkAres').addEventListener('click', nactiAres);\n\t$('nkIco').addEventListener('keydown', function (e) { if (e.key === 'Enter') nactiAres(); });\n\t$('nkZrusit').addEventListener('click', function () {\n\t\tchyba('');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus();\n\t});\n\t$('nkUlozit').addEventListener('click', function () {\n\t\tvar k = { ico: $('nkIco').value.replace(/\\s/g, ''), name: $('nkNazev').value.trim(), street: $('nkUlice').value.trim(), city: $('nkMesto').value.trim(), zip: $('nkPsc').value.trim(), dic: $('nkDic').value.trim(), email: $('nkEmail').value.trim() };\n\t\tif (!k.name) { chyba('Vyplň oficiální název klienta.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkUlozit'); b.disabled = true; b.textContent = 'Ukládám…';\n\t\thub('novyKlient', k).then(function (novy) {\n\t\t\tb.disabled = false; b.textContent = 'Uložit do Fakturoidu';\n\t\t\tif (!S.klienti.some(function (x) { return x.id === novy.id; })) S.klienti.push(novy);\n\t\t\tvyberKlienta(novy);\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Uložit do Fakturoidu'; chyba(e.chyba); });\n\t});\n\n\t$('tym').addEventListener('click', function (e) {\n\t\tvar c = e.target.closest('.clovek'); if (!c) return;\n\t\tvar id = parseInt(c.getAttribute('data-id'), 10), i = S.vybrani.indexOf(id);\n\t\tif (i >= 0) S.vybrani.splice(i, 1); else S.vybrani.push(id);\n\t\tvykresliTym(); prekresli();\n\t});\n\n\t/* ── budget ── */\n\t$('budget').addEventListener('input', function () {\n\t\tvar c = this.value.replace(/\\D/g, '');\n\t\tthis.value = c ? Number(c).toLocaleString('cs-CZ') : '';\n\t\tprekresli();\n\t});\n\tfunction budget() { return parseInt($('budget').value.replace(/\\D/g, ''), 10) || 0; }\n\n\t/* ── náhled ── */\n\tfunction hodnoty() {\n\t\tvar kr = $('kratky').value.trim();\n\t\treturn {\n\t\t\tnazev: $('nazev').value.trim(), kratky: kr,\n\t\t\tfreelo: kr + ' / ' + $('nazev').value.trim() + ' / ' + S.cislo,\n\t\t\tslozka: S.cislo + '-' + slug(kr).toUpperCase() + '-' + slug($('nazev').value.trim()).toLowerCase(),\n\t\t\tcesta: skupina(kr) + ' / ' + (S.volbaSlozky ? S.volbaSlozky.nazev : slug(kr).toLowerCase()) + ' / podklady-maveb / ' + S.rok + ' /'\n\t\t};\n\t}\n\tfunction prekresli() {\n\t\tvar h = hodnoty(), pripraveno = h.nazev && S.klient && h.kratky;\n\t\t$('zalozit').disabled = !pripraveno;\n\t\t$('listaInfo').textContent = pripraveno ? 'Zkontroluj náhled a založ projekt.' : (!h.nazev ? 'Vyplň název zakázky.' : 'Vyber klienta.');\n\t\tvar x = function (v, z) { return v ? esc(v) : '<span style=\"color:var(--slaby)\">' + z + '</span>'; };\n\t\t$('nahled').innerHTML =\n\t\t\t'<dt>Tabulka · ' + esc(S.rok) + '</dt><dd>' + esc(S.cislo) + ' · ' + x(h.nazev, 'název zakázky') + ' · ' + x(h.kratky, 'klient') + '</dd>' +\n\t\t\t'<dt>Projekt ve Freelu</dt><dd>' + (h.nazev && h.kratky ? esc(h.freelo) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(budget() ? '<span class=\"stitek\">budget ' + budget().toLocaleString('cs-CZ') + ' Kč</span>' : '') +\n\t\t\t(S.vybrani.length ? '<br><span class=\"cesta\">+ ' + esc(S.tym.filter(function (c) { return S.vybrani.indexOf(c.id) >= 0; }).map(function (c) { return c.jmeno; }).join(', ')) + '</span>' : '') + '</dd>' +\n\t\t\t'<dt>Složka na SharePointu</dt><dd><span class=\"cesta\">' + (h.kratky ? esc(h.cesta) : '…') + '</span><br>' +\n\t\t\t(h.nazev && h.kratky ? esc(h.slozka) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(S.podslozky.length ? '<br><span class=\"cesta\">└ ' + esc(S.podslozky.join(', ')) + '</span>' : '') + '</dd>';\n\t}\n\t['nazev', 'kratky'].forEach(function (i) { $(i).addEventListener('input', function () { if (i === 'kratky') S.volbaSlozky = null; prekresli(); }); });\n\t$('nazev').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); (S.klient ? $('budget') : $('hledat')).focus(); } });\n\t$('budget').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('zalozit').disabled) $('zalozit').click(); });\n\n\t/* ── složka klienta ── */\n\tvar slozky = [];\n\tfunction ukazVyberSlozky(info) {\n\t\tslozky = info.slozky || [];\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('slozkaKlienta').classList.remove('skryte');\n\t\t$('skTitulek').textContent = 'Složku klienta „' + info.navrh + '“ jsem v knihovně ' + info.knihovna + ' nenašel';\n\t\t$('skText').textContent = 'Pokud je klient nový, založ mu složku. Pokud má složku pod jiným názvem, vyber ji ze seznamu.';\n\t\t$('skNova').textContent = '＋ Založit novou složku „' + info.navrh + '“';\n\t\t$('skNova').onclick = function () { S.volbaSlozky = { nazev: info.navrh, nova: true }; zpetKFormulari(); spust(); };\n\t\t$('skHledat').value = ''; vykresliSlozky();\n\t\t$('skHledat').focus();\n\t}\n\tfunction vykresliSlozky() {\n\t\tvar q = norm($('skHledat').value);\n\t\tvar h = '';\n\t\tslozky.filter(function (s) { return !q || norm(s).indexOf(q) >= 0; }).slice(0, 200).forEach(function (s) {\n\t\t\th += '<div class=\"polozka\" data-s=\"' + esc(s) + '\"><span class=\"jm\">' + esc(s) + '</span></div>';\n\t\t});\n\t\t$('skSeznam').innerHTML = h || '<div class=\"prazdne\">Nic nenalezeno.</div>';\n\t}\n\t$('skHledat').addEventListener('input', vykresliSlozky);\n\t$('skSeznam').addEventListener('click', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\tS.volbaSlozky = { nazev: p.getAttribute('data-s'), nova: false };\n\t\tzpetKFormulari(); spust();\n\t});\n\tfunction zpetKFormulari() {\n\t\t$('slozkaKlienta').classList.add('skryte');\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\tprekresli();\n\t}\n\t$('skZpet').addEventListener('click', zpetKFormulari);\n\n\t/* ── založení ── */\n\t$('zalozit').addEventListener('click', spust);\n\t$('zavrit').addEventListener('click', function () { resetFormular(); ukaz('prehled'); });\n\n\tfunction spust() {\n\t\tchyba('');\n\t\tvar h = hodnoty();\n\t\tif (!S.volbaSlozky) {\n\t\t\tvar b = $('zalozit'); b.disabled = true; b.textContent = 'Kontroluji SharePoint…';\n\t\t\thub('spKlient', { kratky: h.kratky }).then(function (info) {\n\t\t\t\tb.textContent = 'Založit projekt'; b.disabled = false;\n\t\t\t\tif (info.nalezeno) { S.volbaSlozky = { nazev: info.nazev, nova: false }; prekresli(); zalozit(); }\n\t\t\t\telse ukazVyberSlozky(info);\n\t\t\t}, function (e) { b.textContent = 'Založit projekt'; b.disabled = false; chyba('SharePoint: ' + e.chyba); });\n\t\t\treturn;\n\t\t}\n\t\tzalozit();\n\t}\n\n\tvar KROKY = [\n\t\t['excel', 'Číslo zakázky v tabulce'],\n\t\t['freelo', 'Projekt ve Freelu (šablona, budget, štítek Grafika)'],\n\t\t['sharepoint', 'Složka na SharePointu'],\n\t\t['pin', 'Odkaz na složku připnutý ve Freelu']\n\t];\n\tfunction krok(id, stav, pozn) {\n\t\tvar li = $('k-' + id);\n\t\tli.querySelector('.znak').className = 'znak ' + stav;\n\t\tli.querySelector('.znak').textContent = stav === 'ok' ? '✓' : stav === 'ne' ? '!' : stav === 'preskoceno' ? '–' : '';\n\t\tif (pozn !== undefined) li.querySelector('.pozn').innerHTML = pozn;\n\t}\n\n\tfunction zalozit() {\n\t\tvar h = hodnoty(), k = S.klient;\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('prubeh').classList.remove('skryte');\n\t\t$('nadpis').textContent = 'Zakládám projekt';\n\t\t$('kroky').innerHTML = KROKY.map(function (x) {\n\t\t\treturn '<li id=\"k-' + x[0] + '\"><span class=\"znak\"></span><div><div>' + esc(x[1]) + '</div><div class=\"pozn\"></div></div></li>';\n\t\t}).join('');\n\t\tvar V = { cislo: S.cislo, projektId: null, url: null, chyby: 0 };\n\n\t\tkrok('excel', 'bezi');\n\t\thub('excel', { nazev: h.nazev, kratky: h.kratky, klicKratky: k.ico || k.name }).then(function (r) {\n\t\t\tV.cislo = r.cislo; S.cislo = r.cislo; $('cislo').textContent = r.cislo;\n\t\t\th = hodnoty();\n\t\t\tkrok('excel', 'ok', esc(r.cislo) + ' · list ' + esc(S.rok));\n\t\t\tkrok('freelo', 'bezi');\n\t\t\treturn hub('freelo', { nazev: h.nazev, kratky: h.kratky, cislo: V.cislo, klient: k, budget: budget(), spolupracovnici: S.vybrani }).then(function (f) {\n\t\t\t\tV.projektId = f.projektId;\n\t\t\t\tV.chyby += f.chyby.length;\n\t\t\t\tkrok('freelo', f.chyby.length ? 'ne' : 'ok', esc(h.freelo) + '<br>' + f.kroky.map(esc).join(' · ') + (f.chyby.length ? '<br><b>' + f.chyby.map(esc).join('<br>') + '</b>' : ''));\n\t\t\t}, function (e) { V.chyby++; krok('freelo', 'ne', esc(e.chyba)); });\n\t\t}, function (e) {\n\t\t\tkrok('excel', 'ne', esc(e.chyba) + '<br>Projekt jsem proto nezakládal.');\n\t\t\t['freelo', 'sharepoint', 'pin'].forEach(function (x) { krok(x, 'preskoceno'); });\n\t\t\tthrow 'stop';\n\t\t}).then(function () {\n\t\t\tkrok('sharepoint', 'bezi');\n\t\t\treturn hub('sharepoint', { slozka: h.slozka, kratky: h.kratky, volba: S.volbaSlozky }).then(function (r) {\n\t\t\t\tV.url = r.url;\n\t\t\t\tkrok('sharepoint', 'ok', esc(h.cesta) + ' ' + esc(h.slozka));\n\t\t\t}, function (e) { V.chyby++; krok('sharepoint', 'ne', esc(e.chyba)); });\n\t\t}).then(function () {\n\t\t\tif (!V.url || !V.projektId) { krok('pin', 'preskoceno'); return; }\n\t\t\tkrok('pin', 'bezi');\n\t\t\treturn hub('pin', { projektId: V.projektId, url: V.url }).then(function () { krok('pin', 'ok'); },\n\t\t\t\tfunction (e) { V.chyby++; krok('pin', 'ne', esc(e.chyba)); });\n\t\t}).then(function () { hotovo(V); }, function (e) { if (e !== 'stop') chyba(String(e && e.chyba || e)); hotovo(V); });\n\t}\n\n\tfunction hotovo(V) {\n\t\t$('nadpis').textContent = V.chyby ? 'Hotovo, ale něco se nepovedlo' : 'Projekt ' + V.cislo + ' je založený';\n\t\tvar t = $('vysledekTlacitka'), h = '';\n\t\tif (V.projektId) h += '<button class=\"tlacitko\" id=\"otFreelo\">Otevřít ve Freelu</button>';\n\t\tif (V.url) h += '<button class=\"tlacitko\" id=\"otSlozka\">Otevřít složku</button>';\n\t\th += '<button class=\"tlacitko\" id=\"dalsi\">Založit další</button><button class=\"tlacitko hlavni\" id=\"konec\">Hotovo</button>';\n\t\tt.innerHTML = h;\n\t\tif (V.projektId) $('otFreelo').onclick = function () { hub('otevri', { url: 'https://app.freelo.io/project/' + V.projektId }); };\n\t\tif (V.url) $('otSlozka').onclick = function () { hub('otevri', { url: V.url }); };\n\t\t$('dalsi').onclick = function () { resetFormular(); nactiFormular(); };\n\t\t$('konec').onclick = function () { resetFormular(); nacteno = false; ukaz('prehled'); nactiPrehled(); };\n\t}\n})();\n</script>\n</body>\n</html>\n";

	function obsluhaNovehoProjektu(akce, d, stav) {
		var rok4 = String(new Date().getFullYear()), rok2 = rok4.slice(2), predchozi = String(parseInt(rok4, 10) - 1);

		if (akce === 'init') {
			var data = xlsxCti([rok4, predchozi]);
			var dalsi = dalsiCislo(data[rok4], rok2);
			var vExcelu = {};
			Object.keys(data).forEach(function (r) {
				var sl = sloupce(data[r]);
				data[r].radky.slice(1).forEach(function (x) { var k = String(x[sl.klient] || '').trim(); if (k) vExcelu[k] = 1; });
			});
			var tym = TYM_CACHE || [];
			if (!TYM_CACHE) try {
				var ja = freelo('GET', '/users/me');
				var mojeId = ja && ja.user && ja.user.id;
				var sab = freelo('GET', '/project/' + N.freeloSablona);
				tym = (sab.workers || []).filter(function (w) {
					return w.id !== mojeId && w.id !== (N.freeloMajitel || VYCHOZI_MAJITEL);
				}).map(function (w) { return { id: w.id, jmeno: w.fullname }; });
				TYM_CACHE = tym; MOJE_ID = mojeId;
			} catch (e) { log('tým: ' + e.message); }
			return {
				verze: verze(), rok: rok4, cislo: dalsi.cislo, klienti: klientiZFakturoidu(), tym: tym,
				kratke: N.kratkeNazvy || {}, excelKlienti: Object.keys(vExcelu), podslozky: podslozky()
			};
		}
		if (akce === 'ares') {
			var ico = ('0000000' + String(d.ico)).slice(-8);
			var ex = (fakturoid('/accounts/' + N.fakturoid.slug + '/subjects/search.json?query=' + ico) || [])
				.filter(function (x) { return String(x.registration_no || '') === ico; })[0];
			if (ex) return { existujici: zkratKlienta(ex) };
			return aresKlient(ico);
		}
		if (akce === 'novyKlient') {
			var telo = { name: d.name, type: 'customer', country: 'CZ' };
			if (d.ico) telo.registration_no = ('0000000' + d.ico).slice(-8);
			if (d.dic) telo.vat_no = d.dic;
			if (d.street) telo.street = d.street;
			if (d.city) telo.city = d.city;
			if (d.zip) telo.zip = d.zip;
			if (d.email) telo.email = d.email;
			var novy = zkratKlienta(fakturoidPost('/accounts/' + N.fakturoid.slug + '/subjects.json', telo));
			try {
				var c = JSON.parse(cti(DIR + '/klienti.json') || 'null');
				if (c && c.klienti) { c.klienti.push(novy); zapis(DIR + '/klienti.json', JSON.stringify(c)); }
			} catch (e) { }
			return novy;
		}
		if (akce === 'spKlient') return infoSlozkyKlienta(d.kratky);
		if (akce === 'excel') {
			var cerstve = dalsiCislo(excelCti([rok4])[rok4], rok2);
			excelZapis(rok4, cerstve.radek, d.nazev, cerstve.cislo, d.kratky);
			N.kratkeNazvy = N.kratkeNazvy || {};
			N.kratkeNazvy[d.klicKratky] = d.kratky;
			ulozNastaveni();
			return { cislo: cerstve.cislo };
		}
		if (akce === 'freelo') {
			var v = { kroky: [], chyby: [] };
			var sablona = freelo('GET', '/project/' + N.freeloSablona);
			var lide = [];
			if (!MOJE_ID) { var ja2 = freelo('GET', '/users/me'); MOJE_ID = ja2 && ja2.user && ja2.user.id; }
			if (MOJE_ID) lide.push(MOJE_ID);
			(d.spolupracovnici || []).forEach(function (id) { if (lide.indexOf(id) < 0) lide.push(id); });
			var tp = { name: d.kratky + ' / ' + d.nazev + ' / ' + d.cislo, currency_iso: 'CZK' };
			if (lide.length) tp.users_ids = lide;
			// projekt patří majiteli šablony (firemní tarif), ne osobnímu účtu toho, kdo ho zakládá
			tp.project_owner_id = N.freeloMajitel || VYCHOZI_MAJITEL || (sablona.owner && sablona.owner.id);
			var p;
			try {
				p = freelo('POST', '/project/create-from-template/' + N.freeloSablona, tp);
			} catch (e) {
				log('create-from-template ' + e.kod + ': ' + JSON.stringify(e.data));
				if (e.kod === 402) throw new Error('Freelo odmítlo projekt založit – tarif majitele projektu nedovoluje další projekt (402). ' + e.message);
				throw e;
			}
			v.projektId = p.id;
			v.kroky.push('projekt ze šablony');
			// klient se ve Freelu záměrně nepřiřazuje – hlavní evidence klientů je Fakturoid (párování přes číslo zakázky a IČO)
			if (d.budget) {
				try {
					freelo('POST', '/project/' + p.id + '/budget', { is_recurrent: false, budget: String(d.budget * 100) });
					v.kroky.push('budget ' + kc(d.budget));
				} catch (e) { v.chyby.push('Budget projektu: ' + e.message); }
				// stejný budget i do to-do listu „Plán projektu“
				try {
					var detail = freelo('GET', '/project/' + p.id);
					var plan = (detail.tasklists || []).filter(function (t) { return /^pl[aá]n projektu/i.test(String(t.name).trim()); })[0];
					if (!plan) throw new Error('to-do list „Plán projektu“ v projektu není');
					freelo('POST', '/tasklist/' + plan.id + '/edit', { budget: String(d.budget * 100) });
					v.kroky.push('budget v „' + plan.name + '“');
				} catch (e) { v.chyby.push('Budget v Plánu projektu: ' + e.message); }
			}
			// štítek projektu Grafika
			try {
				v.kroky.push(stitekProjektu(p.id, STITEK_PROJEKTU));
			} catch (e) { v.chyby.push('Štítek ' + STITEK_PROJEKTU + ': ' + e.message); }
			return v;
		}
		if (akce === 'sharepoint') return { url: zalozSlozkuProjektu(d.slozka, d.kratky, rok4, d.volba) };
		if (akce === 'pin') {
			freelo('POST', '/project/' + d.projektId + '/pinned-items', { link: d.url, title: 'Složka projektu na SharePointu' });
			return true;
		}
		if (akce === 'otevri') { app.openLocation(d.url); return true; }
		throw new Error('Neznámá akce: ' + akce);
	}

	var STITEK_PROJEKTU = 'Grafika';
	var TYM_CACHE = null, MOJE_ID = null;

	// Zajistí, že projekt má štítek (existující štítek použije, jinak ho založí).
	function stitekProjektu(projektId, nazev) {
		var r = freelo('GET', '/project-labels/find-available');
		var vse = r.labels || (r.data && r.data.labels) || [];
		var stitek = vse.filter(function (l) { return String(l.name || '').trim().toLowerCase() === nazev.toLowerCase(); })[0];
		// používají se veřejné štítky kapitána – nový štítek nezakládáme, aby nevznikaly duplicity
		if (!stitek || !stitek.id) throw new Error('veřejný štítek „' + nazev + '“ jsem mezi dostupnými štítky nenašel');
		freelo('POST', '/project-labels/add-to-project/' + projektId, { id: stitek.id });
		return 'štítek ' + nazev;
	}

	/* ── Poptávky (projekt Mavebáci / Poptávky služeb ve Freelu, plní je plugin z webu) ── */

	var POPTAVKY_PROJEKT = 105836;
	var STAVY_POPTAVEK = ['Poptávky', 'Zpracováváme', 'Odesláno', 'Vyhráno', 'Ztraceno'];
	var POPTAVKY_LISTY = null;

	function poptavkyListy() {
		if (POPTAVKY_LISTY) return POPTAVKY_LISTY;
		var p = freelo('GET', '/project/' + (N.poptavkyProjekt || POPTAVKY_PROJEKT));
		var mapa = {};
		(p.tasklists || []).forEach(function (t) { mapa[String(t.name).trim()] = t.id; });
		POPTAVKY_LISTY = STAVY_POPTAVEK.filter(function (n) { return mapa[n]; }).map(function (n) { return { id: mapa[n], nazev: n }; });
		return POPTAVKY_LISTY;
	}

	function poleUlohy(u, cast) {
		var f = (u.custom_fields || []).filter(function (c) { return bezDiakritiky(c.name || '').toLowerCase().indexOf(cast) >= 0; })[0];
		return f && f.value ? String(f.value) : '';
	}

	function poptavky(strana) {
		var d = freelo('GET', '/all-tasks?projects_ids[]=' + (N.poptavkyProjekt || POPTAVKY_PROJEKT) + '&order_by=date_add&order=desc&p=' + (strana || 0));
		var ulohy = (d.data && d.data.tasks) || [];
		var naStranu = d.per_page || 100;
		return {
			stavy: poptavkyListy(),
			dalsi: ulohy.length >= naStranu || (d.total && ((strana || 0) + 1) * naStranu < d.total),
			ulohy: ulohy.filter(function (u) { return !u.parent_task_id; }).map(function (u) {
				return {
					id: u.id, nazev: u.name, datum: String(u.date_add || '').slice(0, 10),
					termin: u.due_date ? String(u.due_date).slice(0, 10) : '', terminDo: u.due_date_end ? String(u.due_date_end).slice(0, 10) : '',
					stav: (u.tasklist && u.tasklist.name) || '', stavId: u.tasklist && u.tasklist.id,
					resitel: (u.worker && (u.worker.name || u.worker.fullname)) || '',
					stitky: (u.labels || []).map(function (l) { return l.name; }),
					email: poleUlohy(u, 'mail'), telefon: poleUlohy(u, 'telefon'),
					komentare: u.count_comments || 0,
					hotovo: !!(u.state && u.state.state === 'finished'),
					web: /^(SMART c[ií]l|Zpr[aá]va z webu|Popt[aá]vka:)/i.test(String(u.name || ''))
				};
			})
		};
	}

	function poptavkaDetail(id) {
		var d = freelo('GET', '/task/' + id + '/description');
		var c = d.content || (d.data && d.data.content) || d.description || '';
		return { html: String(c) };
	}

	/* ── Přehled (dashboard) ── */

	function projektyFreelo() {
		var mapa = {};
		['/all-projects', '/archived-projects'].forEach(function (cesta) {
			try {
				freeloStrankovane(cesta, 'projects').forEach(function (p) { if (p && p.id) mapa[p.id] = p; });
			} catch (e) { log('přehled ' + cesta + ': ' + e.message); }
		});
		return Object.keys(mapa).map(function (i) { return mapa[i]; }).filter(function (p) {
			var st = p.state && (p.state.state || p.state);
			return st !== 'template' && p.date_add;
		});
	}

	// projekty z Freela jsou v mezipaměti (načítání všech stránek trvá); obnovují se po hodině nebo tlačítkem Obnovit
	function projektyFreeloCache(obnovit) {
		var cesta = DIR + '/projekty.json';
		var c = null;
		try { c = JSON.parse(cti(cesta) || 'null'); } catch (e) { }
		if (!obnovit && c && c.cas && Date.now() - c.cas < 3600 * 1000) return c.projekty;
		var projekty = projektyFreelo().map(function (p) { return { id: p.id, name: p.name, date_add: p.date_add }; });
		zapis(cesta, JSON.stringify({ cas: Date.now(), projekty: projekty }));
		return projekty;
	}

	function prehled(obnovit) {
		var ted = new Date();
		var rok = ted.getFullYear(), mes = ted.getMonth();
		var rok4 = String(rok), predchozi = String(rok - 1);
		var klic = function (d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); };
		var projekty = projektyFreeloCache(obnovit).map(function (p) {
			return { id: p.id, name: p.name, datum: String(p.date_add).slice(0, 10), mesic: String(p.date_add).slice(0, 7) };
		});
		var podleMesice = {};
		projekty.forEach(function (p) { podleMesice[p.mesic] = (podleMesice[p.mesic] || 0) + 1; });
		var mesice = [];
		for (var i = 11; i >= 0; i--) {
			var d = new Date(rok, mes - i, 1), l = new Date(rok - 1, mes - i, 1);
			mesice.push({ klic: klic(d), pocet: podleMesice[klic(d)] || 0, loni: podleMesice[klic(l)] || 0 });
		}
		var den = ted.getDate();
		var vObdobi = function (r, doMesice, doDne) {
			return projekty.filter(function (p) {
				var y = parseInt(p.datum.slice(0, 4), 10), m = parseInt(p.datum.slice(5, 7), 10) - 1, dd = parseInt(p.datum.slice(8, 10), 10);
				return y === r && (m < doMesice || (m === doMesice && dd <= doDne));
			}).length;
		};
		var tentoMesic = podleMesice[klic(ted)] || 0;
		var minuly = new Date(rok, mes - 1, 1);
		var minulyDoDne = projekty.filter(function (p) {
			return p.mesic === klic(minuly) && parseInt(p.datum.slice(8, 10), 10) <= den;
		}).length;

		// zakázky z tabulky (čísla zakázek a klienti)
		var data = {};
		try { data = xlsxCti([rok4, predchozi]); } catch (e) { log('přehled tabulka: ' + e.message); }
		var pocetZakazek = function (list) {
			if (!list) return 0;
			var sl = sloupce(list);
			return list.radky.filter(function (r) { return /^\d+-\d{2}$/.test(String(r[sl.cislo] || '').trim()); }).length;
		};
		var klienti = {};
		if (data[rok4]) {
			var sl = sloupce(data[rok4]);
			data[rok4].radky.slice(1).forEach(function (r) {
				var k = String(r[sl.klient] || '').trim();
				if (k && /^\d+-\d{2}$/.test(String(r[sl.cislo] || '').trim())) klienti[k] = (klienti[k] || 0) + 1;
			});
		}
		var top = Object.keys(klienti).map(function (k) { return [k, klienti[k]]; })
			.sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
		var posledni = (data[rok4] ? data[rok4].radky.slice(1) : []).filter(function (r) {
			return /^\d+-\d{2}$/.test(String(r[sloupce(data[rok4]).cislo] || '').trim());
		}).slice(-8).reverse().map(function (r) {
			var s2 = sloupce(data[rok4]);
			return { cislo: r[s2.cislo], nazev: r[s2.nazev], klient: r[s2.klient] };
		});

		return {
			rok: rok, mesice: mesice,
			tentoMesic: tentoMesic, minulyDoDne: minulyDoDne, minulyCelkem: podleMesice[klic(minuly)] || 0,
			letos: vObdobi(rok, mes, den), loniStejne: vObdobi(rok - 1, mes, den),
			zakazkyLetos: pocetZakazek(data[rok4]), zakazkyLoni: pocetZakazek(data[predchozi]),
			topKlienti: top, posledni: posledni
		};
	}

	/* ── Nastavení v aplikaci ── */

	function verze() {
		try { return JSON.parse(cti(DIR + '/manifest.json')).verze; } catch (e) { return ctx.verze; }
	}

	function msPrihlasen() {
		if (!N.ms || !N.ms.client || !klicCti('microsoft')) return false;
		try { microsoft(); return true; } catch (e) { return false; }
	}

	function nastaveniNacti() {
		var sablony = [];
		try {
			var t = freelo('GET', '/template-projects');
			sablony = (Array.isArray(t) ? t : ((t.data && (t.data.projects || t.data)) || t.projects || []))
				.map(function (p) { return { id: p.id, name: p.name }; });
		} catch (e) { }
		return {
			freeloEmail: N.freeloEmail || '', freeloKlic: !!klicCti('freelo'),
			freeloSablona: N.freeloSablona || VYCHOZI_SABLONA, sablony: sablony,
			fakturoidId: (N.fakturoid && N.fakturoid.clientId) || '', fakturoidSecret: !!klicCti('fakturoid'),
			fakturoidSlug: (N.fakturoid && N.fakturoid.slug) || '',
			tenant: (N.ms && N.ms.tenant) || '', client: (N.ms && N.ms.client) || '', msPrihlasen: msPrihlasen(),
			webUrl: (N.sp && N.sp.webUrl) || '', klientVzorUrl: (N.sp && N.sp.klientVzorUrl) || '',
			podslozky: (N.sp && N.sp.podslozky) || 'Náhledy, Výstup',
			excel: N.excel || VYCHOZI_EXCEL, kratke: N.kratkeNazvy || {}, chybi: chybi()
		};
	}

	function ulozSekci(sekce, d) {
		if (sekce === 'freelo') {
			N.freeloEmail = String(d.email || '').trim();
			if (d.klic) klicUloz('freelo', String(d.klic).trim());
			if (d.sablona) N.freeloSablona = parseInt(d.sablona, 10);
			ulozNastaveni();
			var ja = freelo('GET', '/users/me');
			return 'Freelo je připojené' + (ja && ja.user && ja.user.fullname ? ' – ' + ja.user.fullname : '') + '.';
		}
		if (sekce === 'fakturoid') {
			N.fakturoid = N.fakturoid || {};
			N.fakturoid.clientId = String(d.clientId || '').trim();
			if (d.secret) klicUloz('fakturoid', String(d.secret).trim());
			fakturoidToken = null;
			fakturoidPrihlas();
			var ja = http('GET', FAKTUROID + '/user.json', { headers: ['Authorization: Bearer ' + fakturoidToken] });
			var ucty = (ja.data && ja.data.accounts) || [];
			if (d.slug) N.fakturoid.slug = String(d.slug).trim();
			else if (ucty.length) N.fakturoid.slug = ucty[0].slug;
			ulozNastaveni();
			try { zapis(DIR + '/klienti.json', ''); } catch (e) { }
			return 'Fakturoid je připojený (účet ' + N.fakturoid.slug + ').';
		}
		if (sekce === 'microsoft') {
			N.ms = N.ms || {}; N.sp = N.sp || {};
			var tenant = String(d.tenant || '').trim(), client = String(d.client || '').trim();
			if (tenant !== N.ms.tenant || client !== N.ms.client) { msToken = null; }
			N.ms.tenant = tenant; N.ms.client = client;
			if (d.webUrl !== N.sp.webUrl) { N.sp.webUrl = String(d.webUrl || '').trim(); delete N.sp.web; }
			if ((d.klientVzorUrl || '') !== (N.sp.klientVzorUrl || '')) { N.sp.klientVzorUrl = String(d.klientVzorUrl || '').trim(); delete N.sp.klientVzor; }
			N.sp.podslozky = String(d.podslozky || 'Náhledy, Výstup');
			ulozNastaveni();
			if (!msPrihlasen()) return 'Uloženo. Teď se přihlas k Microsoft 365 tlačítkem Přihlásit.';
			N.sp.web = najdiWeb(N.sp.webUrl);
			if (N.sp.klientVzorUrl) N.sp.klientVzor = najdiSlozku(N.sp.klientVzorUrl);
			ulozNastaveni();
			return 'SharePoint je připojený: ' + N.sp.web.nazev + (N.sp.klientVzor ? ', vzor klienta ' + N.sp.klientVzor.nazev : '') + '.';
		}
		if (sekce === 'excel') {
			var c = String(d.cesta || '').trim();
			try { sh('test -f ' + q(c)); } catch (e) { throw new Error('Soubor neexistuje: ' + c); }
			N.excel = c; ulozNastaveni();
			return 'Tabulka uložena.';
		}
		if (sekce === 'kratke') {
			N.kratkeNazvy = d.mapa || {}; ulozNastaveni();
			return 'Krátké názvy uloženy.';
		}
		throw new Error('Neznámá sekce ' + sekce);
	}

	/* ── Aktualizace v aplikaci ── */

	var GH_API = 'https://api.github.com/repos/marekkotrous/agentura-maveb-hub/contents/';
	function ghStahni(cesta, kam) {
		sh('/usr/bin/curl -fsSL --max-time 30 -H "Accept: application/vnd.github.raw" -o ' + q(kam) + ' ' + q(GH_API + cesta + '?ref=main&t=' + Date.now()));
	}
	function porovnejVerze(a, b) {
		var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
		for (var i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
		return 0;
	}
	function aktualizaceInfo() {
		ghStahni('manifest.json', DIR + '/manifest.novy.json');
		var m = JSON.parse(cti(DIR + '/manifest.novy.json'));
		var moje = verze();
		return { verze: moje, nejnovejsi: m.verze, nova: porovnejVerze(m.verze, moje) > 0, historie: (m.historie || []).slice(0, 30) };
	}
	function aktualizovat() {
		var m = JSON.parse(cti(DIR + '/manifest.novy.json'));
		ghStahni(m.soubor, DIR + '/hub.novy.js');
		var h = sh('/usr/bin/shasum -a 256 ' + q(DIR + '/hub.novy.js')).split(' ')[0];
		if (m.sha256 && h !== m.sha256) throw new Error('Stažená aktualizace nesouhlasí s kontrolním součtem. Zkus to za chvíli znovu.');
		sh('mv -f ' + q(DIR + '/hub.novy.js') + ' ' + q(DIR + '/hub.js') + ' && cp -f ' + q(DIR + '/manifest.novy.json') + ' ' + q(DIR + '/manifest.json'));
		return m.verze;
	}

	function obsluhaAplikace(akce, d, stav) {
		if (akce === 'prehled') return prehled(!!d.obnovit);
		if (akce === 'poptavky') return poptavky(d.strana || 0);
		if (akce === 'poptavkaDetail') return poptavkaDetail(d.id);
		if (akce === 'poptavkaPresun') {
			freelo('POST', '/task/' + d.id + '/move/' + d.tasklistId, {});
			return true;
		}
		if (akce === 'info') return { verze: verze(), email: N.freeloEmail || '', chybi: chybi(), msPrihlasen: msPrihlasen() };
		if (akce === 'nastaveniNacti') return nastaveniNacti();
		if (akce === 'nastaveniUloz') return ulozSekci(d.sekce, d);
		if (akce === 'msZacit') return msZacit();
		if (akce === 'msDokoncit') return msDokoncit(d.device);
		if (akce === 'msOdhlasit') {
			try { sh('/usr/bin/security delete-generic-password -s ' + q(SLUZBA) + ' -a microsoft'); } catch (e) { }
			msToken = null; return true;
		}
		if (akce === 'aktualizaceInfo') return aktualizaceInfo();
		if (akce === 'aktualizaceTicho') { try { return aktualizaceInfo().nova; } catch (e) { return false; } }
		if (akce === 'aktualizovat') {
			var v = aktualizovat();
			stav.restart = true; stav.zavreno = true; stav.win.close;
			return v;
		}
		return obsluhaNovehoProjektu(akce, d, stav);
	}

	/* ── Ikona aplikace (černá s okem maveb) ── */

	var IKONA_PNG = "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evToQU1NjVsCywAgYtFi7dKli8WLo3uQkl2Upim4X/jCF0ilUi1ecKP/d5cuXcoikMgAIB21E044wfZ1I4hWh6txC+6pp55aVk/ha9euHSeccIIvkAwAqvwP2BNOOIHWrVt7QhphkxgfF0ujL1A944wzyur7at26dTEA2O2RAUAVXbi6dOninGYjbBPbr18/jjnmGM9jI12buVyOIAjo379/WWxRXbpmxikzGQBEXFZZe1vT0Qepnj17ctppp3lCGvkRvH379i2bYhu9R6L3jGQAUEUXrq5duxoAOPqFgK1atWLIkCEAJJNJT0ojdFUGDhxI586dy6arEr1HoveMHQAZAFTRMpmMJ6GRCsPQoUMNU40YTqPzWW7rKnzPyACgWIh2WdORi0b8o0aN4rjjjiObzTo65Og6KslkktGjR5flSNv3jAwAioXjjjvOUWsjLVrr2bMnw4cP99kAR9n+D8OQfv368ZWvfKW40RJl1OmJ3jOSAUDEYTtgNc55nDBhgmGqEdr/48ePp6ampiyvT98zMgBIov40wMSJE+nSpYvTAEdRXFu3bs0VV1zhQjsZACRVxsg1m83StWtXvvGNb5TFveuVGqIuuOAC+vbtSy6X8xzKACCpctrX1157LalUylYxhz/HHoYhP/zhD12XIgOAp0DNdc+1Gudc5nI5Bg0axMUXX1xWC9gq5dwNHjyYsWPHlvW58z0jA4BiYefOnc61NoFJkyYVn2InDrl7cvPNN5ft4r/oe4zeM5IBQBVt06ZNnoQmGslefPHF5HI5uwCHcM6y2SyDBw9m/PjxZX/OfM/IAKBYSKVSngSaZj777/7u72jbtq0PCDqEkXUikeD222+viK6J7xkZABSL7Ws3bNjgFEATdQH69u3LX//1X7uanYOv/M9ms1x11VWMGjWqrEf/0Xskes84vSMDgCrap59+agBowhAwadIkBgwYQDabNQQcYAfF7t27c8cdd5R9QY3eI9F7RjIAqKI7ABs3biSdThefd67GfX78cccdx913300ymSQIAoNWvdF/GIb8/d//Pd27dy/rTkk0jZNOp9m4caMdABkAVPkBYNu2bezdu9cT0oTt7WHDhnHLLbcUH3Kj/Dx6JpPh+9//PldccUXFnJu9e/eybds2A4AMAKp827ZtY8eOHZ6IJl7hfsstt3DxxReTyWSqfhFZMpkkk8kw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kM1mvT1QjXq7Xzab5ZprruEPf/iDi/5kAJDKsRPw+9//np/85CfF9qwhQEdb/JPJJD/5yU/4/e9/78hfsZKMyV0MbYC/LHzFuwCo2nnaVCrFwoUL2bVrF2PGjCkGgCDwktDh7zyZTCaZNGkSv/71r73dVFFtyQL/BGwsuRPNAGAAULksDJw3bx67du3iwgsvJJfLFW8blA5n5D9p0qTivf6O/GUAMACoQvZonzdvHp9++iljxoyps3+A9Hm3lyYSCW666Sbuuusui79iGwBcAyDivGHLXXfdxQ033FDsAnjbljhI9yi6Rm644QaLv3ARoFThIeCee+7he9/7Hnv37iWRSPiBrgavlUQiwd69e/ne977HPffcY/GXAUCKw90BjzzyCOPHj2fz5s1+sKvBoLh582bGjx/PI4884mp/GQAkYrRPwKxZsxg1ahQrVqzwXm7VuTZWrFjBqFGjmDVrlteGDABSHEd5S5cuZdSoUcybN684ynOvAKpysV/UHZo3bx6jRo1i6dKldodkAJDiHAJWr17NmDFjeOCBB4pPD3RxIFW12A8gmUzywAMPMGbMGFavXm3xlwFAqobFXrt27eL73/8+P//5z4sPevHDv3pe/1wux89//nO+//3vs2vXLl9/GQCkarrdK5FIcOeddzJ69Gg++OCD4gjQKQFi2/JPJpN88MEHjB49mjvvvJNEIuHtoTIASNW629vs2bMZMWIE06ZNI5lMEgSBo8GYjfqDICCZTDJt2jRGjBjB7NmzfV6EDACeArkuIMnatWu55JJLmDRpErt27bIbELNR/65du5g0aRKXXHIJa9eudb5fMgBIn80LJxIJpkyZQm1tLQsWLLAbEJNR/4IFC6itrWXKlCnF19nXVDIASEB+XUA0JbBo0SJGjhzJbbfdxr59++wGVOiof9++fdx2222MHDmSRYsWFVv+zvdLxObBDACdgE2FhzLkCl89PI7oSCaTxV+ff/754Zw5c8JIOp0OVZ5KX5s5c+aE559/foOvqYfHER5RbdkL9I3DINoOgMSB28fz58+ntraWG264gY8++ohUKlUcZap8Xq8wDEmlUnz00UfccMMN1NbWMn/+fKdxJDsAHh5H3g0IgiAEwp49e4b33ntvcZSZzWbDbDbr0LuF1D//9957b9izZ88QCIMgcNTvYQfAAODh0bjTAsOGDQufeeYZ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";

	function nastavIkonu() {
		if (!IKONA_PNG) return;
		try {
			var data = $.NSData.alloc.initWithBase64EncodedStringOptions(IKONA_PNG, 0);
			var obr = $.NSImage.alloc.initWithData(data);
			$.NSApp.applicationIconImage = obr; // ikona v Docku za běhu
			var cesta = $.NSBundle.mainBundle.bundlePath.js;
			if (/\.app$/.test(cesta) && N.ikonaVerze !== 2) {
				// trvalá ikona aplikace ve Finderu a v Docku
				$.NSWorkspace.sharedWorkspace.setIconForFileOptions(obr, cesta, 0);
				N.ikonaVerze = 2; ulozNastaveni();
			}
		} catch (e) { log('ikona: ' + e); }
	}

	/* ── Spuštění ── */

	if (!N.excel) N.excel = VYCHOZI_EXCEL;
	if (!N.freeloSablona) N.freeloSablona = VYCHOZI_SABLONA;
	ObjC.import('AppKit');
	nastavIkonu();
	if (!UI_APLIKACE) throw new Error('Chybí rozhraní aplikace. Spusť aplikaci znovu, stáhne se aktualizace.');
	var vysledek = okno(UI_APLIKACE, NAZEV, 1240, 840, obsluhaAplikace);
	return vysledek && vysledek.restart ? 'restart' : undefined;
}
