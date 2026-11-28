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

	var UI_APLIKACE = "<!DOCTYPE html>\n<html lang=\"cs\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n/* Material Symbols Rounded (Google, Apache 2.0) – podmnožina použitých ikon, vložená přímo, funguje i offline */\n@font-face { font-family: 'Material Symbols Rounded'; font-style: normal; font-weight: 400 600; font-display: block; src: url(data:font/woff2;base64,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) format('woff2'); }\n:root {\n\tcolor-scheme: light dark;\n\t--bg: #f4f3ef; --karta: #fff; --text: #16161a; --sede: #6d6d75; --linka: #e4e2dc;\n\t--panel: #ebe9e2; --pole: #fff; --hover: rgba(0,0,0,.05); --mekke: #fafaf7; --tl-hover: #f7f7f4;\n\t--hl-bg: #16161a; --hl-fg: #fff; --hl-hover: #000; --vyber: #eef7fd; --vyber-text: #0b6fa3; --mark: #fff1c2;\n\t--loni: #d9d6ce; --av: #e4e2dc; --neutral: #d8d6cf; --slaby: #aaa; --text2: #333;\n\t--chyba-bg: #fdecea; --chyba-fg: #a5251c; --chyba-linka: #f6c9c4;\n\t--banner-bg: #fff7dd; --banner-linka: #f3dfa0; --banner-fg: #7a5a00;\n\t--ok-bg: #e2f6ea; --ok-fg: #137a3c; --pill: #eee; --pill-fg: #555; --stin: rgba(0,0,0,.12);\n\t--zluta: #ffc21a; --modra: #1aa3e8; --cervena: #ee4036; --zelena: #22b45e; --fokus: #1aa3e8;\n}\n@media (prefers-color-scheme: dark) {\n\t:root {\n\t\t--bg: #1d1c1a; --karta: #272624; --text: #ecebe7; --sede: #9d9b95; --linka: #3a3935;\n\t\t--panel: #171615; --pole: #201f1d; --hover: rgba(255,255,255,.06); --mekke: #23221f; --tl-hover: #2f2e2b;\n\t\t--hl-bg: #ecebe7; --hl-fg: #1a1918; --hl-hover: #fff; --vyber: #1d3443; --vyber-text: #7cc6f0; --mark: #5a4710;\n\t\t--loni: #4a4843; --av: #3a3935; --neutral: #4a4843; --slaby: #6c6a65; --text2: #cfcdc8;\n\t\t--chyba-bg: #3a1f1c; --chyba-fg: #ffb4aa; --chyba-linka: #5c2c27;\n\t\t--banner-bg: #352c18; --banner-linka: #574722; --banner-fg: #f1d48d;\n\t\t--ok-bg: #17331f; --ok-fg: #7fdc9e; --pill: #33322f; --pill-fg: #c9c7c2; --stin: rgba(0,0,0,.45);\n\t}\n\t.nav.aktivni { box-shadow: none; }\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; height: 100%; }\nbody {\n\tfont: 14px/1.45 -apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Helvetica Neue\", sans-serif;\n\tcolor: var(--text); background: var(--bg); -webkit-user-select: none; user-select: none;\n}\ninput, textarea { -webkit-user-select: text; user-select: text; }\n.appka { min-height: 100vh; }\naside { position: fixed; left: 0; top: 0; bottom: 0; width: 248px; padding-top: 52px !important; background: var(--panel); border-right: 1px solid var(--linka); display: flex; flex-direction: column; padding: 18px 12px 14px; z-index: 20; }\n.znacka { display: flex; align-items: center; gap: 10px; padding: 4px 10px 18px; font-weight: 700; font-size: 15px; }\n.nav { white-space: nowrap; display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 9px; cursor: pointer; color: var(--text); font-weight: 500; }\n.nav:hover { background: var(--hover); }\n.nav.aktivni { background: var(--karta); box-shadow: 0 1px 2px rgba(0,0,0,.06); }\n.ms { font-family: 'Material Symbols Rounded'; font-weight: normal; font-style: normal; font-size: 20px; line-height: 1; letter-spacing: normal; text-transform: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; white-space: nowrap; direction: ltr; -webkit-font-smoothing: antialiased; font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 20; flex: none; }\n.nav .ms { color: var(--sede); }\n.nav.aktivni .ms { color: var(--text); font-variation-settings: 'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni .ms { font-variation-settings: 'FILL' 0, 'wght' 600, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; background: var(--hl-bg); color: var(--hl-fg); font-weight: 600; cursor: pointer; margin-bottom: 14px; }\n.akce-hlavni:hover { background: var(--hl-hover); }\n.skupina { font-size: 11px; font-weight: 600; color: var(--sede); text-transform: uppercase; letter-spacing: .06em; padding: 14px 10px 6px; }\n.dole { margin-top: auto; border-top: 1px solid var(--linka); padding-top: 10px; }\n.dole .verze-mala { font-size: 11px; color: var(--sede); padding: 6px 10px 0; }\nmain { margin-left: 248px; position: relative; min-height: 100vh; padding-top: 52px; }\n.horni { position: fixed; top: 0; left: 248px; right: 0; height: 52px; display: flex; align-items: center; padding: 0 24px; background: var(--bg); border-bottom: 1px solid var(--linka); z-index: 15; font-size: 14px; color: var(--sede); }\n.horni b { color: var(--text); font-weight: 600; }\n.horni .lomitko { margin: 0 10px; opacity: .5; }\n.obal { max-width: 1080px !important; }\n#vNovy .obal, #vNastaveni .obal, #vAktualizace .obal { max-width: 820px !important; }\n.obal { padding: 26px 32px 100px; max-width: 820px; margin: 0 auto; }\n.mrizka { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 14px; }\n.kpi .hodnota { font-size: 30px; font-weight: 700; letter-spacing: -.02em; margin: 4px 0 2px; }\n.kpi .popisek { color: var(--sede); font-size: 12px; }\n.trend { font-size: 12px; font-weight: 600; }\n.trend.nahoru { color: var(--zelena); } .trend.dolu { color: var(--cervena); } .trend.stejne { color: var(--sede); }\n.graf { display: flex; align-items: flex-end; gap: 10px; height: 170px; padding-top: 10px; }\n.graf .sl { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; justify-content: flex-end; }\n.graf .dvojice { display: flex; align-items: flex-end; gap: 3px; width: 100%; justify-content: center; flex: 1; }\n.graf .bar { width: 42%; border-radius: 5px 5px 2px 2px; background: var(--modra); min-height: 2px; position: relative; }\n.graf .bar.loni { background: var(--loni); }\n.graf .bar span { position: absolute; top: -17px; left: 50%; transform: translateX(-50%); font-size: 11px; color: var(--sede); }\n.graf .mes { font-size: 11px; color: var(--sede); }\n.legenda { display: flex; gap: 14px; font-size: 12px; color: var(--sede); }\n.legenda i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }\n.dva { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }\n.tabulka { width: 100%; border-collapse: collapse; font-size: 13px; }\n.tabulka td { padding: 7px 0; border-bottom: 1px solid var(--linka); }\n.tabulka tr:last-child td { border-bottom: 0; }\n.tabulka td.pr { text-align: right; color: var(--sede); font-variant-numeric: tabular-nums; }\n.tabulka .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: var(--sede); padding-right: 10px; white-space: nowrap; }\n.pruh { height: 6px; border-radius: 3px; background: var(--zluta); margin-top: 4px; }\n.lide { display: flex; flex-wrap: wrap; gap: 8px; }\n.clovek { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--linka); border-radius: 999px; cursor: pointer; background: var(--pole); }\n.clovek .av { width: 24px; height: 24px; border-radius: 50%; background: var(--av); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; }\n.clovek.zvoleny { border-color: var(--hl-bg); background: var(--hl-bg); color: var(--hl-fg); }\n.clovek.zvoleny .av { background: var(--hl-fg); color: var(--hl-bg); }\n.banner { background: var(--banner-bg); border: 1px solid var(--banner-linka); color: var(--banner-fg); padding: 12px 14px; border-radius: 12px; margin-bottom: 14px; display: flex; align-items: center; gap: 12px; }\n.banner .tlacitko { margin-left: auto; padding: 8px 14px; }\n.stav { font-size: 12px; margin-top: 10px; min-height: 16px; }\n.stav.ok { color: var(--zelena); } .stav.ne { color: var(--chyba-fg); }\n.kod { font: 700 26px ui-monospace, Menlo, monospace; letter-spacing: .12em; background: var(--pole); border: 1px dashed var(--linka); border-radius: 10px; padding: 10px 16px; display: inline-block; -webkit-user-select: text; user-select: text; }\n.zmeny h4 { margin: 14px 0 6px; font-size: 13px; }\n.zmeny ul { margin: 0; padding-left: 18px; color: var(--text2); font-size: 13px; }\n.zmeny li { margin: 3px 0; }\n.pill { display: inline-block; font-size: 11px; padding: 2px 7px; border-radius: 20px; background: var(--pill); color: var(--pill-fg); margin-right: 6px; }\n.pill.pridano { background: var(--ok-bg); color: var(--ok-fg); } .pill.upraveno { background: var(--vyber); color: var(--vyber-text); } .pill.opraveno { background: var(--chyba-bg); color: var(--chyba-fg); }\nselect.pole { -webkit-appearance: none; appearance: none; }\n.filtry { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }\n.chip { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--linka); background: var(--pole); cursor: pointer; font-size: 13px; font-weight: 500; }\n.chip.aktivni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.chip .n { opacity: .6; margin-left: 4px; font-variant-numeric: tabular-nums; }\n.seznam { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; overflow: hidden; }\n.pr-radek { display: grid; grid-template-columns: 70px 1fr 150px 150px 32px; gap: 12px; align-items: center; padding: 11px 16px; border-bottom: 1px solid var(--linka); cursor: pointer; }\n.pr-radek:hover { background: var(--mekke); }\n.pr-radek:last-child { border-bottom: 0; }\n.pr-datum { font: 12px ui-monospace, Menlo, monospace; color: var(--sede); }\n.pr-nazev { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.pr-kontakt { color: var(--sede); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.pr-resitel { color: var(--sede); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.stav-sel { font: 600 12px inherit; font-family: inherit; border: 0; border-radius: 999px; padding: 5px 10px; cursor: pointer; -webkit-appearance: none; appearance: none; width: 100%; text-align: center; }\n.st-Poptavky { background: var(--vyber); color: var(--vyber-text); }\n.st-Zpracovavame { background: var(--banner-bg); color: var(--banner-fg); }\n.st-Odeslano { background: #efe7fb; color: #6b3fb5; }\n.st-Vyhrano { background: var(--ok-bg); color: var(--ok-fg); }\n.st-Ztraceno { background: var(--pill); color: var(--pill-fg); }\n@media (prefers-color-scheme: dark) { .st-Odeslano { background: #2d2340; color: #c7a8f5; } }\n.pr-detail { padding: 4px 16px 16px 98px; border-bottom: 1px solid var(--linka); background: var(--mekke); font-size: 13px; }\n.pr-detail .popis-ulohy { max-height: 320px; overflow: auto; -webkit-user-select: text; user-select: text; line-height: 1.55; }\n.pr-detail .popis-ulohy p { margin: 0 0 6px; }\n.ikona-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; color: var(--sede); }\n.ikona-btn:hover { background: var(--hover); color: var(--text); }\n.web-stitek { display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; padding: 1px 6px; border-radius: 4px; background: var(--zluta); color: #3a2a00; margin-left: 6px; vertical-align: 1px; }\nh2 { font-size: 22px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\nheader { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }\n.oci { display: grid; grid-template-columns: 9px 9px; gap: 3px; }\n.oci i { width: 9px; height: 9px; border-radius: 50%; display: block; }\nh1 { font-size: 20px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\n.verze { color: var(--sede); font-size: 12px; margin-left: auto; }\n.cislo { font: 600 13px/1 ui-monospace, \"SF Mono\", Menlo, monospace; background: var(--hl-bg); color: var(--hl-fg); padding: 7px 10px; border-radius: 8px; }\n.karta { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; margin-bottom: 14px; }\nlabel.popis { display: block; font-weight: 600; margin: 0 0 6px; }\n.napoveda { color: var(--sede); font-size: 12px; margin-top: 5px; }\n.pole { width: 100%; font: inherit; padding: 10px 12px; border: 1px solid var(--linka); border-radius: 10px; background: var(--pole); color: var(--text); outline: none; transition: border-color .12s, box-shadow .12s; }\n.pole:focus { border-color: var(--fokus); box-shadow: 0 0 0 3px rgba(26,163,232,.18); }\n.radek { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n.radek3 { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 12px; }\n.mezera { height: 14px; }\n.hledani { position: relative; }\n.hledani .pole { padding-left: 34px; }\n.lupa { position: absolute; left: 12px; top: 11px; width: 14px; height: 14px; border: 2px solid var(--sede); border-radius: 50%; }\n.lupa:after { content: \"\"; position: absolute; width: 2px; height: 6px; background: var(--sede); right: -4px; bottom: -6px; transform: rotate(-45deg); }\n.naseptavac { position: absolute; left: 0; right: 0; top: calc(100% + 6px); background: var(--karta); border: 1px solid var(--linka); border-radius: 12px; box-shadow: 0 12px 32px var(--stin); overflow: hidden; z-index: 10; max-height: 420px; overflow-y: auto; display: none; }\n.naseptavac.otevreny { display: block; }\n.polozka { display: flex; align-items: baseline; gap: 10px; padding: 9px 14px; cursor: pointer; }\n.polozka .jm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.polozka .ico { color: var(--sede); font: 12px ui-monospace, Menlo, monospace; }\n.polozka.aktivni { background: var(--vyber); }\n.polozka mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 1px; }\n.polozka.nova { border-top: 1px solid var(--linka); color: var(--modra); font-weight: 600; }\n.prazdne { padding: 12px 14px; color: var(--sede); }\n.vybrany { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--linka); border-radius: 10px; background: var(--mekke); }\n.vybrany .jm { font-weight: 600; }\n.vybrany .detail { color: var(--sede); font-size: 12px; }\n.odkaz { color: var(--modra); cursor: pointer; font-weight: 500; margin-left: auto; white-space: nowrap; }\n.tlacitko { font: 600 14px/1 inherit; font-family: inherit; padding: 11px 18px; border-radius: 10px; border: 1px solid var(--linka); background: var(--pole); color: var(--text); cursor: pointer; }\n.tlacitko:hover { background: var(--tl-hover); }\n.tlacitko.hlavni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.tlacitko.hlavni:hover { background: var(--hl-hover); }\n.tlacitko:disabled { opacity: .35; cursor: default; }\n.tlacitka { display: flex; gap: 10px; justify-content: flex-end; margin-top: 14px; }\n.nahled { font-size: 13px; }\n.nahled dt { color: var(--sede); font-size: 12px; margin-top: 10px; }\n.nahled dt:first-child { margin-top: 0; }\n.nahled dd { margin: 2px 0 0; font-family: ui-monospace, \"SF Mono\", Menlo, monospace; font-size: 12.5px; word-break: break-all; }\n.nahled dd .cesta { color: var(--sede); }\n.lista { position: sticky; bottom: 0; background: var(--bg); border-top: 1px solid var(--linka); padding: 14px 26px; display: flex; align-items: center; gap: 12px; }\n.lista .info { color: var(--sede); font-size: 12px; flex: 1; }\n.chyba { background: var(--chyba-bg); color: var(--chyba-fg); border: 1px solid var(--chyba-linka); padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; display: none; white-space: pre-wrap; -webkit-user-select: text; user-select: text; }\n.chyba.vid { display: block; }\n.nacitani { position: fixed; top: 52px; bottom: 0; right: 0; left: 248px; background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; color: var(--sede); z-index: 50; }\n.oko { --v: 64px; width: var(--v); height: var(--v); border-radius: 50%; background: #000; position: relative; flex: none; }\n.oko::before { content: \"\"; position: absolute; inset: 13.2%; border-radius: 50%; background: #fff; }\n.oko i { position: absolute; left: 50%; top: 50%; width: 31.3%; height: 31.3%; margin: -15.65% 0 0 -15.65%; border-radius: 50%; background: #000; animation: zornice 1.1s linear infinite; }\n@keyframes zornice { from { transform: rotate(0deg) translateX(calc(var(--v) * .17)); } to { transform: rotate(360deg) translateX(calc(var(--v) * .17)); } }\n@media (prefers-color-scheme: dark) { .oko { background: #fff; } .oko::before { background: #000; } .oko i { background: #fff; } }\n.oci-anim { display: flex; gap: 8px; }\n.oci-anim i { width: 14px; height: 14px; border-radius: 50%; animation: skok 1s infinite ease-in-out; }\n.oci-anim i:nth-child(2) { animation-delay: .12s; } .oci-anim i:nth-child(3) { animation-delay: .24s; } .oci-anim i:nth-child(4) { animation-delay: .36s; }\n@keyframes skok { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }\n.skryte { display: none !important; }\n.kroky { list-style: none; padding: 0; margin: 0; }\n.kroky li { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--linka); }\n.kroky li:last-child { border-bottom: 0; }\n.znak { width: 22px; height: 22px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #fff; background: var(--neutral); }\n.znak.bezi { background: transparent; border: 2px solid var(--modra); border-right-color: transparent; animation: toc .8s linear infinite; }\n.znak.ok { background: var(--zelena); } .znak.ne { background: var(--cervena); } .znak.preskoceno { background: var(--slaby); }\n@keyframes toc { to { transform: rotate(360deg); } }\n.kroky .pozn { color: var(--sede); font-size: 12px; -webkit-user-select: text; user-select: text; }\n.seznam-slozek { max-height: 220px; overflow-y: auto; border: 1px solid var(--linka); border-radius: 10px; margin-top: 10px; }\n.seznam-slozek .polozka { padding: 7px 12px; }\n.stitek { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 20px; background: var(--vyber); color: var(--vyber-text); margin-left: 6px; }\n</style>\n</head>\n<body>\n<div class=\"appka\">\n<aside>\n\t<div class=\"znacka\" style=\"display:none\"><div class=\"oci\"><i style=\"background:var(--zluta)\"></i><i style=\"background:var(--modra)\"></i><i style=\"background:var(--cervena)\"></i><i style=\"background:var(--zelena)\"></i></div>Eyes Hub</div>\n\t<div class=\"akce-hlavni\" id=\"mNovy\"><span class=\"ms\">&#xe145;</span>Založit nový projekt</div>\n\t<div class=\"skupina\">Přehled</div>\n\t<div class=\"nav aktivni\" id=\"mPrehled\"><span class=\"ms\">&#xe66b;</span>Dashboard</div>\n\t<div class=\"nav\" id=\"mPoptavky\"><span class=\"ms\">&#xe156;</span>Poptávky<span class=\"stitek skryte\" id=\"mPoptavkyPocet\" style=\"margin-left:auto\"></span></div>\n\t<div class=\"dole\">\n\t\t<div class=\"nav\" id=\"mNastaveni\"><span class=\"ms\">&#xe8b8;</span>Nastavení</div>\n\t\t<div class=\"nav\" id=\"mAktualizace\"><span class=\"ms\">&#xe8d7;</span>Centrum aktualizací<span class=\"stitek skryte\" id=\"mNova\" style=\"margin-left:auto;white-space:nowrap\">nová</span></div>\n\t\t<div class=\"verze-mala\" id=\"verze\"></div>\n\t</div>\n</aside>\n<div class=\"horni\"><span>Eyes Hub</span><span class=\"lomitko\">/</span><b id=\"drobek\">Dashboard</b></div>\n<main id=\"hlavni\">\n<section id=\"vPrehled\">\n\t<div class=\"obal\">\n\t\t<header><h2 id=\"pozdrav\">Přehled</h2><span class=\"verze\" id=\"prehledStav\"></span><button class=\"tlacitko\" id=\"obnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"chybaPrehled\"></div>\n\t\t<div class=\"banner skryte\" id=\"msBanner\">Nejsi přihlášený k Microsoft 365 – bez toho se nezaloží složka na SharePointu.<button class=\"tlacitko\" id=\"msBannerBtn\">Přihlásit</button></div>\n\t\t<div class=\"mrizka\">\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty tento měsíc</div><div class=\"hodnota\" id=\"kMesic\">–</div><div class=\"trend\" id=\"tMesic\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty letos</div><div class=\"hodnota\" id=\"kRok\">–</div><div class=\"trend\" id=\"tRok\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Čísla zakázek letos</div><div class=\"hodnota\" id=\"kZakazky\">–</div><div class=\"trend\" id=\"tZakazky\"></div></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;margin-bottom:6px\">\n\t\t\t\t<label class=\"popis\" style=\"margin:0\">Nové projekty ve Freelu po měsících</label>\n\t\t\t\t<div class=\"legenda\" style=\"margin-left:auto\"><span><i style=\"background:var(--modra)\"></i>posledních 12 měsíců</span><span><i style=\"background:var(--loni)\"></i>o rok dříve</span></div>\n\t\t\t</div>\n\t\t\t<div class=\"graf\" id=\"graf\"></div>\n\t\t</div>\n\t\t<div class=\"dva\">\n\t\t\t<div class=\"karta\"><label class=\"popis\">Nejčastější klienti letos</label><table class=\"tabulka\" id=\"topKlienti\"></table></div>\n\t\t\t<div class=\"karta\"><label class=\"popis\">Poslední zakázky</label><table class=\"tabulka\" id=\"posledni\"></table></div>\n\t\t</div>\n\t</div>\n</section>\n<section id=\"vNovy\" class=\"skryte\">\n<div class=\"nacitani skryte\" id=\"nacitani\">\n\t<div class=\"oko\"><i></i></div>\n\t<div id=\"nacitaniText\">Načítám číslo projektu a klienty…</div>\n</div>\n\n<div class=\"obal\">\n\t<header>\n\t\t<div class=\"oko\" style=\"--v:26px\"><i style=\"animation:none;transform:translate(22%,-18%)\"></i></div>\n\t\t<h1 id=\"nadpis\">Nový projekt</h1>\n\t\t<span class=\"cislo\" id=\"cislo\">—</span>\n\t</header>\n\n\t<div class=\"chyba\" id=\"chyba\"></div>\n\n\t<!-- FORMULÁŘ -->\n\t<section id=\"formular\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"nazev\">Název zakázky</label>\n\t\t\t<input class=\"pole\" id=\"nazev\" placeholder=\"např. Stánek PIXLIP Thermia\" autocomplete=\"off\">\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"hledat\">Klient</label>\n\t\t\t<div id=\"hledaniObal\" class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"hledat\" placeholder=\"Hledej podle názvu nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t\t<div class=\"naseptavac\" id=\"naseptavac\"></div>\n\t\t\t</div>\n\t\t\t<div id=\"vybranyObal\" class=\"skryte\">\n\t\t\t\t<div class=\"vybrany\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<div class=\"jm\" id=\"vybranyJmeno\"></div>\n\t\t\t\t\t\t<div class=\"detail\" id=\"vybranyDetail\"></div>\n\t\t\t\t\t</div>\n\t\t\t\t\t<span class=\"odkaz\" id=\"zmenitKlienta\">Změnit</span>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"kratky\">Krátký název klienta</label>\n\t\t\t\t<input class=\"pole\" id=\"kratky\" autocomplete=\"off\">\n\t\t\t\t<div class=\"napoveda\">Použije se v tabulce, v názvu projektu ve Freelu a na SharePointu.</div>\n\t\t\t</div>\n\n\t\t\t<!-- nový klient -->\n\t\t\t<div id=\"novyKlient\" class=\"skryte\">\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<label class=\"popis\" for=\"nkIco\">IČO</label>\n\t\t\t\t\t\t<input class=\"pole\" id=\"nkIco\" placeholder=\"8 číslic\" autocomplete=\"off\" inputmode=\"numeric\">\n\t\t\t\t\t</div>\n\t\t\t\t\t<div style=\"display:flex;align-items:flex-end\">\n\t\t\t\t\t\t<button class=\"tlacitko\" id=\"nkAres\">Načíst z ARES</button>\n\t\t\t\t\t</div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"nkNazev\">Oficiální název</label>\n\t\t\t\t<input class=\"pole\" id=\"nkNazev\" autocomplete=\"off\">\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek3\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkUlice\">Ulice</label><input class=\"pole\" id=\"nkUlice\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkMesto\">Město</label><input class=\"pole\" id=\"nkMesto\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkPsc\">PSČ</label><input class=\"pole\" id=\"nkPsc\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkDic\">DIČ</label><input class=\"pole\" id=\"nkDic\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkEmail\">E-mail pro faktury</label><input class=\"pole\" id=\"nkEmail\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"tlacitka\">\n\t\t\t\t\t<button class=\"tlacitko\" id=\"nkZrusit\">Zpět</button>\n\t\t\t\t\t<button class=\"tlacitko hlavni\" id=\"nkUlozit\">Uložit do Fakturoidu</button>\n\t\t\t\t</div>\n\t\t\t</div>\n\t\t</div>\n\n\t\t<div class=\"karta\" id=\"tymKarta\">\n\t\t\t<label class=\"popis\">Spolupracovníci z Creative Lab</label>\n\t\t\t<div class=\"lide\" id=\"tym\"></div>\n\t\t\t<div class=\"napoveda\">Vybraní lidé se přidají do projektu ve Freelu. Ty a kapitán jste v projektu vždy.</div>\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"budget\">Budget <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<div style=\"position:relative\">\n\t\t\t\t<input class=\"pole\" id=\"budget\" placeholder=\"0\" autocomplete=\"off\" inputmode=\"numeric\" style=\"padding-right:44px\">\n\t\t\t\t<span style=\"position:absolute;right:14px;top:10px;color:var(--sede)\">Kč</span>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">Bez DPH. Čerpá se podle natrackovaných hodin a sazby v projektu.</div>\n\t\t</div>\n\n\t\t<div class=\"karta nahled\">\n\t\t\t<label class=\"popis\">Co se založí</label>\n\t\t\t<dl id=\"nahled\"></dl>\n\t\t</div>\n\t</section>\n\n\t<!-- SLOŽKA KLIENTA NENALEZENA -->\n\t<section id=\"slozkaKlienta\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" id=\"skTitulek\"></label>\n\t\t\t<div class=\"napoveda\" id=\"skText\" style=\"margin:0 0 12px\"></div>\n\t\t\t<button class=\"tlacitko hlavni\" id=\"skNova\"></button>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"skHledat\" placeholder=\"…nebo vyber existující složku\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t</div>\n\t\t\t<div class=\"seznam-slozek\" id=\"skSeznam\"></div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko\" id=\"skZpet\">Zpět k formuláři</button></div>\n\t\t</div>\n\t</section>\n\n\t<!-- PRŮBĚH -->\n\t<section id=\"prubeh\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<ul class=\"kroky\" id=\"kroky\"></ul>\n\t\t</div>\n\t\t<div class=\"tlacitka\" id=\"vysledekTlacitka\"></div>\n\t</section>\n</div>\n\n<div class=\"lista\" id=\"lista\">\n\t<div class=\"info\" id=\"listaInfo\">Vyplň název zakázky a vyber klienta.</div>\n\t<button class=\"tlacitko\" id=\"zavrit\">Zrušit</button>\n\t<button class=\"tlacitko hlavni\" id=\"zalozit\" disabled>Založit projekt</button>\n</div>\n\n</section>\n<section id=\"vPoptavky\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Poptávky</h2><span class=\"verze\" id=\"popStav\"></span><button class=\"tlacitko\" id=\"popObnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"popChyba\"></div>\n\t\t<div class=\"filtry\" id=\"popFiltry\"></div>\n\t\t<div class=\"hledani\" style=\"margin-bottom:12px\"><span class=\"lupa\"></span><input class=\"pole\" id=\"popHledat\" placeholder=\"Hledat v poptávkách…\" autocomplete=\"off\" spellcheck=\"false\"></div>\n\t\t<div class=\"seznam\" id=\"popSeznam\"></div>\n\t\t<div class=\"tlacitka\" style=\"justify-content:center\"><button class=\"tlacitko skryte\" id=\"popDalsi\">Načíst starší</button></div>\n\t</div>\n</section>\n\n<section id=\"vNastaveni\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Nastavení</h2></header>\n\t\t<div class=\"banner skryte\" id=\"nastBanner\">Pro zakládání projektů ještě dokonči nastavení níže.</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Freelo</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloEmail\" style=\"font-weight:500\">Přihlašovací e-mail</label><input class=\"pole\" id=\"sFreeloEmail\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloKlic\" style=\"font-weight:500\">API klíč</label><input class=\"pole\" id=\"sFreeloKlic\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">API klíč najdeš ve Freelu v Nastavení profilu → API. Ukládá se do Klíčenky.</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sSablona\" style=\"font-weight:500\">Šablona nového projektu</label>\n\t\t\t<select class=\"pole\" id=\"sSablona\"></select>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"freelo\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-freelo\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Fakturoid</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFakId\" style=\"font-weight:500\">Client ID</label><input class=\"pole\" id=\"sFakId\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFakSecret\" style=\"font-weight:500\">Client Secret</label><input class=\"pole\" id=\"sFakSecret\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sFakSlug\" style=\"font-weight:500\">Účet <span style=\"font-weight:400;color:var(--sede)\">(z adresy app.fakturoid.cz/ÚČET, nech prázdné = automaticky)</span></label>\n\t\t\t<input class=\"pole\" id=\"sFakSlug\" autocomplete=\"off\">\n\t\t\t<div class=\"napoveda\">Ve Fakturoidu: Nastavení → Uživatelský účet → API v3.</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"fakturoid\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-fakturoid\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Microsoft 365 a SharePoint</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sTenant\" style=\"font-weight:500\">ID adresáře (tenanta)</label><input class=\"pole\" id=\"sTenant\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sClient\" style=\"font-weight:500\">ID aplikace (klienta)</label><input class=\"pole\" id=\"sClient\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sWeb\" style=\"font-weight:500\">Web Agentura maveb (s knihovnami A-F, G-L, M-R, S-Z)</label>\n\t\t\t<input class=\"pole\" id=\"sWeb\" autocomplete=\"off\" placeholder=\"https://maveb.sharepoint.com/sites/ma-maveb\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sVzor\" style=\"font-weight:500\">Vzorová složka nového klienta <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<input class=\"pole\" id=\"sVzor\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sPodslozky\" style=\"font-weight:500\">Podsložky každého projektu</label>\n\t\t\t<input class=\"pole\" id=\"sPodslozky\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div id=\"msStav\" class=\"vybrany\"></div>\n\t\t\t<div id=\"msKod\" class=\"skryte\" style=\"margin-top:12px\">\n\t\t\t\t<div class=\"napoveda\" style=\"margin-bottom:8px\">V prohlížeči se otevřela stránka Microsoftu. Vlož tam tento kód (už je ve schránce) a přihlas se účtem maveb:</div>\n\t\t\t\t<span class=\"kod\" id=\"msKodText\"></span>\n\t\t\t\t<div class=\"napoveda\" id=\"msCekam\" style=\"margin-top:8px\">Čekám na přihlášení…</div>\n\t\t\t</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"microsoft\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-microsoft\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"sExcel\">Tabulka s čísly projektů</label>\n\t\t\t<input class=\"pole\" id=\"sExcel\" autocomplete=\"off\">\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"excel\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-excel\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Krátké názvy klientů</label>\n\t\t\t<div class=\"napoveda\" style=\"margin:0 0 10px\">Jak klient vystupuje v tabulce, ve Freelu a na SharePointu. Smazáním názvu se aplikace příště zeptá znovu.</div>\n\t\t\t<table class=\"tabulka\" id=\"sKratke\"></table>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"kratke\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-kratke\"></div>\n\t\t</div>\n\t</div>\n</section>\n\n<section id=\"vAktualizace\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Centrum aktualizací</h2></header>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;gap:12px\">\n\t\t\t\t<div><div class=\"popis\" style=\"font-weight:600\" id=\"aStav\">Zjišťuji…</div><div class=\"napoveda\" id=\"aVerze\"></div></div>\n\t\t\t\t<button class=\"tlacitko\" id=\"aZkontrolovat\" style=\"margin-left:auto\">Zkontrolovat</button>\n\t\t\t\t<button class=\"tlacitko hlavni skryte\" id=\"aAktualizovat\">Aktualizovat</button>\n\t\t\t</div>\n\t\t</div>\n\t\t<div class=\"karta zmeny\"><label class=\"popis\">Historie změn</label><div id=\"aZmeny\"></div></div>\n\t</div>\n</section>\n</main>\n</div>\n\n<script>\n(function () {\n\t'use strict';\n\n\t/* ── most do aplikace ── */\n\tvar poradi = 0, cekajici = {};\n\twindow.__odpoved = function (o) {\n\t\tif (!o) return;\n\t\tvar c = cekajici[o.id]; delete cekajici[o.id];\n\t\tif (!c) return;\n\t\tif (o.ok) c.ok(o.data); else c.chyba(o);\n\t};\n\tfunction hub(akce, data) {\n\t\treturn new Promise(function (ok, chyba) {\n\t\t\tvar id = ++poradi;\n\t\t\tcekajici[id] = { ok: ok, chyba: chyba };\n\t\t\t// nech okno nejdřív překreslit (aplikace během práce stojí)\n\t\t\trequestAnimationFrame(function () { setTimeout(function () {\n\t\t\t\ttry {\n\t\t\t\t\twindow.webkit.messageHandlers.hub.postMessage(JSON.stringify({ id: id, akce: akce, data: data || {} }));\n\t\t\t\t} catch (e) { delete cekajici[id]; chyba({ chyba: 'Spojení s aplikací selhalo: ' + e }); }\n\t\t\t}, 30); });\n\t\t});\n\t}\n\n\tfunction $(id) { return document.getElementById(id); }\n\tfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n\tfunction norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }\n\tfunction slug(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }\n\tvar PRAVNI_FORMA = /[,\\s]+(spol\\.?\\s*s\\s*r\\.?\\s*o\\.?|s\\.?\\s*r\\.?\\s*o\\.?|a\\.\\s*s\\.?|as|k\\.\\s*s\\.?|v\\.\\s*o\\.\\s*s\\.?|z\\.\\s*s\\.?|z\\.\\s*ú\\.?|o\\.\\s*p\\.\\s*s\\.?|s\\.\\s*p\\.?|se|gmbh|ltd\\.?|inc\\.?|llc)\\s*$/i;\n\tfunction bezPravniFormy(n) {\n\t\tvar t = String(n).trim();\n\t\tfor (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();\n\t\treturn t.replace(/[,\\s]+$/, '') || String(n).trim();\n\t}\n\tvar SKUPINY = [['A-F', 'ABCDEF'], ['G-L', 'GHIJKL'], ['M-R', 'MNOPQR'], ['S-Z', 'STUVWXYZ']];\n\tfunction skupina(k) {\n\t\tvar p = norm(k).trim().charAt(0).toUpperCase();\n\t\tfor (var i = 0; i < SKUPINY.length; i++) if (SKUPINY[i][1].indexOf(p) >= 0) return SKUPINY[i][0];\n\t\treturn 'A-F';\n\t}\n\tfunction chyba(text) { var e = $('chyba'); e.textContent = text || ''; e.classList.toggle('vid', !!text); if (text) window.scrollTo(0, 0); }\n\n\tvar S = { klienti: [], kratke: {}, excelKlienti: [], cislo: '', rok: '', podslozky: [], klient: null, volbaSlozky: null, tym: [], vybrani: [] };\n\tfunction vykresliTym() {\n\t\t$('tymKarta').classList.toggle('skryte', !S.tym.length);\n\t\t$('tym').innerHTML = S.tym.map(function (c) {\n\t\t\tvar ini = c.jmeno.split(/\\s+/).map(function (x) { return x.charAt(0); }).join('').slice(0, 2).toUpperCase();\n\t\t\treturn '<div class=\"clovek' + (S.vybrani.indexOf(c.id) >= 0 ? ' zvoleny' : '') + '\" data-id=\"' + c.id + '\"><span class=\"av\">' + esc(ini) + '</span>' + esc(c.jmeno) + '</div>';\n\t\t}).join('');\n\t}\n\n\t/* ── navigace ── */\n\tvar nacteno = false;\n\tfunction ukaz(pohled) {\n\t\t$('vPrehled').classList.toggle('skryte', pohled !== 'prehled');\n\t\t$('vNovy').classList.toggle('skryte', pohled !== 'novy');\n\t\t$('vNastaveni').classList.toggle('skryte', pohled !== 'nastaveni');\n\t\t$('vPoptavky').classList.toggle('skryte', pohled !== 'poptavky');\n\t\t$('mPoptavky').classList.toggle('aktivni', pohled === 'poptavky');\n\t\t$('vAktualizace').classList.toggle('skryte', pohled !== 'aktualizace');\n\t\t$('mPrehled').classList.toggle('aktivni', pohled === 'prehled');\n\t\t$('mNastaveni').classList.toggle('aktivni', pohled === 'nastaveni');\n\t\t$('mAktualizace').classList.toggle('aktivni', pohled === 'aktualizace');\n\t\t$('drobek').textContent = { prehled: 'Dashboard', poptavky: 'Poptávky', novy: 'Nový projekt', nastaveni: 'Nastavení', aktualizace: 'Centrum aktualizací' }[pohled];\n\t\twindow.scrollTo(0, 0);\n\t\tif (pohled === 'novy') {\n\t\t\tif (!nacteno) nactiFormular(); else $('nazev').focus();\n\t\t}\n\t}\n\t$('mPrehled').addEventListener('click', function () { ukaz('prehled'); nactiPrehled(); });\n\twindow.addEventListener('keydown', function (e) { if (e.metaKey && e.key === 'r') { e.preventDefault(); if (!$('vPrehled').classList.contains('skryte')) nactiPrehled(true); } });\n\t$('mNovy').addEventListener('click', function () { resetFormular(); ukaz('novy'); });\n\t$('mNastaveni').addEventListener('click', function () { ukaz('nastaveni'); nactiNastaveni(); });\n\t$('mAktualizace').addEventListener('click', function () { ukaz('aktualizace'); zkontrolujAktualizace(); });\n\n\t/* ── poptávky ── */\n\tvar P = { ulohy: [], stavy: [], strana: 0, filtr: '', otevrena: null, nacteno: false };\n\tfunction stavTrida(n) { return 'st-' + norm(n).replace(/[^a-z]/g, '').replace(/^./, function (c) { return c.toUpperCase(); }); }\n\tfunction datumCz(d) { var x = String(d).split('-'); return x.length === 3 ? parseInt(x[2], 10) + '. ' + parseInt(x[1], 10) + '.' : d; }\n\tfunction nactiPoptavky(znovu) {\n\t\tif (znovu) { P.ulohy = []; P.strana = 0; }\n\t\t$('popStav').textContent = 'Načítám…';\n\t\thub('poptavky', { strana: P.strana }).then(function (r) {\n\t\t\tP.stavy = r.stavy; P.nacteno = true;\n\t\t\tvar ids = {}; P.ulohy.forEach(function (u) { ids[u.id] = 1; });\n\t\t\tr.ulohy.forEach(function (u) { if (!ids[u.id]) P.ulohy.push(u); });\n\t\t\t$('popDalsi').classList.toggle('skryte', !r.dalsi);\n\t\t\t$('popStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('popChyba').classList.remove('vid');\n\t\t\tvykresliPoptavky();\n\t\t}, function (e) { $('popStav').textContent = ''; var c = $('popChyba'); c.textContent = 'Poptávky se nepodařilo načíst: ' + e.chyba; c.classList.add('vid'); });\n\t}\n\tfunction vykresliPoptavky() {\n\t\tvar pocty = {};\n\t\tP.ulohy.forEach(function (u) { pocty[u.stav] = (pocty[u.stav] || 0) + 1; });\n\t\tvar nove = pocty['Poptávky'] || 0;\n\t\t$('mPoptavkyPocet').textContent = nove; $('mPoptavkyPocet').classList.toggle('skryte', !nove);\n\t\t$('popFiltry').innerHTML = '<span class=\"chip' + (!P.filtr ? ' aktivni' : '') + '\" data-f=\"\">Vše<span class=\"n\">' + P.ulohy.length + '</span></span>' +\n\t\t\tP.stavy.map(function (s) { return '<span class=\"chip' + (P.filtr === s.nazev ? ' aktivni' : '') + '\" data-f=\"' + esc(s.nazev) + '\">' + esc(s.nazev) + '<span class=\"n\">' + (pocty[s.nazev] || 0) + '</span></span>'; }).join('');\n\t\tvar q = norm($('popHledat').value).trim();\n\t\tvar vyber = P.ulohy.filter(function (u) {\n\t\t\treturn (!P.filtr || u.stav === P.filtr) && (!q || norm(u.nazev + ' ' + u.email + ' ' + u.telefon + ' ' + u.resitel).indexOf(q) >= 0);\n\t\t});\n\t\t$('popSeznam').innerHTML = vyber.length ? vyber.map(function (u) {\n\t\t\tvar moznosti = P.stavy.map(function (s) { return '<option value=\"' + s.id + '\"' + (s.id === u.stavId ? ' selected' : '') + '>' + esc(s.nazev) + '</option>'; }).join('');\n\t\t\tif (!P.stavy.some(function (s) { return s.id === u.stavId; })) moznosti = '<option selected>' + esc(u.stav) + '</option>' + moznosti;\n\t\t\tvar kontakt = [u.email, u.telefon].filter(Boolean).join(' · ') || (u.stitky.length ? u.stitky.join(', ') : '');\n\t\t\treturn '<div class=\"pr-radek\" data-id=\"' + u.id + '\">' +\n\t\t\t\t'<div class=\"pr-datum\">' + esc(datumCz(u.datum)) + '</div>' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(u.nazev) + (u.web ? '<span class=\"web-stitek\">web</span>' : '') + '</div>' +\n\t\t\t\t(kontakt ? '<div class=\"pr-kontakt\">' + esc(kontakt) + '</div>' : '') + '</div>' +\n\t\t\t\t'<div class=\"pr-resitel\">' + esc(u.resitel || '—') + '</div>' +\n\t\t\t\t'<select class=\"stav-sel ' + stavTrida(u.stav) + '\" data-id=\"' + u.id + '\">' + moznosti + '</select>' +\n\t\t\t\t'<span class=\"ikona-btn\" data-otevrit=\"' + u.id + '\" title=\"Otevřít ve Freelu\"><span class=\"ms\" style=\"font-size:18px\">&#xe895;</span></span>' +\n\t\t\t\t'</div>' + (P.otevrena === u.id ? '<div class=\"pr-detail\" id=\"popDetail\"><div class=\"popis-ulohy\">Načítám…</div></div>' : '');\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:20px\">Žádné poptávky.</div>';\n\t\tif (P.otevrena) nactiDetail(P.otevrena);\n\t}\n\tfunction nactiDetail(id) {\n\t\thub('poptavkaDetail', { id: id }).then(function (d) {\n\t\t\tvar el = $('popDetail'); if (!el) return;\n\t\t\tvar div = document.createElement('div'); div.innerHTML = d.html || '';\n\t\t\tdiv.querySelectorAll('script,style,iframe').forEach(function (x) { x.remove(); });\n\t\t\tdiv.querySelectorAll('a').forEach(function (a) { a.removeAttribute('href'); });\n\t\t\tel.querySelector('.popis-ulohy').innerHTML = div.innerHTML.trim() || '<span style=\"color:var(--sede)\">Poptávka nemá popis.</span>';\n\t\t}, function (e) { var el = $('popDetail'); if (el) el.querySelector('.popis-ulohy').textContent = e.chyba; });\n\t}\n\t$('popFiltry').addEventListener('click', function (e) { var c = e.target.closest('.chip'); if (!c) return; P.filtr = c.getAttribute('data-f'); vykresliPoptavky(); });\n\t$('popHledat').addEventListener('input', vykresliPoptavky);\n\t$('popObnovit').addEventListener('click', function () { nactiPoptavky(true); });\n\t$('popDalsi').addEventListener('click', function () { P.strana++; nactiPoptavky(false); });\n\t$('popSeznam').addEventListener('click', function (e) {\n\t\tif (e.target.closest('select')) return;\n\t\tvar o = e.target.closest('[data-otevrit]');\n\t\tif (o) { hub('otevri', { url: 'https://app.freelo.io/task/' + o.getAttribute('data-otevrit') }); return; }\n\t\tvar r = e.target.closest('.pr-radek'); if (!r) return;\n\t\tvar id = parseInt(r.getAttribute('data-id'), 10);\n\t\tP.otevrena = P.otevrena === id ? null : id;\n\t\tvykresliPoptavky();\n\t});\n\t$('popSeznam').addEventListener('change', function (e) {\n\t\tvar sel = e.target.closest('.stav-sel'); if (!sel) return;\n\t\tvar id = parseInt(sel.getAttribute('data-id'), 10), tl = parseInt(sel.value, 10);\n\t\tvar u = P.ulohy.filter(function (x) { return x.id === id; })[0];\n\t\tvar stary = u.stav, staryId = u.stavId;\n\t\tvar novy = P.stavy.filter(function (s) { return s.id === tl; })[0];\n\t\tu.stav = novy.nazev; u.stavId = novy.id; vykresliPoptavky();\n\t\thub('poptavkaPresun', { id: id, tasklistId: tl }).then(function () { }, function (er) {\n\t\t\tu.stav = stary; u.stavId = staryId; vykresliPoptavky();\n\t\t\tvar c = $('popChyba'); c.textContent = 'Stav se nepodařilo změnit: ' + er.chyba; c.classList.add('vid');\n\t\t});\n\t});\n\t$('mPoptavky').addEventListener('click', function () { ukaz('poptavky'); nactiPoptavky(true); });\n\n\t/* ── nastavení ── */\n\tvar NS = {};\n\tfunction stav(sekce, text, ok) { var e = $('st-' + sekce); e.textContent = text || ''; e.className = 'stav ' + (ok === true ? 'ok' : ok === false ? 'ne' : ''); }\n\tfunction nactiNastaveni() {\n\t\thub('nastaveniNacti').then(function (n) {\n\t\t\tNS = n;\n\t\t\t$('nastBanner').classList.toggle('skryte', !n.chybi.length);\n\t\t\t$('sFreeloEmail').value = n.freeloEmail;\n\t\t\t$('sFreeloKlic').value = ''; $('sFreeloKlic').placeholder = n.freeloKlic ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož API klíč';\n\t\t\tvar sab = n.sablony.length ? n.sablony : [{ id: n.freeloSablona, name: 'Šablona #' + n.freeloSablona }];\n\t\t\t$('sSablona').innerHTML = sab.map(function (x) { return '<option value=\"' + x.id + '\"' + (x.id == n.freeloSablona ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');\n\t\t\t$('sFakId').value = n.fakturoidId;\n\t\t\t$('sFakSecret').value = ''; $('sFakSecret').placeholder = n.fakturoidSecret ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož Client Secret';\n\t\t\t$('sFakSlug').value = n.fakturoidSlug;\n\t\t\t$('sTenant').value = n.tenant; $('sClient').value = n.client;\n\t\t\t$('sWeb').value = n.webUrl; $('sVzor').value = n.klientVzorUrl; $('sPodslozky').value = n.podslozky;\n\t\t\t$('sExcel').value = n.excel;\n\t\t\tvykresliMs(n.msPrihlasen);\n\t\t\tvar k = Object.keys(n.kratke || {});\n\t\t\t$('sKratke').innerHTML = k.length ? k.map(function (klic) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(/^\\d+$/.test(klic) ? 'IČO ' + klic : klic) + '</td><td><input class=\"pole\" data-klic=\"' + esc(klic) + '\" value=\"' + esc(n.kratke[klic]) + '\"></td></tr>';\n\t\t\t}).join('') : '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné – ukládají se při zakládání projektů.</td></tr>';\n\t\t}, function (e) { stav('freelo', e.chyba, false); });\n\t}\n\tfunction vykresliMs(prihlasen) {\n\t\t$('msStav').innerHTML = prihlasen\n\t\t\t? '<div><div class=\"jm\">Přihlášeno k Microsoft 365</div><div class=\"detail\">Přístup k SharePointu je aktivní.</div></div><span class=\"odkaz\" id=\"msOdhlasit\">Odhlásit</span>'\n\t\t\t: '<div><div class=\"jm\">Nepřihlášeno k Microsoft 365</div><div class=\"detail\">Bez přihlášení se nezaloží složka na SharePointu.</div></div><span class=\"odkaz\" id=\"msPrihlasit\">Přihlásit</span>';\n\t\tvar o = $('msOdhlasit'); if (o) o.onclick = function () { hub('msOdhlasit').then(function () { vykresliMs(false); }); };\n\t\tvar p = $('msPrihlasit'); if (p) p.onclick = prihlasMs;\n\t}\n\tfunction prihlasMs() {\n\t\tstav('microsoft', '');\n\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t.then(function () { return hub('msZacit'); })\n\t\t\t.then(function (r) {\n\t\t\t\t$('msKod').classList.remove('skryte'); $('msKodText').textContent = r.kod;\n\t\t\t\tvar konec = Date.now() + 15 * 60 * 1000;\n\t\t\t\t(function cekej() {\n\t\t\t\t\tsetTimeout(function () {\n\t\t\t\t\t\thub('msDokoncit', { device: r.device }).then(function (x) {\n\t\t\t\t\t\t\tif (x.hotovo) {\n\t\t\t\t\t\t\t\t$('msKod').classList.add('skryte'); vykresliMs(true);\n\t\t\t\t\t\t\t\tstav('microsoft', 'Přihlášeno. Ověřuji SharePoint…');\n\t\t\t\t\t\t\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t\t\t\t\t\t\t.then(function (t) { stav('microsoft', t, true); }, function (e) { stav('microsoft', e.chyba, false); });\n\t\t\t\t\t\t\t} else if (Date.now() < konec) cekej();\n\t\t\t\t\t\t\telse { $('msKod').classList.add('skryte'); stav('microsoft', 'Přihlášení vypršelo, zkus to znovu.', false); }\n\t\t\t\t\t\t}, function (e) { $('msKod').classList.add('skryte'); stav('microsoft', e.chyba, false); });\n\t\t\t\t\t}, (r.interval || 5) * 1000);\n\t\t\t\t})();\n\t\t\t}, function (e) { stav('microsoft', e.chyba, false); });\n\t}\n\tdocument.querySelectorAll('[data-uloz]').forEach(function (b) {\n\t\tb.addEventListener('click', function () {\n\t\t\tvar sekce = b.getAttribute('data-uloz'), d = { sekce: sekce };\n\t\t\tif (sekce === 'freelo') { d.email = $('sFreeloEmail').value; d.klic = $('sFreeloKlic').value; d.sablona = $('sSablona').value; }\n\t\t\tif (sekce === 'fakturoid') { d.clientId = $('sFakId').value; d.secret = $('sFakSecret').value; d.slug = $('sFakSlug').value; }\n\t\t\tif (sekce === 'microsoft') { d.tenant = $('sTenant').value; d.client = $('sClient').value; d.webUrl = $('sWeb').value; d.klientVzorUrl = $('sVzor').value; d.podslozky = $('sPodslozky').value; }\n\t\t\tif (sekce === 'excel') d.cesta = $('sExcel').value;\n\t\t\tif (sekce === 'kratke') {\n\t\t\t\td.mapa = {};\n\t\t\t\tdocument.querySelectorAll('#sKratke input[data-klic]').forEach(function (i) { if (i.value.trim()) d.mapa[i.getAttribute('data-klic')] = i.value.trim(); });\n\t\t\t}\n\t\t\tstav(sekce, 'Ukládám…');\n\t\t\tb.disabled = true;\n\t\t\thub('nastaveniUloz', d).then(function (t) {\n\t\t\t\tb.disabled = false; stav(sekce, t, true); nacteno = false; nactiNastaveni();\n\t\t\t}, function (e) { b.disabled = false; stav(sekce, e.chyba, false); });\n\t\t});\n\t});\n\n\t/* ── aktualizace ── */\n\tvar STITKY = { pridano: 'Přidáno', upraveno: 'Upraveno', opraveno: 'Opraveno' };\n\tfunction zkontrolujAktualizace() {\n\t\t$('aStav').textContent = 'Zjišťuji…'; $('aAktualizovat').classList.add('skryte');\n\t\thub('aktualizaceInfo').then(function (a) {\n\t\t\t$('aStav').textContent = a.nova ? 'Je k dispozici verze ' + a.nejnovejsi : 'Máš nejnovější verzi';\n\t\t\t$('aVerze').textContent = 'Nainstalovaná verze ' + a.verze;\n\t\t\t$('aAktualizovat').classList.toggle('skryte', !a.nova);\n\t\t\t$('aZmeny').innerHTML = a.historie.map(function (v) {\n\t\t\t\treturn '<h4>Verze ' + esc(v.verze) + ' <span style=\"color:var(--sede);font-weight:400\">· ' + esc(v.datum) + '</span></h4><ul>' +\n\t\t\t\t\t(v.zmeny || []).map(function (z) { return '<li><span class=\"pill ' + esc(z[0]) + '\">' + esc(STITKY[z[0]] || z[0]) + '</span>' + esc(z[1]) + '</li>'; }).join('') + '</ul>';\n\t\t\t}).join('');\n\t\t}, function (e) { $('aStav').textContent = 'Aktualizace nejde zjistit'; $('aVerze').textContent = e.chyba; });\n\t}\n\t$('aZkontrolovat').addEventListener('click', zkontrolujAktualizace);\n\t$('aAktualizovat').addEventListener('click', function () {\n\t\t$('aStav').textContent = 'Instaluji…'; $('aAktualizovat').disabled = true;\n\t\thub('aktualizovat').then(function () { }, function (e) { $('aAktualizovat').disabled = false; $('aStav').textContent = 'Aktualizace se nepovedla'; $('aVerze').textContent = e.chyba; });\n\t});\n\n\t/* ── načtení formuláře ── */\n\tfunction nactiFormular() {\n\t\t$('nacitani').classList.remove('skryte');\n\t\thub('init').then(function (d) {\n\t\t\tnacteno = true;\n\t\t\tS.klienti = d.klienti; S.kratke = d.kratke || {}; S.excelKlienti = d.excelKlienti || [];\n\t\t\tS.cislo = d.cislo; S.rok = d.rok; S.podslozky = d.podslozky || []; S.tym = d.tym || [];\n\t\t\tvykresliTym();\n\t\t\t$('cislo').textContent = d.cislo;\n\t\t\t$('verze').textContent = 'Verze ' + d.verze + ' · ' + d.klienti.length + ' klientů';\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\t$('nazev').focus();\n\t\t\tprekresli();\n\t\t}, function (e) {\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\tchyba('Nepodařilo se načíst data: ' + e.chyba);\n\t\t});\n\t}\n\n\tfunction resetFormular() {\n\t\tchyba('');\n\t\tS.klient = null; S.volbaSlozky = null; S.vybrani = []; vykresliTym();\n\t\t['nazev', 'hledat', 'kratky', 'budget'].forEach(function (i) { $(i).value = ''; });\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\t$('prubeh').classList.add('skryte'); $('slozkaKlienta').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte'); $('vybranyObal').classList.add('skryte'); $('novyKlient').classList.add('skryte');\n\t\t$('nadpis').textContent = 'Nový projekt';\n\t\tprekresli();\n\t}\n\n\t/* ── přehled ── */\n\tvar MESICE = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];\n\tfunction trend(el, ted, pred, popis) {\n\t\tvar e = $(el);\n\t\tif (!pred && !ted) { e.className = 'trend stejne'; e.textContent = popis; return; }\n\t\tvar rozdil = ted - pred, pct = pred ? Math.round(rozdil / pred * 100) : null;\n\t\te.className = 'trend ' + (rozdil > 0 ? 'nahoru' : rozdil < 0 ? 'dolu' : 'stejne');\n\t\te.textContent = (rozdil > 0 ? '▲ ' : rozdil < 0 ? '▼ ' : '= ') + (rozdil > 0 ? '+' : '') + rozdil + (pct !== null ? ' (' + (pct > 0 ? '+' : '') + pct + ' %)' : '') + ' ' + popis;\n\t}\n\t$('obnovit').addEventListener('click', function () { nactiPrehled(true); });\n\tfunction nactiPrehled(obnovit) {\n\t\t$('prehledStav').textContent = obnovit ? 'Načítám z Freela…' : 'Načítám…';\n\t\tvar h = new Date().getHours();\n\t\t$('pozdrav').textContent = h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer';\n\t\thub('prehled', { obnovit: !!obnovit }).then(function (p) {\n\t\t\t$('prehledStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('chybaPrehled').classList.remove('vid');\n\t\t\t$('kMesic').textContent = p.tentoMesic;\n\t\t\ttrend('tMesic', p.tentoMesic, p.minulyDoDne, 'oproti stejnému dni minulého měsíce');\n\t\t\t$('kRok').textContent = p.letos;\n\t\t\ttrend('tRok', p.letos, p.loniStejne, 'oproti loňsku ke stejnému dni');\n\t\t\t$('kZakazky').textContent = p.zakazkyLetos;\n\t\t\t$('tZakazky').className = 'trend stejne';\n\t\t\t$('tZakazky').textContent = 'loni celkem ' + p.zakazkyLoni;\n\t\t\tvar max = Math.max.apply(null, p.mesice.map(function (m) { return Math.max(m.pocet, m.loni); }).concat([1]));\n\t\t\t$('graf').innerHTML = p.mesice.map(function (m) {\n\t\t\t\tvar mes = MESICE[parseInt(m.klic.slice(5), 10) - 1];\n\t\t\t\treturn '<div class=\"sl\"><div class=\"dvojice\">' +\n\t\t\t\t\t'<div class=\"bar loni\" style=\"height:' + (m.loni / max * 100) + '%\" title=\"o rok dříve: ' + m.loni + '\"></div>' +\n\t\t\t\t\t'<div class=\"bar\" style=\"height:' + (m.pocet / max * 100) + '%\" title=\"' + m.pocet + '\"><span>' + (m.pocet || '') + '</span></div>' +\n\t\t\t\t\t'</div><div class=\"mes\">' + mes + '</div></div>';\n\t\t\t}).join('');\n\t\t\tvar maxK = p.topKlienti.length ? p.topKlienti[0][1] : 1;\n\t\t\t$('topKlienti').innerHTML = p.topKlienti.map(function (k) {\n\t\t\t\treturn '<tr><td>' + esc(k[0]) + '<div class=\"pruh\" style=\"width:' + (k[1] / maxK * 100) + '%\"></div></td><td class=\"pr\">' + k[1] + '</td></tr>';\n\t\t\t}).join('') || '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné zakázky.</td></tr>';\n\t\t\t$('posledni').innerHTML = p.posledni.map(function (z) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(z.cislo) + '</td><td>' + esc(z.nazev) + '<div style=\"color:var(--sede);font-size:12px\">' + esc(z.klient) + '</div></td></tr>';\n\t\t\t}).join('');\n\t\t}, function (e) {\n\t\t\t$('prehledStav').textContent = '';\n\t\t\tvar c = $('chybaPrehled'); c.textContent = 'Přehled se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\tsetTimeout(function () { hub('aktualizaceTicho').then(function (n) { $('mNova').classList.toggle('skryte', !n); }); }, 4000);\n\thub('info').then(function (i) {\n\t\t$('verze').textContent = 'Verze ' + i.verze;\n\t\tif (i.chybi.length) { ukaz('nastaveni'); nactiNastaveni(); return; }\n\t\tif (!i.msPrihlasen) {\n\t\t\tvar b = $('msBanner'); b.classList.remove('skryte');\n\t\t\t$('msBannerBtn').onclick = function () { ukaz('nastaveni'); nactiNastaveni(); };\n\t\t}\n\t\tnactiPrehled();\n\t}, function () { nactiPrehled(); });\n\n\t/* ── našeptávač klientů ── */\n\tvar nalezeno = [], aktivni = 0;\n\tfunction hledej(q) {\n\t\tvar n = norm(q).trim();\n\t\tif (!n) return [];\n\t\tvar cisla = n.replace(/\\s/g, '');\n\t\tvar slova = n.split(/\\s+/);\n\t\tvar out = [];\n\t\tS.klienti.forEach(function (k) {\n\t\t\tvar jm = norm(k.name), skore = -1;\n\t\t\tif (/^\\d+$/.test(cisla) && k.ico && k.ico.indexOf(cisla) >= 0) skore = k.ico.indexOf(cisla) === 0 ? 0 : 2;\n\t\t\telse if (slova.every(function (s) { return jm.indexOf(s) >= 0; })) skore = jm.indexOf(n) === 0 ? 0 : (jm.indexOf(' ' + slova[0]) >= 0 ? 1 : 2);\n\t\t\tif (skore >= 0) out.push({ k: k, s: skore });\n\t\t});\n\t\tout.sort(function (a, b) { return a.s - b.s || a.k.name.localeCompare(b.k.name, 'cs'); });\n\t\treturn out.slice(0, 20).map(function (x) { return x.k; });\n\t}\n\tfunction zvyrazni(text, q) {\n\t\tvar n = norm(q).trim(); if (!n) return esc(text);\n\t\tvar t = norm(text), i = t.indexOf(n);\n\t\tif (i < 0) return esc(text);\n\t\treturn esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + n.length)) + '</mark>' + esc(text.slice(i + n.length));\n\t}\n\tfunction vykresliNaseptavac() {\n\t\tvar q = $('hledat').value, box = $('naseptavac');\n\t\tif (!q.trim()) { box.classList.remove('otevreny'); return; }\n\t\tnalezeno = hledej(q);\n\t\tif (aktivni > nalezeno.length) aktivni = 0;\n\t\tvar h = '';\n\t\tif (!nalezeno.length) h += '<div class=\"prazdne\">Klient „' + esc(q) + '“ ve Fakturoidu není.</div>';\n\t\tnalezeno.forEach(function (k, i) {\n\t\t\th += '<div class=\"polozka' + (i === aktivni ? ' aktivni' : '') + '\" data-i=\"' + i + '\"><span class=\"jm\">' + zvyrazni(k.name, q) + '</span>' +\n\t\t\t\t(k.ico ? '<span class=\"ico\">' + zvyrazni(k.ico, q.replace(/\\s/g, '')) + '</span>' : '') + '</div>';\n\t\t});\n\t\th += '<div class=\"polozka nova' + (aktivni === nalezeno.length ? ' aktivni' : '') + '\" data-i=\"' + nalezeno.length + '\">＋ Založit nového klienta' + (q.trim() ? ' „' + esc(q.trim()) + '“' : '') + '</div>';\n\t\tbox.innerHTML = h;\n\t\tbox.classList.add('otevreny');\n\t\tvar a = box.querySelector('.aktivni'); if (a) a.scrollIntoView({ block: 'nearest' });\n\t}\n\t$('hledat').addEventListener('input', function () { aktivni = 0; vykresliNaseptavac(); });\n\t$('hledat').addEventListener('focus', vykresliNaseptavac);\n\t$('hledat').addEventListener('keydown', function (e) {\n\t\tvar max = nalezeno.length;\n\t\tif (e.key === 'ArrowDown') { aktivni = Math.min(max, aktivni + 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'ArrowUp') { aktivni = Math.max(0, aktivni - 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'Enter') { e.preventDefault(); zvol(aktivni); }\n\t\telse if (e.key === 'Escape') { $('naseptavac').classList.remove('otevreny'); }\n\t});\n\t$('naseptavac').addEventListener('mousedown', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\te.preventDefault(); zvol(parseInt(p.getAttribute('data-i'), 10));\n\t});\n\tdocument.addEventListener('mousedown', function (e) { if (!e.target.closest('#hledaniObal')) $('naseptavac').classList.remove('otevreny'); });\n\n\tfunction zvol(i) {\n\t\t$('naseptavac').classList.remove('otevreny');\n\t\tif (i >= nalezeno.length) { otevriNovehoKlienta($('hledat').value.trim()); return; }\n\t\tvyberKlienta(nalezeno[i]);\n\t}\n\n\tfunction navrhKratkeho(k) {\n\t\tvar klic = k.ico || k.name;\n\t\tif (S.kratke[klic]) return S.kratke[klic];\n\t\tvar navrh = bezPravniFormy(k.name);\n\t\tS.excelKlienti.forEach(function (x) { if (slug(x).toLowerCase() === slug(navrh).toLowerCase()) navrh = x; });\n\t\treturn navrh;\n\t}\n\tfunction vyberKlienta(k) {\n\t\tS.klient = k; S.volbaSlozky = null;\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('vybranyObal').classList.remove('skryte');\n\t\t$('vybranyJmeno').textContent = k.name;\n\t\t$('vybranyDetail').textContent = [k.ico ? 'IČO ' + k.ico : 'bez IČO', [k.street, [k.zip, k.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ');\n\t\t$('kratky').value = navrhKratkeho(k);\n\t\tprekresli();\n\t\t$('budget').focus();\n\t}\n\t$('zmenitKlienta').addEventListener('click', function () {\n\t\tS.klient = null;\n\t\t$('vybranyObal').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus(); $('hledat').select();\n\t\tprekresli();\n\t});\n\n\t/* ── nový klient ── */\n\tfunction otevriNovehoKlienta(dotaz) {\n\t\tchyba('');\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.remove('skryte');\n\t\t['nkIco', 'nkNazev', 'nkUlice', 'nkMesto', 'nkPsc', 'nkDic', 'nkEmail'].forEach(function (i) { $(i).value = ''; });\n\t\tvar cisla = (dotaz || '').replace(/\\s/g, '');\n\t\tif (/^\\d{6,8}$/.test(cisla)) { $('nkIco').value = cisla; nactiAres(); }\n\t\telse { $('nkNazev').value = dotaz || ''; $('nkIco').focus(); }\n\t}\n\tfunction nactiAres() {\n\t\tvar ico = $('nkIco').value.replace(/\\s/g, '');\n\t\tif (!/^\\d{1,8}$/.test(ico)) { chyba('IČO musí mít až 8 číslic.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkAres'); b.disabled = true; b.textContent = 'Načítám…';\n\t\thub('ares', { ico: ico }).then(function (k) {\n\t\t\tb.disabled = false; b.textContent = 'Načíst z ARES';\n\t\t\tif (k.existujici) { vyberKlienta(k.existujici); return; }\n\t\t\t$('nkIco').value = k.ico || ico; $('nkNazev').value = k.name || ''; $('nkUlice').value = k.street || '';\n\t\t\t$('nkMesto').value = k.city || ''; $('nkPsc').value = k.zip || ''; $('nkDic').value = k.dic || '';\n\t\t\t$('nkEmail').focus();\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Načíst z ARES'; chyba(e.chyba); $('nkNazev').focus(); });\n\t}\n\t$('nkAres').addEventListener('click', nactiAres);\n\t$('nkIco').addEventListener('keydown', function (e) { if (e.key === 'Enter') nactiAres(); });\n\t$('nkZrusit').addEventListener('click', function () {\n\t\tchyba('');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus();\n\t});\n\t$('nkUlozit').addEventListener('click', function () {\n\t\tvar k = { ico: $('nkIco').value.replace(/\\s/g, ''), name: $('nkNazev').value.trim(), street: $('nkUlice').value.trim(), city: $('nkMesto').value.trim(), zip: $('nkPsc').value.trim(), dic: $('nkDic').value.trim(), email: $('nkEmail').value.trim() };\n\t\tif (!k.name) { chyba('Vyplň oficiální název klienta.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkUlozit'); b.disabled = true; b.textContent = 'Ukládám…';\n\t\thub('novyKlient', k).then(function (novy) {\n\t\t\tb.disabled = false; b.textContent = 'Uložit do Fakturoidu';\n\t\t\tif (!S.klienti.some(function (x) { return x.id === novy.id; })) S.klienti.push(novy);\n\t\t\tvyberKlienta(novy);\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Uložit do Fakturoidu'; chyba(e.chyba); });\n\t});\n\n\t$('tym').addEventListener('click', function (e) {\n\t\tvar c = e.target.closest('.clovek'); if (!c) return;\n\t\tvar id = parseInt(c.getAttribute('data-id'), 10), i = S.vybrani.indexOf(id);\n\t\tif (i >= 0) S.vybrani.splice(i, 1); else S.vybrani.push(id);\n\t\tvykresliTym(); prekresli();\n\t});\n\n\t/* ── budget ── */\n\t$('budget').addEventListener('input', function () {\n\t\tvar c = this.value.replace(/\\D/g, '');\n\t\tthis.value = c ? Number(c).toLocaleString('cs-CZ') : '';\n\t\tprekresli();\n\t});\n\tfunction budget() { return parseInt($('budget').value.replace(/\\D/g, ''), 10) || 0; }\n\n\t/* ── náhled ── */\n\tfunction hodnoty() {\n\t\tvar kr = $('kratky').value.trim();\n\t\treturn {\n\t\t\tnazev: $('nazev').value.trim(), kratky: kr,\n\t\t\tfreelo: kr + ' / ' + $('nazev').value.trim() + ' / ' + S.cislo,\n\t\t\tslozka: S.cislo + '-' + slug(kr).toUpperCase() + '-' + slug($('nazev').value.trim()).toLowerCase(),\n\t\t\tcesta: skupina(kr) + ' / ' + (S.volbaSlozky ? S.volbaSlozky.nazev : slug(kr).toLowerCase()) + ' / podklady-maveb / ' + S.rok + ' /'\n\t\t};\n\t}\n\tfunction prekresli() {\n\t\tvar h = hodnoty(), pripraveno = h.nazev && S.klient && h.kratky;\n\t\t$('zalozit').disabled = !pripraveno;\n\t\t$('listaInfo').textContent = pripraveno ? 'Zkontroluj náhled a založ projekt.' : (!h.nazev ? 'Vyplň název zakázky.' : 'Vyber klienta.');\n\t\tvar x = function (v, z) { return v ? esc(v) : '<span style=\"color:var(--slaby)\">' + z + '</span>'; };\n\t\t$('nahled').innerHTML =\n\t\t\t'<dt>Tabulka · ' + esc(S.rok) + '</dt><dd>' + esc(S.cislo) + ' · ' + x(h.nazev, 'název zakázky') + ' · ' + x(h.kratky, 'klient') + '</dd>' +\n\t\t\t'<dt>Projekt ve Freelu</dt><dd>' + (h.nazev && h.kratky ? esc(h.freelo) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(budget() ? '<span class=\"stitek\">budget ' + budget().toLocaleString('cs-CZ') + ' Kč</span>' : '') +\n\t\t\t(S.vybrani.length ? '<br><span class=\"cesta\">+ ' + esc(S.tym.filter(function (c) { return S.vybrani.indexOf(c.id) >= 0; }).map(function (c) { return c.jmeno; }).join(', ')) + '</span>' : '') + '</dd>' +\n\t\t\t'<dt>Složka na SharePointu</dt><dd><span class=\"cesta\">' + (h.kratky ? esc(h.cesta) : '…') + '</span><br>' +\n\t\t\t(h.nazev && h.kratky ? esc(h.slozka) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(S.podslozky.length ? '<br><span class=\"cesta\">└ ' + esc(S.podslozky.join(', ')) + '</span>' : '') + '</dd>';\n\t}\n\t['nazev', 'kratky'].forEach(function (i) { $(i).addEventListener('input', function () { if (i === 'kratky') S.volbaSlozky = null; prekresli(); }); });\n\t$('nazev').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); (S.klient ? $('budget') : $('hledat')).focus(); } });\n\t$('budget').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('zalozit').disabled) $('zalozit').click(); });\n\n\t/* ── složka klienta ── */\n\tvar slozky = [];\n\tfunction ukazVyberSlozky(info) {\n\t\tslozky = info.slozky || [];\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('slozkaKlienta').classList.remove('skryte');\n\t\t$('skTitulek').textContent = 'Složku klienta „' + info.navrh + '“ jsem v knihovně ' + info.knihovna + ' nenašel';\n\t\t$('skText').textContent = 'Pokud je klient nový, založ mu složku. Pokud má složku pod jiným názvem, vyber ji ze seznamu.';\n\t\t$('skNova').textContent = '＋ Založit novou složku „' + info.navrh + '“';\n\t\t$('skNova').onclick = function () { S.volbaSlozky = { nazev: info.navrh, nova: true }; zpetKFormulari(); spust(); };\n\t\t$('skHledat').value = ''; vykresliSlozky();\n\t\t$('skHledat').focus();\n\t}\n\tfunction vykresliSlozky() {\n\t\tvar q = norm($('skHledat').value);\n\t\tvar h = '';\n\t\tslozky.filter(function (s) { return !q || norm(s).indexOf(q) >= 0; }).slice(0, 200).forEach(function (s) {\n\t\t\th += '<div class=\"polozka\" data-s=\"' + esc(s) + '\"><span class=\"jm\">' + esc(s) + '</span></div>';\n\t\t});\n\t\t$('skSeznam').innerHTML = h || '<div class=\"prazdne\">Nic nenalezeno.</div>';\n\t}\n\t$('skHledat').addEventListener('input', vykresliSlozky);\n\t$('skSeznam').addEventListener('click', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\tS.volbaSlozky = { nazev: p.getAttribute('data-s'), nova: false };\n\t\tzpetKFormulari(); spust();\n\t});\n\tfunction zpetKFormulari() {\n\t\t$('slozkaKlienta').classList.add('skryte');\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\tprekresli();\n\t}\n\t$('skZpet').addEventListener('click', zpetKFormulari);\n\n\t/* ── založení ── */\n\t$('zalozit').addEventListener('click', spust);\n\t$('zavrit').addEventListener('click', function () { resetFormular(); ukaz('prehled'); });\n\n\tfunction spust() {\n\t\tchyba('');\n\t\tvar h = hodnoty();\n\t\tif (!S.volbaSlozky) {\n\t\t\tvar b = $('zalozit'); b.disabled = true; b.textContent = 'Kontroluji SharePoint…';\n\t\t\thub('spKlient', { kratky: h.kratky }).then(function (info) {\n\t\t\t\tb.textContent = 'Založit projekt'; b.disabled = false;\n\t\t\t\tif (info.nalezeno) { S.volbaSlozky = { nazev: info.nazev, nova: false }; prekresli(); zalozit(); }\n\t\t\t\telse ukazVyberSlozky(info);\n\t\t\t}, function (e) { b.textContent = 'Založit projekt'; b.disabled = false; chyba('SharePoint: ' + e.chyba); });\n\t\t\treturn;\n\t\t}\n\t\tzalozit();\n\t}\n\n\tvar KROKY = [\n\t\t['excel', 'Číslo zakázky v tabulce'],\n\t\t['freelo', 'Projekt ve Freelu (šablona, budget, štítek Grafika)'],\n\t\t['sharepoint', 'Složka na SharePointu'],\n\t\t['pin', 'Odkaz na složku připnutý ve Freelu']\n\t];\n\tfunction krok(id, stav, pozn) {\n\t\tvar li = $('k-' + id);\n\t\tli.querySelector('.znak').className = 'znak ' + stav;\n\t\tli.querySelector('.znak').textContent = stav === 'ok' ? '✓' : stav === 'ne' ? '!' : stav === 'preskoceno' ? '–' : '';\n\t\tif (pozn !== undefined) li.querySelector('.pozn').innerHTML = pozn;\n\t}\n\n\tfunction zalozit() {\n\t\tvar h = hodnoty(), k = S.klient;\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('prubeh').classList.remove('skryte');\n\t\t$('nadpis').textContent = 'Zakládám projekt';\n\t\t$('kroky').innerHTML = KROKY.map(function (x) {\n\t\t\treturn '<li id=\"k-' + x[0] + '\"><span class=\"znak\"></span><div><div>' + esc(x[1]) + '</div><div class=\"pozn\"></div></div></li>';\n\t\t}).join('');\n\t\tvar V = { cislo: S.cislo, projektId: null, url: null, chyby: 0 };\n\n\t\tkrok('excel', 'bezi');\n\t\thub('excel', { nazev: h.nazev, kratky: h.kratky, klicKratky: k.ico || k.name }).then(function (r) {\n\t\t\tV.cislo = r.cislo; S.cislo = r.cislo; $('cislo').textContent = r.cislo;\n\t\t\th = hodnoty();\n\t\t\tkrok('excel', 'ok', esc(r.cislo) + ' · list ' + esc(S.rok));\n\t\t\tkrok('freelo', 'bezi');\n\t\t\treturn hub('freelo', { nazev: h.nazev, kratky: h.kratky, cislo: V.cislo, klient: k, budget: budget(), spolupracovnici: S.vybrani }).then(function (f) {\n\t\t\t\tV.projektId = f.projektId;\n\t\t\t\tV.chyby += f.chyby.length;\n\t\t\t\tkrok('freelo', f.chyby.length ? 'ne' : 'ok', esc(h.freelo) + '<br>' + f.kroky.map(esc).join(' · ') + (f.chyby.length ? '<br><b>' + f.chyby.map(esc).join('<br>') + '</b>' : ''));\n\t\t\t}, function (e) { V.chyby++; krok('freelo', 'ne', esc(e.chyba)); });\n\t\t}, function (e) {\n\t\t\tkrok('excel', 'ne', esc(e.chyba) + '<br>Projekt jsem proto nezakládal.');\n\t\t\t['freelo', 'sharepoint', 'pin'].forEach(function (x) { krok(x, 'preskoceno'); });\n\t\t\tthrow 'stop';\n\t\t}).then(function () {\n\t\t\tkrok('sharepoint', 'bezi');\n\t\t\treturn hub('sharepoint', { slozka: h.slozka, kratky: h.kratky, volba: S.volbaSlozky }).then(function (r) {\n\t\t\t\tV.url = r.url;\n\t\t\t\tkrok('sharepoint', 'ok', esc(h.cesta) + ' ' + esc(h.slozka));\n\t\t\t}, function (e) { V.chyby++; krok('sharepoint', 'ne', esc(e.chyba)); });\n\t\t}).then(function () {\n\t\t\tif (!V.url || !V.projektId) { krok('pin', 'preskoceno'); return; }\n\t\t\tkrok('pin', 'bezi');\n\t\t\treturn hub('pin', { projektId: V.projektId, url: V.url }).then(function () { krok('pin', 'ok'); },\n\t\t\t\tfunction (e) { V.chyby++; krok('pin', 'ne', esc(e.chyba)); });\n\t\t}).then(function () { hotovo(V); }, function (e) { if (e !== 'stop') chyba(String(e && e.chyba || e)); hotovo(V); });\n\t}\n\n\tfunction hotovo(V) {\n\t\t$('nadpis').textContent = V.chyby ? 'Hotovo, ale něco se nepovedlo' : 'Projekt ' + V.cislo + ' je založený';\n\t\tvar t = $('vysledekTlacitka'), h = '';\n\t\tif (V.projektId) h += '<button class=\"tlacitko\" id=\"otFreelo\">Otevřít ve Freelu</button>';\n\t\tif (V.url) h += '<button class=\"tlacitko\" id=\"otSlozka\">Otevřít složku</button>';\n\t\th += '<button class=\"tlacitko\" id=\"dalsi\">Založit další</button><button class=\"tlacitko hlavni\" id=\"konec\">Hotovo</button>';\n\t\tt.innerHTML = h;\n\t\tif (V.projektId) $('otFreelo').onclick = function () { hub('otevri', { url: 'https://app.freelo.io/project/' + V.projektId }); };\n\t\tif (V.url) $('otSlozka').onclick = function () { hub('otevri', { url: V.url }); };\n\t\t$('dalsi').onclick = function () { resetFormular(); nactiFormular(); };\n\t\t$('konec').onclick = function () { resetFormular(); nacteno = false; ukaz('prehled'); nactiPrehled(); };\n\t}\n})();\n</script>\n</body>\n</html>\n";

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

	var IKONA_PNG = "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y1/+Eg5CEgG1E/wXLVrkyjn/lWlkPn78OF9//bUEgASAOBMBsH//ft2kJaosAmwnQAGJGnNdygd/HcekwlsA9+/fLwEgASDORAAcPnyYnTt36gESVRIBzzzzDJZlEQgEFJhqoO+iW7duLF68WMH/B/avnTt3hoeZaf+SABBV3NADgYAEgKiyCLjrrruYM2cOjRs3VoCq5uB/4YUX8t5779GjRw+9t5UQABKhEgCCM++i/fLLLyUARJWPpV133XW89957tG/fHr/fj9fr1Ztzhs1s9rHL66+/nvfee4+2bdsq+FdCANh7l/pRJADEGT5E27Zt00kAccbZalZWFpdcckl4bLDWUdVduEAgwIMPPsi//vUvGjdurKy2kicA7L1LyYsEgDgLAVBaWqqNW5xRs1r79u15//33ueeee/D7/QpeVM59s8sprVu35u233+ahhx4iEAho6mIlBUBpaakEgASAqI462oEDB/QgiTPOYOPi4vjrX//K3Llzad26ddi+ljVb8XtmWRZ+v5+f/OQnLFu2jJEjR2rQUhX3rQMHDqh/SQJAnO1Z2iNHjoSVdCAQ0BsjzsiO9fv9XHfddSxfvpyrr74av9+PZVnqDagg609ISOCxxx7jvffeo1OnTqr3VwF7j9q2bRtHjhzRDBMJAHG22cimTZukpEW1BLeOHTsyb948Zs6cSdu2bfH5fOF/7+b3xs76L730UpYvX85vf/vbcP1fwb/qDsCmTZuwLEvvnQSAOFu2bNmiRkBRrU1tt956KytWrGDy5Mnh66ftjne3BH6v1xsO/B06dGDGjBm8//779O7d23XvR3U7TvaeJSQABGdnp61btw6fz6fNSFTbsTZ7mt0//vEPli9fzuWXXx4WB6ZpOjZziwz8Pp+PpKQkfve737Fq1SomTpyoAUrVdFPlunXrVLaUABBUg5321VdfhW/V0gMlqrO8FAgE6N+/P4sXL2bBggUMGDCAQCAQHifslGZB0zTLBP769etzyy23sHr1ah599FGaN28eLodIaJ9dwrJnzx6++uorlS0lAMTZCgDTNDl69Chr166VABDVng2bphk+3jZ8+HCWL1/OvHnzGDZsGECZZsFYC4y2gLF/Rp/PR2pqKnfddRerV6/mpZde4pxzzlFDZDULgLVr13L06FFM05QAkAAQ1VFTW79+vd4MUWNrzO4DMAyDq6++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";

	function nastavIkonu() {
		if (!IKONA_PNG) return;
		try {
			var data = $.NSData.alloc.initWithBase64EncodedStringOptions(IKONA_PNG, 0);
			var obr = $.NSImage.alloc.initWithData(data);
			$.NSApp.applicationIconImage = obr; // ikona v Docku za běhu
			var cesta = $.NSBundle.mainBundle.bundlePath.js;
			if (/\.app$/.test(cesta) && N.ikonaVerze !== 1) {
				// trvalá ikona aplikace ve Finderu a v Docku
				$.NSWorkspace.sharedWorkspace.setIconForFileOptions(obr, cesta, 0);
				N.ikonaVerze = 1; ulozNastaveni();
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
