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
	var VYCHOZI_LOKAL_CIL = $.NSHomeDirectory().js + '/Zakázky';
	var VYCHOZI_LOKAL_VZOR = $.NSHomeDirectory().js + '/Zakázky/0000-26-NAZEV-KLIENTA-nazev-projektu';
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

	// přístupový token Fakturoidu platí 2 hodiny – při 401 si vezmeme nový a dotaz zopakujeme
	function fakturoid(cesta) {
		fakturoidPrihlas();
		var o = http('GET', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken] });
		if (o.kod === 401) {
			fakturoidToken = null; fakturoidPrihlas();
			o = http('GET', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken] });
		}
		if (o.kod === 403) throw new Error('Fakturoid odmítl přístup (403) – uživatel API nemá oprávnění k fakturám.');
		if (o.kod < 200 || o.kod >= 300) throw new Error('Fakturoid vrátil chybu ' + o.kod + '.');
		return o.data;
	}

	function fakturoidPost(cesta, telo) {
		fakturoidPrihlas();
		var o = http('POST', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken], json: telo });
		if (o.kod === 401) {
			fakturoidToken = null; fakturoidPrihlas();
			o = http('POST', FAKTUROID + cesta, { headers: ['Authorization: Bearer ' + fakturoidToken], json: telo });
		}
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
	var OKNO = null;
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
					implementation: function () { try { stav.win.toolbar = $(); } catch (e) { log('fs toolbar: ' + e); } trida_fs(true); }
				},
				'windowWillExitFullScreen:': {
					types: ['void', ['id']],
					implementation: function () { trida_fs(false); }
				},
				'windowDidExitFullScreen:': {
					types: ['void', ['id']],
					implementation: function () { pridejListu(); rozmistiTlacitka(); }
				},
				'windowDidResize:': {
					types: ['void', ['id']],
					implementation: function () { rozmistiTlacitka(); }
				},
				'windowDidBecomeKey:': {
					types: ['void', ['id']],
					implementation: function () { rozmistiTlacitka(); }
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
		// tlačítka okna jako v aplikaci Claude: odsazená 20 px zleva a svisle na střed 52px záhlaví
		function rozmistiTlacitka() {
			try {
				if (!stav.win || (stav.win.styleMask & 16384)) return; // v celé obrazovce nic
				var vyskaOkna = stav.win.frame.size.height;
				for (var i = 0; i < 3; i++) {
					var b = stav.win.standardWindowButton(i);
					if (!b || b.isNil()) continue;
					var sv = b.superview;
					var bh = b.frame.size.height;
					var p = sv.convertPointFromView($.NSMakePoint(0, vyskaOkna - 26), $());
					var y = p.y - bh / 2; // střed tlačítka na středu záhlaví (platí pro obrácené i běžné souřadnice)
					b.setFrameOrigin($.NSMakePoint(20 + i * 20, Math.round(y)));
				}
			} catch (e) { log('tlačítka okna: ' + e); }
		}
		function trida_fs(ano) {
			try {
				stav.web.evaluateJavaScriptCompletionHandler("document.documentElement.classList." + (ano ? 'add' : 'remove') + "('fs');1", hotovo);
			} catch (e) { log('fs třída: ' + e); }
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
		var tahMenu = $[tahTrida].alloc.initWithFrame($.NSMakeRect(124, vyska - 52, 124, 52)); // za tlačítkem sbalení menu
		tahMenu.autoresizingMask = 8;
		obal.addSubview(tah);
		obal.addSubview(tahMenu);
		stav.tah = [tah, tahMenu];
		win.contentView = obal;
		web.loadHTMLStringBaseURL(html, $());
		stav.win = win;
		stav.web = web;
		OKNO = stav;
		hlavniMenu();
		try {
			$.NSAppleEventManager.sharedAppleEventManager.setEventHandlerAndSelectorForEventClassAndEventID(most, 'handleQuit:withReply:', 0x61657674, 0x71756974);
		} catch (e) { log('quit handler: ' + e); }
		$.NSApp.setActivationPolicy(0);
		if (!$.NSUserDefaults.standardUserDefaults.objectForKey('NSWindow Frame EyesHubOkno')) win.center;
		$.NSApp.activateIgnoringOtherApps(true);
		win.makeKeyAndOrderFront(null);
		rozmistiTlacitka();
		log('okno otevřeno: ' + titulek + ' (verze ' + ctx.verze + ')');
		$.NSApp.runModalForWindow(win);
		log('okno zavřeno');
		win.orderOut(null);
		return stav;
	}

	/* ── Nový projekt ── */

	var UI_APLIKACE = "<!DOCTYPE html>\n<html lang=\"cs\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n/* Inter (SIL OFL) – písmo webu maveb, vložené */\n@font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900; font-display: block; src: url(data:font/woff2;base64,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) format('woff2'); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }\n@font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900; font-display: block; src: url(data:font/woff2;base64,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) format('woff2'); unicode-range: U+0100-024F, U+2190-21FF; }\n/* Material Symbols Rounded (Google, Apache 2.0) – podmnožina použitých ikon, vložená přímo, funguje i offline */\n@font-face { font-family: 'Material Symbols Rounded'; font-style: normal; font-weight: 400 600; font-display: block; src: url(data:font/woff2;base64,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) format('woff2'); }\n:root {\n\tcolor-scheme: light;\n\t--bg: #fafafa; --karta: #fff; --text: #0a0a0a; --sede: #6b6b6b; --linka: #e8e8e8;\n\t--panel: #f2f2f2; --pole: #fff; --hover: rgba(0,0,0,.05); --mekke: #f7f7f7; --tl-hover: #f4f4f4;\n\t--hl-bg: #0071e3; --hl-fg: #fff; --hl-hover: #0062c4; --vyber: #e9f2fd; --vyber-text: #0062c4; --mark: #ffef9e;\n\t--loni: #e0e0e0; --av: #e8e8e8; --neutral: #d6d6d6; --slaby: #a8a8a8; --text2: #2a2a2a;\n\t--chyba-bg: #fdeeeb; --chyba-fg: #b8402e; --chyba-linka: #f6c6bd;\n\t--banner-bg: #fff7d1; --banner-linka: #ffe58a; --banner-fg: #6b5200;\n\t--ok-bg: #e9f4e6; --ok-fg: #3d7a33; --pill: #efefef; --pill-fg: #555; --stin: rgba(0,0,0,.12);\n\t--zluta: #FFDE66; --modra: #0071e3; --cervena: #EC614B; --zelena: #70B665; --ruzova: #FFBAC3; --fokus: #0071e3;\n\t--graf: #0071e3;\n}\nhtml.tmavy { color-scheme: dark;\n\t\t--bg: #0b0b0b; --karta: #161616; --text: #f5f5f5; --sede: #9a9a9a; --linka: #262626;\n\t\t--panel: #000; --pole: #111; --hover: rgba(255,255,255,.07); --mekke: #1a1a1a; --tl-hover: #1f1f1f;\n\t\t--hl-bg: #1a7ef0; --hl-fg: #fff; --hl-hover: #3a92f5; --vyber: #0e2840; --vyber-text: #6cb6ff; --mark: #5c4a00;\n\t\t--loni: #333; --av: #2a2a2a; --neutral: #3a3a3a; --slaby: #666; --text2: #d6d6d6;\n\t\t--chyba-bg: #3a1a14; --chyba-fg: #ff9e8c; --chyba-linka: #5e271d;\n\t\t--banner-bg: #2f2808; --banner-linka: #574a12; --banner-fg: #ffe27a;\n\t\t--ok-bg: #16290f; --ok-fg: #9ad48f; --pill: #262626; --pill-fg: #bdbdbd; --stin: rgba(0,0,0,.5);\n\t\t--graf: #2f8ff0;\n\t}\nhtml.tmavy .nav.aktivni { box-shadow: none; }\n* { box-sizing: border-box; }\nhtml, body { margin: 0; height: 100%; }\nbody {\n\tfont: 14px/1.45 Inter, -apple-system, BlinkMacSystemFont, \"Helvetica Neue\", sans-serif; font-feature-settings: \"cv11\", \"ss01\"; letter-spacing: -.005em;\n\tcolor: var(--text); background: var(--bg); -webkit-user-select: none; user-select: none;\n}\ninput, textarea { -webkit-user-select: text; user-select: text; }\n.appka { min-height: 100vh; }\nhtml { --menu: 248px; }\nhtml.sbalene { --menu: 68px; }\naside { position: fixed; left: 0; top: 0; bottom: 0; width: var(--menu); padding-top: 60px !important; transition: width .18s ease; overflow: hidden; background: var(--panel); border-right: 1px solid var(--linka); display: flex; flex-direction: column; padding: 18px 12px 14px; z-index: 20; }\n.znacka { display: flex; align-items: center; gap: 10px; padding: 4px 10px 18px; font-weight: 700; font-size: 15px; }\n.nav { white-space: nowrap; display: flex; align-items: center; gap: 9px; padding: 5px 10px; font-size: 13.5px; border-radius: 8px; cursor: pointer; color: var(--text); font-weight: 500; }\n.nav:hover { background: var(--hover); }\n.nav.aktivni { background: var(--karta); box-shadow: 0 1px 2px rgba(0,0,0,.06); }\n.ms { font-family: 'Material Symbols Rounded'; font-weight: normal; font-style: normal; font-size: 20px; line-height: 1; letter-spacing: normal; text-transform: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; white-space: nowrap; direction: ltr; -webkit-font-smoothing: antialiased; font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 20; flex: none; }\n.nav .ms { color: var(--sede); }\n.nav.aktivni .ms { color: var(--modra); font-variation-settings: 'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni .ms { font-variation-settings: 'FILL' 0, 'wght' 600, 'GRAD' 0, 'opsz' 20; }\n.akce-hlavni { display: flex; align-items: center; gap: 8px; padding: 7px 10px; font-size: 13.5px; border-radius: 8px; background: var(--hl-bg); color: var(--hl-fg); font-weight: 600; cursor: pointer; margin-bottom: 4px; white-space: nowrap; }\n.akce-hlavni:hover { background: var(--hl-hover); }\n.skupina { font-size: 11px; font-weight: 600; color: var(--sede); text-transform: uppercase; letter-spacing: .06em; padding: 14px 10px 6px; }\n.dole { margin-top: auto; }\n.menu-hlava { display: flex; align-items: center; gap: 10px; padding: 0 6px 12px 8px; height: 40px; }\n.menu-hlava .logo { display: inline-flex; flex: none; }\n.logo .l1 { fill: #000; } .logo .l2 { fill: #fff; }\nhtml.tmavy .logo .l1 { fill: #fff; } html.tmavy .logo .l2 { fill: #000; }\n.menu-hlava b { font-size: 15px; font-weight: 700; letter-spacing: -.01em; }\n.sbal { position: fixed; top: 12px; left: 86px; transition: left .3s cubic-bezier(.4,0,.2,1), background .15s, color .15s; z-index: 30; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 7px; color: var(--sede); cursor: pointer; flex: none; }\naside::before { content: ''; position: absolute; top: 51px; left: 0; right: 0; height: 1px; background: var(--linka); }\nhtml.fs .sbal { left: 18px; }\nhtml.fs.sbalene .horni { padding-left: 92px; }\nhtml.sbalene .nav { position: relative; }\nhtml.sbalene .pocet-menu { position: absolute; top: 1px; right: 6px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: #EA7B2C; color: #fff; font-size: 10px; font-weight: 700; line-height: 16px; text-align: center; margin: 0; }\nhtml.sbalene .pocet-menu.skryte { display: none; }\n.sbal:hover { background: var(--hover); color: var(--text); }\n.menu-sekce { border-top: 1px solid var(--linka); padding: 8px 0; }\naside > .menu-sekce:first-of-type { border-top: 0; padding-top: 4px; }\n.menu-sekce { display: flex; flex-direction: column; gap: 2px; }\n.menu-sekce .skupina { padding: 6px 10px 4px; }\n.nav kbd { margin-left: auto; font: 500 11px Inter, sans-serif; color: var(--slaby); border: 1px solid var(--linka); border-radius: 5px; padding: 1px 5px; }\n.nav.aktivni { box-shadow: 0 0 0 1px var(--linka), 0 1px 2px rgba(0,0,0,.05) !important; }\n.pocet-menu { margin-left: auto; font-size: 12px; color: var(--sede); font-variant-numeric: tabular-nums; }\n.uzivatel { border-top: 1px solid var(--linka); display: flex; align-items: center; gap: 10px; padding: 10px 6px 2px 6px; }\n.uzivatel .avatar { width: 34px; height: 34px; font-size: 12px; }\n.uzivatel .jm { font-weight: 600; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.uzivatel .detail { font-size: 11.5px; color: var(--sede); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\nhtml.sbalene aside .txt { display: none !important; }\nhtml.sbalene aside .nav, html.sbalene aside .akce-hlavni { justify-content: center; padding-left: 0; padding-right: 0; }\nhtml.sbalene .horni { left: 0; padding-left: 144px; z-index: 25; }\n.horni .logo { display: inline-flex; margin-right: 8px; }\nhtml.sbalene .uzivatel { justify-content: center; padding-left: 0; padding-right: 0; }\nmain { margin-left: var(--menu); transition: margin-left .18s ease; position: relative; min-height: 100vh; padding-top: 52px; }\n.horni { position: fixed; top: 0; left: var(--menu); transition: left .22s cubic-bezier(.4,0,.2,1), padding-left .22s cubic-bezier(.4,0,.2,1); right: 0; height: 52px; display: flex; align-items: center; padding: 0 24px; background: var(--bg); border-bottom: 1px solid var(--linka); z-index: 15; font-size: 14px; color: var(--sede); }\n.horni b { color: var(--text); font-weight: 600; }\n.horni .lomitko { margin: 0 10px; opacity: .5; }\n.obal { max-width: 1080px !important; }\n#vNovy .obal, #vNastaveni .obal, #vAktualizace .obal { max-width: 820px !important; }\n.obal { padding: 26px 32px 100px; max-width: 820px; margin: 0 auto; }\n.mrizka { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 14px; }\n.kpi .hodnota { font-size: 30px; font-weight: 700; letter-spacing: -.02em; margin: 4px 0 2px; }\n.kpi .popisek { color: var(--sede); font-size: 12px; }\n.trend { font-size: 12px; font-weight: 600; }\n.trend.nahoru { color: var(--zelena); } .trend.dolu { color: var(--cervena); } .trend.stejne { color: var(--sede); }\n.graf { display: flex; align-items: flex-end; gap: 10px; height: 170px; padding-top: 10px; }\n.graf .sl { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; justify-content: flex-end; }\n.graf .dvojice { display: flex; align-items: flex-end; gap: 3px; width: 100%; justify-content: center; flex: 1; }\n.graf .bar { width: 42%; border-radius: 5px 5px 2px 2px; background: var(--graf); min-height: 2px; position: relative; }\n.graf .bar.loni { background: var(--loni); }\n.graf .bar span { white-space: nowrap; position: absolute; top: -17px; left: 50%; transform: translateX(-50%); font-size: 11px; color: var(--sede); }\n.graf .mes { font-size: 11px; color: var(--sede); }\n.legenda { display: flex; gap: 14px; font-size: 12px; color: var(--sede); }\n.legenda i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }\n.dva { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }\n.tabulka { width: 100%; border-collapse: collapse; font-size: 13px; }\n.tabulka td { height: 48px; padding: 0; vertical-align: middle; border-bottom: 1px solid var(--linka); line-height: 1.3; }\n.tabulka tr:last-child td { border-bottom: 0; }\n.tabulka td.pr { text-align: right; color: var(--sede); font-variant-numeric: tabular-nums; }\n.tabulka .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: var(--sede); padding-right: 10px; white-space: nowrap; }\n.pruh { height: 5px; border-radius: 3px; background: var(--graf); margin-top: 4px; }\n.lide { display: flex; flex-wrap: wrap; gap: 8px; }\n.clovek { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--linka); border-radius: 999px; cursor: pointer; background: var(--pole); }\n.clovek .av { width: 24px; height: 24px; border-radius: 50%; background: var(--av); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; }\n.clovek.zvoleny { border-color: var(--hl-bg); background: var(--hl-bg); color: var(--hl-fg); }\n.clovek.zvoleny .av { background: var(--hl-fg); color: var(--hl-bg); }\n.banner { background: var(--banner-bg); border: 1px solid var(--banner-linka); color: var(--banner-fg); padding: 12px 14px; border-radius: 12px; margin-bottom: 14px; display: flex; align-items: center; gap: 12px; }\n.banner .tlacitko { margin-left: auto; padding: 8px 14px; }\n.stav { font-size: 12px; margin-top: 10px; min-height: 16px; }\n.stav.ok { color: var(--zelena); } .stav.ne { color: var(--chyba-fg); }\n.kod { font: 700 26px ui-monospace, Menlo, monospace; letter-spacing: .12em; background: var(--pole); border: 1px dashed var(--linka); border-radius: 10px; padding: 10px 16px; display: inline-block; -webkit-user-select: text; user-select: text; }\n.zmeny h4 { margin: 14px 0 6px; font-size: 13px; }\n.zmeny ul { margin: 0; padding-left: 18px; color: var(--text2); font-size: 13px; }\n.zmeny li { margin: 3px 0; }\n.pill { display: inline-block; font-size: 11px; padding: 2px 7px; border-radius: 20px; background: var(--pill); color: var(--pill-fg); margin-right: 6px; }\n.pill.pridano { background: var(--ok-bg); color: var(--ok-fg); } .pill.upraveno { background: var(--vyber); color: var(--vyber-text); } .pill.opraveno { background: var(--chyba-bg); color: var(--chyba-fg); }\nselect.pole { -webkit-appearance: none; appearance: none; }\n.filtry { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }\n.segment { display: inline-flex; align-items: center; gap: 2px; padding: 3px; background: var(--panel); border-radius: 10px; }\n.segment span.volba { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px; border-radius: 7px; cursor: pointer; font-size: 13px; font-weight: 500; color: var(--sede); white-space: nowrap; }\n.segment span.volba:hover { color: var(--text); }\n.segment span.volba.aktivni { background: var(--karta); color: var(--modra); box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 0 0 1px rgba(0,0,0,.03); }\n.segment .pocet { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 5px; font-size: 11px; font-weight: 700; background: var(--linka); color: var(--sede); font-variant-numeric: tabular-nums; }\n.segment .volba.aktivni .pocet { background: #EA7B2C; color: #fff; }\nhtml.tmavy .segment span.volba.aktivni { background: #262626; }\n.chip { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--linka); background: var(--pole); cursor: pointer; font-size: 13px; font-weight: 500; }\n.chip.aktivni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.chip .n { opacity: .6; margin-left: 4px; font-variant-numeric: tabular-nums; }\n.seznam { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; overflow: hidden; }\n.pr-radek { display: grid; grid-template-columns: 1fr 150px 130px 32px; gap: 12px; align-items: center; padding: 5px 14px; min-height: 38px; border-bottom: 1px solid var(--linka); cursor: pointer; }\n.pr-radek:hover { background: var(--mekke); }\n.kl-radek { grid-template-columns: minmax(0,1fr) 190px 140px 110px; }\n.kl-hlava { display: grid; grid-template-columns: minmax(0,1fr) 190px 140px 110px; gap: 12px; padding: 8px 14px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--sede); border-bottom: 1px solid var(--linka); background: var(--mekke); }\n.kl-hlava .vpravo, .kl-castka { text-align: right; }\n\n.pb-radek { grid-template-columns: minmax(0,1fr) 250px 130px 110px; }\n.pb-hlava { grid-template-columns: minmax(0,1fr) 250px 130px 110px; }\n.cerpani { display: flex; flex-direction: column; gap: 4px; min-width: 0; }\n.cerpani-hor { display: flex; align-items: baseline; gap: 8px; font-size: 12px; color: var(--sede); white-space: nowrap; }\n.cerpani-hor b { font-size: 13.5px; color: var(--text); font-variant-numeric: tabular-nums; }\n.cerpani-hor span { margin-left: auto; font-variant-numeric: tabular-nums; }\n.pruh-c { height: 6px; border-radius: 3px; background: var(--panel); overflow: hidden; }\n.pruh-c i { display: block; height: 100%; border-radius: 3px; background: var(--hl-bg); }\n.pruh-c.l75 i { background: #EA7B2C; } .pruh-c.l90 i { background: #EC614B; } .pruh-c.l100 i { background: #c94632; }\n.cerpani.l75 b { color: #EA7B2C; } .cerpani.l90 b, .cerpani.l100 b { color: #EC614B; }\n.bez-budgetu { font-size: 12px; color: var(--sede); }\n.naklik { text-align: right; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }\n.naklik small { display: block; font-size: 11px; font-weight: 500; color: var(--sede); }\n.zmena-sl { text-align: right; font-size: 12.5px; color: var(--sede); white-space: nowrap; }\n.notif { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border-bottom: 1px solid var(--linka); cursor: pointer; }\n.notif:last-child { border-bottom: 0; }\n.notif:hover { background: var(--mekke); }\n.notif .ikona-n { width: 32px; height: 32px; border-radius: 9px; display: flex; align-items: center; justify-content: center; flex: none; background: #fdf0e6; color: #EA7B2C; }\n.notif .ikona-n .ms { font-size: 19px; }\n.notif.p90 .ikona-n, .notif.p100 .ikona-n { background: #fdeeeb; color: #EC614B; }\nhtml.tmavy .notif .ikona-n { background: #3a2a1c; } html.tmavy .notif.p90 .ikona-n, html.tmavy .notif.p100 .ikona-n { background: #3a1f1c; }\n.notif .telo { flex: 1; min-width: 0; }\n.notif .titul { font-size: 13.5px; line-height: 1.35; }\n.notif .titul b { font-weight: 600; }\n.notif .pod { font-size: 12px; color: var(--sede); margin-top: 2px; }\n.notif .tecka-n { width: 8px; height: 8px; border-radius: 50%; background: var(--hl-bg); margin-top: 6px; flex: none; }\n.notif.precteno .tecka-n { visibility: hidden; }\n.notif.precteno .titul { color: var(--sede); }\n.toast { position: fixed; right: 20px; bottom: 20px; z-index: 50; background: var(--text); color: var(--bg); padding: 11px 14px 11px 12px; border-radius: 12px; font-size: 13px; font-weight: 500; display: flex; align-items: center; gap: 8px; box-shadow: 0 8px 30px rgba(0,0,0,.18); cursor: pointer; transform: translateY(20px); opacity: 0; pointer-events: none; transition: all .25s cubic-bezier(.4,0,.2,1); }\n.toast.vid { transform: none; opacity: 1; pointer-events: auto; }\n.toast .ms { font-size: 18px; color: #EA7B2C; }\n\n/* výkazy */\n.vk-klient { position: relative; margin-bottom: 14px; }\n.vk-proj { border-bottom: 1px solid var(--linka); }\n.vk-proj:last-child { border-bottom: 0; }\n.vk-hlava { display: grid; grid-template-columns: 22px minmax(0,1fr) auto 150px 150px; gap: 14px; align-items: center; padding: 10px 14px; min-height: 44px; }\n.vk-hlava input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--hl-bg); margin: 0; cursor: pointer; }\n.vk-stat { text-align: right; font-size: 12.5px; color: var(--sede); white-space: nowrap; font-variant-numeric: tabular-nums; }\n.vk-stat b { color: var(--text); font-weight: 600; }\n.vk-chybi { justify-self: end; display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: 7px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; background: #fdeeeb; color: #c94632; border: 0; font-family: inherit; }\n.vk-chybi .ms { font-size: 15px; width: 15px; height: 15px; }\n.vk-chybi.ok { background: var(--ok-bg); color: var(--ok-fg); cursor: default; }\nhtml.tmavy .vk-chybi { background: #3a1f1c; color: #ff9b90; }\n.vk-obdobi { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }\n.vk-obdobi .segment .volba { padding: 4px 9px; font-size: 12px; }\n.vk-obdobi input[type=date] { font: 12px inherit; font-family: inherit; padding: 4px 6px; border: 1px solid var(--linka); border-radius: 7px; background: var(--pole); color: var(--text); }\n.vk-detail { padding: 2px 14px 14px 50px; }\n.vk-z { display: grid; grid-template-columns: 120px 120px minmax(0,1fr) 54px minmax(0,1.4fr) auto; gap: 10px; align-items: center; padding: 6px 0; border-top: 1px dashed var(--linka); font-size: 12.5px; }\n.vk-z .sede { color: var(--sede); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.vk-z input { font: 13px inherit; font-family: inherit; padding: 6px 9px; border: 1px solid var(--linka); border-radius: 8px; background: var(--pole); color: var(--text); min-width: 0; }\n.vk-z input:focus { outline: 2px solid var(--hl-bg); outline-offset: -1px; }\n.vk-z button { font: 600 12px inherit; font-family: inherit; padding: 6px 11px; border-radius: 8px; border: 0; background: var(--hl-bg); color: var(--hl-fg); cursor: pointer; }\n.vk-z button:disabled { opacity: .5; cursor: default; }\n.vk-lista { position: sticky; bottom: 0; margin-top: 14px; display: flex; align-items: center; gap: 14px; padding: 12px 14px; background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; box-shadow: 0 -6px 24px var(--stin); }\n.vk-lista .info { flex: 1; font-size: 13px; color: var(--sede); }\n.vk-lista .info b { color: var(--text); }\n.a4-obal { display: flex; justify-content: center; padding: 6px 0 30px; }\n.a4 { width: 794px; min-height: 1123px; background: #fff; color: #111; box-shadow: 0 10px 40px rgba(0,0,0,.12); border-radius: 4px; padding: 45px 0; box-sizing: border-box; }\n.vk-ulozeno { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 10px; background: var(--ok-bg); color: var(--ok-fg); font-size: 13px; margin-bottom: 14px; }\n.vk-ulozeno .tlacitko { margin-left: auto; padding: 6px 12px; font-size: 12px; }\n/* samotný výkaz (náhled i PDF) */\n#tisk { display: none; }\n.vykaz { font-family: Inter, -apple-system, sans-serif; font-size: 10px; line-height: 1.45; color: #151515; padding: 0 45px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n.vykaz .vz-hlava { display: flex; align-items: flex-start; justify-content: space-between; padding-bottom: 18px; border-bottom: 2px solid #151515; }\n.vykaz .vz-hlava img { height: 30px; display: block; }\n.vykaz .vz-titul { text-align: right; }\n.vykaz .vz-titul h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -.02em; }\n.vykaz .vz-titul div { color: #777; margin-top: 2px; }\n.vykaz .vz-info { display: grid; grid-template-columns: 1fr 250px; gap: 26px; margin: 20px 0 24px; }\n.vykaz .vz-l { font-size: 8px; text-transform: uppercase; letter-spacing: .08em; color: #888; font-weight: 600; margin-bottom: 3px; }\n.vykaz .vz-klient { font-size: 14px; font-weight: 700; }\n.vykaz .vz-blok { margin-bottom: 12px; }\n.vykaz .vz-projekty { margin: 0; padding: 0; list-style: none; }\n.vykaz .vz-projekty li { display: flex; gap: 8px; padding: 2px 0; }\n.vykaz .vz-projekty .c { font-family: ui-monospace, Menlo, monospace; color: #0071e3; font-size: 9.5px; padding-top: 1px; }\n.vykaz .vz-projekty .h { margin-left: auto; color: #666; white-space: nowrap; font-variant-numeric: tabular-nums; }\n.vykaz .vz-souhrn { background: #f3f6fb; border-radius: 10px; padding: 14px 16px; align-self: start; }\n.vykaz .vz-souhrn .r { display: flex; justify-content: space-between; padding: 3px 0; color: #444; font-variant-numeric: tabular-nums; }\n.vykaz .vz-souhrn .r b { color: #151515; }\n.vykaz .vz-souhrn .celkem { border-top: 1px solid #d9e1ee; margin-top: 8px; padding-top: 9px; }\n.vykaz .vz-souhrn .celkem .l { font-size: 8px; text-transform: uppercase; letter-spacing: .08em; color: #555; font-weight: 600; }\n.vykaz .vz-souhrn .celkem .v { font-size: 22px; font-weight: 700; color: #0071e3; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }\n.vykaz .vz-souhrn .celkem .p { color: #777; font-size: 9px; }\n.vykaz .vz-pata, .vykaz .vz-info, .vykaz .vz-hlava { break-inside: avoid; }\n.vykaz h2 { font-size: 12px; margin: 18px 0 6px; display: flex; align-items: baseline; gap: 8px; break-after: avoid; }\n.vykaz h2 .c { font-family: ui-monospace, Menlo, monospace; font-size: 9.5px; font-weight: 600; color: #fff; background: #0071e3; border-radius: 4px; padding: 1px 5px; }\n.vykaz table { width: 100%; border-collapse: collapse; }\n.vykaz thead { display: table-header-group; }\n.vykaz th { text-align: left; font-size: 7.5px; text-transform: uppercase; letter-spacing: .08em; color: #888; font-weight: 600; padding: 5px 6px; border-bottom: 1px solid #ccc; }\n.vykaz td { padding: 5px 6px; border-bottom: 1px solid #ececec; vertical-align: top; }\n.vykaz tr { break-inside: avoid; }\n.vykaz td.n, .vykaz th.n { white-space: nowrap; font-variant-numeric: tabular-nums; }\n.vykaz td.r, .vykaz th.r { text-align: right; }\n.vykaz td .u { color: #888; }\n.vykaz tr.soucet td { border-bottom: 0; border-top: 1.5px solid #151515; font-weight: 700; padding-top: 6px; }\n.vykaz .vz-pata { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e3e3e3; color: #999; font-size: 8.5px; display: flex; justify-content: space-between; }\n@media print {\n\thtml, body { background: #fff !important; height: auto !important; overflow: visible !important; }\n\tbody > *:not(#tisk) { display: none !important; }\n\t#tisk { display: block !important; }\n}\n.raditko { display: inline-flex; align-items: center; gap: 2px; cursor: pointer; }\n.raditko.vpravo { justify-content: flex-end; }\n.raditko:hover { color: var(--text); }\n.raditko .ms { font-size: 16px; width: 16px; height: 16px; opacity: 0; transition: opacity .15s; }\n.raditko:hover .ms { opacity: .5; }\n.raditko.aktivni { color: var(--modra); }\n.raditko.aktivni .ms { opacity: 1; }\n.kl-castka { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }\n.kl-castka small { display: block; font-weight: 500; font-size: 11px; color: var(--sede); }\n.kl-castka small.nahoru { color: var(--zelena); } .kl-castka small.dolu { color: var(--cervena); }\n.aktivita { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12.5px; }\n.aktivita .ms { font-size: 16px; width: 16px; height: 16px; color: var(--sede); }\n.aktivita b { font-weight: 600; white-space: nowrap; }\n.aktivita span.t { color: var(--sede); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.kl-proj { justify-self: end; font-size: 12.5px; color: var(--sede); white-space: nowrap; }\n.kl-proj b { color: var(--text); }\n.znacka-mala { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 6px; font-size: 11px; font-weight: 600; margin-left: 6px; vertical-align: 1px; white-space: nowrap; }\n.znacka-mala.dluh { background: #fdeeeb; color: #c94632; }\n.znacka-mala.spi { background: var(--panel); color: var(--sede); }\n.znacka-mala.freelo { background: var(--vyber); color: var(--vyber-text); }\n.znacka-mala.ok { background: var(--ok-bg); color: var(--ok-fg); }\nhtml.tmavy .znacka-mala.dluh { background: #3a1f1c; color: #ff9b90; }\n.zpet { display: inline-flex; align-items: center; gap: 2px; color: var(--sede); cursor: pointer; font-size: 13px; font-weight: 500; margin-bottom: 10px; }\n.zpet:hover { color: var(--text); }\n.kl-podtitul { color: var(--sede); font-size: 13px; margin: -12px 0 16px; -webkit-user-select: text; user-select: text; }\n.mrizka.ctyri { grid-template-columns: repeat(4, 1fr); }\n.kpi .hodnota.mensi { font-size: 24px; }\n.roky { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }\n.roky span { font-size: 12px; color: var(--sede); background: var(--panel); border-radius: 6px; padding: 3px 8px; font-variant-numeric: tabular-nums; }\n.roky b { color: var(--text); font-weight: 600; }\n.tabulka tr.klik { cursor: pointer; }\n.tabulka tr.klik:hover td { background: var(--mekke); }\n.tabulka td.vpravo { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n.tecka { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--zelena); margin-right: 7px; vertical-align: 1px; }\n.tecka.archiv { background: var(--slaby); }\n.nacitani-blok { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 46px 20px; color: var(--sede); font-size: 13px; }\n.pr-radek:last-child { border-bottom: 0; }\n.termin { display: inline-flex; align-items: center; gap: 4px; justify-self: start; height: 22px; box-sizing: border-box; font-size: 12px; line-height: 1; font-weight: 600; padding: 0 8px; border-radius: 6px; border: 1px solid var(--linka); color: var(--sede); white-space: nowrap; font-variant-numeric: tabular-nums; }\n.termin .ms { font-size: 14px; width: 14px; height: 14px; }\n.termin.po { background: #fdeeeb; border-color: #f5b3a7; color: #c94632; }\n.termin.dnes { background: #fff4dc; border-color: #f2cf86; color: #9a6300; }\n.termin.cas { background: var(--vyber); border-color: #a8cdf5; color: var(--vyber-text); }\n.termin.hotovo { opacity: .55; }\nhtml.tmavy .termin.po { background: #3a1f1c; border-color: #6a2d27; color: #ff9b90; }\nhtml.tmavy .termin.dnes { background: #352c18; border-color: #5c4a1f; color: #f1d48d; }\nhtml.tmavy .termin.cas { border-color: #2a5878; }\n.razeni { margin-left: auto; font-size: 12px; color: var(--sede); display: flex; gap: 4px; align-items: center; }\n.razeni span { cursor: pointer; padding: 4px 8px; border-radius: 6px; }\n.razeni span.aktivni { background: var(--karta); color: var(--text); box-shadow: 0 0 0 1px var(--linka); }\n.pr-nazev { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 22px; }\n.pr-kontakt { color: var(--sede); font-size: 11.5px; line-height: 1.2; margin-top: -1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.pr-resitel { color: var(--sede); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.stav-sel { font: 600 12px inherit; font-family: inherit; border: 0; border-radius: 999px; padding: 5px 10px; cursor: pointer; -webkit-appearance: none; appearance: none; width: 100%; text-align: center; }\n.st-Poptavky { background: var(--vyber); color: var(--vyber-text); }\n.st-Zpracovavame { background: var(--zluta); color: #3d3000; }\n.st-Odeslano { background: var(--ruzova); color: #6e1f2b; }\n.st-Vyhrano { background: var(--ok-bg); color: var(--ok-fg); }\n.st-Ztraceno { background: var(--pill); color: var(--pill-fg); }\nhtml.tmavy .st-Zpracovavame { background: #4a3d0a; color: #FFDE66; }\nhtml.tmavy .st-Odeslano { background: #4a2229; color: #FFBAC3; }\n.pr-detail { padding: 4px 16px 16px 16px; border-bottom: 1px solid var(--linka); background: var(--mekke); font-size: 13px; }\n.pr-detail .popis-ulohy { max-height: 320px; overflow: auto; -webkit-user-select: text; user-select: text; line-height: 1.55; }\n.pr-detail .popis-ulohy p { margin: 0 0 6px; }\n.ikona-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 8px; color: var(--sede); }\n.ikona-btn:hover { background: var(--hover); color: var(--text); }\n.web-stitek { display: inline-flex; align-items: center; height: 22px; box-sizing: border-box; vertical-align: middle; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; padding: 0 7px; border-radius: 6px; background: var(--zluta); color: #3a2a00; margin-left: 6px; vertical-align: 1px; }\n.avatar { position: relative; width: 24px; height: 24px; border-radius: 50%; flex: none; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; color: #fff; background: var(--neutral); overflow: hidden; vertical-align: middle; }\n.avatar.foto { background: transparent !important; color: transparent; }\n.avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 50%; }\n.osoba { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }\n.osoba span.jm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.stitky { display: inline-flex; gap: 4px; flex-wrap: wrap; margin-left: 8px; vertical-align: middle; }\n.fstitek { display: inline-flex; align-items: center; height: 22px; box-sizing: border-box; font-size: 12px; font-weight: 500; line-height: 1; padding: 0 8px; border-radius: 6px; border: 1px solid currentColor; white-space: nowrap; }\nh2 { font-size: 22px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\nheader { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }\n.oci { display: grid; grid-template-columns: 9px 9px; gap: 3px; }\n.oci i { width: 9px; height: 9px; border-radius: 50%; display: block; }\nh1 { font-size: 20px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\n.verze { color: var(--sede); font-size: 12px; margin-left: auto; }\n.cislo { font: 600 13px/1 ui-monospace, \"SF Mono\", Menlo, monospace; background: var(--hl-bg); color: var(--hl-fg); padding: 7px 10px; border-radius: 8px; }\n.karta { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; margin-bottom: 14px; }\nlabel.popis { display: block; font-weight: 600; margin: 0 0 6px; }\n.napoveda { color: var(--sede); font-size: 12px; margin-top: 5px; }\n.pole { width: 100%; font: inherit; padding: 10px 12px; border: 1px solid var(--linka); border-radius: 10px; background: var(--pole); color: var(--text); outline: none; transition: border-color .12s, box-shadow .12s; }\n.pole:focus { border-color: var(--fokus); box-shadow: 0 0 0 3px rgba(26,163,232,.18); }\n.radek { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n.radek3 { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 12px; }\n.mezera { height: 14px; }\n.hledani { position: relative; }\n.hledani .pole { padding-left: 34px; }\n.lupa { position: absolute; left: 12px; top: 11px; width: 14px; height: 14px; border: 2px solid var(--sede); border-radius: 50%; }\n.lupa:after { content: \"\"; position: absolute; width: 2px; height: 6px; background: var(--sede); right: -4px; bottom: -6px; transform: rotate(-45deg); }\n.naseptavac { position: absolute; left: 0; right: 0; top: calc(100% + 6px); background: var(--karta); border: 1px solid var(--linka); border-radius: 12px; box-shadow: 0 12px 32px var(--stin); overflow: hidden; z-index: 10; max-height: 420px; overflow-y: auto; display: none; }\n.naseptavac.otevreny { display: block; }\n.polozka { display: flex; align-items: baseline; gap: 10px; padding: 9px 14px; cursor: pointer; }\n.polozka .jm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.polozka .ico { color: var(--sede); font: 12px ui-monospace, Menlo, monospace; }\n.polozka.aktivni { background: var(--vyber); }\n.polozka mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 1px; }\n.polozka.nova { border-top: 1px solid var(--linka); color: var(--modra); font-weight: 600; }\n.prazdne { padding: 12px 14px; color: var(--sede); }\n.vybrany { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--linka); border-radius: 10px; background: var(--mekke); }\n.vybrany .jm { font-weight: 600; }\n.vybrany .detail { color: var(--sede); font-size: 12px; }\n.odkaz { color: var(--modra); cursor: pointer; font-weight: 500; margin-left: auto; white-space: nowrap; }\n.tlacitko { font: 600 14px/1 inherit; font-family: inherit; padding: 11px 18px; border-radius: 10px; border: 1px solid var(--linka); background: var(--pole); color: var(--text); cursor: pointer; }\n.tlacitko:hover { background: var(--tl-hover); }\n.tlacitko.hlavni { background: var(--hl-bg); color: var(--hl-fg); border-color: var(--hl-bg); }\n.tlacitko.hlavni:hover { background: var(--hl-hover); }\n.tlacitko:disabled { opacity: .35; cursor: default; }\n.tlacitka { display: flex; gap: 10px; justify-content: flex-end; margin-top: 14px; }\n.nahled { font-size: 13px; }\n.nahled dt { color: var(--sede); font-size: 12px; margin-top: 10px; }\n.nahled dt:first-child { margin-top: 0; }\n.nahled dd { margin: 2px 0 0; font-family: ui-monospace, \"SF Mono\", Menlo, monospace; font-size: 12.5px; word-break: break-all; }\n.nahled dd .cesta { color: var(--sede); }\n.lista { position: sticky; bottom: 0; background: var(--bg); border-top: 1px solid var(--linka); padding: 14px 26px; display: flex; align-items: center; gap: 12px; }\n.lista .info { color: var(--sede); font-size: 12px; flex: 1; }\n.chyba { background: var(--chyba-bg); color: var(--chyba-fg); border: 1px solid var(--chyba-linka); padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; display: none; white-space: pre-wrap; -webkit-user-select: text; user-select: text; }\n.chyba.vid { display: block; }\n.nacitani { position: fixed; top: 52px; bottom: 0; right: 0; left: var(--menu); background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; color: var(--sede); z-index: 50; }\n.oko { --v: 40px; width: var(--v); height: var(--v); border-radius: 50%; background: #000; position: relative; flex: none; }\n.oko::before { content: \"\"; position: absolute; inset: 13.2%; border-radius: 50%; background: #fff; }\n.oko i { position: absolute; left: 50%; top: 50%; width: 31.3%; height: 31.3%; margin: -15.65% 0 0 -15.65%; border-radius: 50%; background: #000; animation: zornice 1.1s linear infinite; }\n@keyframes zornice { from { transform: rotate(0deg) translateX(calc(var(--v) * .17)); } to { transform: rotate(360deg) translateX(calc(var(--v) * .17)); } }\nhtml.tmavy .oko { background: #fff; }\nhtml.tmavy .oko::before { background: #000; }\nhtml.tmavy .oko i { background: #fff; }\n.oci-anim { display: flex; gap: 8px; }\n.oci-anim i { width: 14px; height: 14px; border-radius: 50%; animation: skok 1s infinite ease-in-out; }\n.oci-anim i:nth-child(2) { animation-delay: .12s; } .oci-anim i:nth-child(3) { animation-delay: .24s; } .oci-anim i:nth-child(4) { animation-delay: .36s; }\n@keyframes skok { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }\n.skryte { display: none !important; }\n.kroky { list-style: none; padding: 0; margin: 0; }\n.kroky li { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--linka); }\n.kroky li:last-child { border-bottom: 0; }\n.znak { width: 22px; height: 22px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #fff; background: var(--neutral); }\n.znak.bezi { background: transparent; border: 2px solid var(--modra); border-right-color: transparent; animation: toc .8s linear infinite; }\n.znak.ok { background: var(--zelena); } .znak.ne { background: var(--cervena); } .znak.preskoceno { background: var(--slaby); }\n@keyframes toc { to { transform: rotate(360deg); } }\n.kroky .pozn { color: var(--sede); font-size: 12px; -webkit-user-select: text; user-select: text; }\n.seznam-slozek { max-height: 220px; overflow-y: auto; border: 1px solid var(--linka); border-radius: 10px; margin-top: 10px; }\n.seznam-slozek .polozka { padding: 7px 12px; }\n.stitek { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 20px; background: var(--vyber); color: var(--vyber-text); margin-left: 6px; }\n</style>\n</head>\n<body>\n<div class=\"appka\">\n<span class=\"sbal\" id=\"mSbal\" title=\"Sbalit menu\"><span class=\"ms\">&#xf717;</span></span>\n<aside id=\"menu\">\n\t<div class=\"menu-sekce\">\n\t\t<div class=\"nav\" id=\"mHledat\" title=\"Rychlé hledání (⌘K)\"><span class=\"ms\">&#xe8b6;</span><span class=\"txt\">Rychlé hledání</span><kbd class=\"txt\">⌘K</kbd></div>\n\t</div>\n\t<div class=\"menu-sekce\">\n\t\t<div class=\"akce-hlavni\" id=\"mNovy\" title=\"Založit nový projekt\"><span class=\"ms\">&#xe145;</span><span class=\"txt\">Založit nový projekt</span></div>\n\t\t<div class=\"nav\" id=\"mPoptavky\" title=\"Poptávky\"><span class=\"ms\">&#xe156;</span><span class=\"txt\">Poptávky</span><span class=\"pocet-menu skryte\" id=\"mPoptavkyPocet\"></span></div>\n\t\t<div class=\"nav\" id=\"mPalubovka\" title=\"Palubovka\"><span class=\"ms\">&#xe9e4;</span><span class=\"txt\">Palubovka</span></div>\n\t\t<div class=\"nav\" id=\"mVykazy\" title=\"Výkazy\"><span class=\"ms\">&#xef6e;</span><span class=\"txt\">Výkazy</span></div>\n\t\t<div class=\"nav\" id=\"mNotifikace\" title=\"Notifikace\"><span class=\"ms\">&#xe7f4;</span><span class=\"txt\">Notifikace</span><span class=\"pocet-menu skryte\" id=\"mNotifikacePocet\"></span></div>\n\t</div>\n\t<div class=\"menu-sekce\">\n\t\t<div class=\"skupina txt\">Menu</div>\n\t\t<div class=\"nav aktivni\" id=\"mPrehled\" title=\"Dashboard\"><span class=\"ms\">&#xe66b;</span><span class=\"txt\">Dashboard</span></div>\n\t\t<div class=\"nav\" id=\"mKlienti\" title=\"Klienti\"><span class=\"ms\">&#xe7ef;</span><span class=\"txt\">Klienti</span></div>\n\t</div>\n\t<div class=\"dole\">\n\t\t<div class=\"menu-sekce\">\n\t\t\t<div class=\"nav\" id=\"mNastaveni\" title=\"Nastavení\"><span class=\"ms\">&#xe8b8;</span><span class=\"txt\">Nastavení</span></div>\n\t\t\t<div class=\"nav\" id=\"mTema\" title=\"Vzhled\"><span class=\"ms\" id=\"mTemaIk\">&#xeb37;</span><span class=\"txt\" id=\"mTemaTxt\">Vzhled: automaticky</span></div>\n\t\t\t<div class=\"nav\" id=\"mAktualizace\" title=\"Centrum aktualizací\"><span class=\"ms\">&#xe8d7;</span><span class=\"txt\">Centrum aktualizací</span><span class=\"stitek skryte txt\" id=\"mNova\" style=\"margin-left:auto;white-space:nowrap\">nová</span></div>\n\t\t</div>\n\t\t<div class=\"uzivatel\" id=\"mUzivatel\">\n\t\t\t<span id=\"mAvatar\"></span>\n\t\t\t<div class=\"txt\" style=\"min-width:0\"><div class=\"jm\" id=\"mJmeno\">Eyes Hub</div><div class=\"detail\" id=\"verze\"></div></div>\n\t\t</div>\n\t</div>\n</aside>\n<div class=\"horni\"><span class=\"logo\"><svg viewBox=\"0 0 28 28\" width=\"20\" height=\"20\" aria-hidden=\"true\"><rect class=\"l1\" width=\"28\" height=\"28\" rx=\"7\"/><circle class=\"l2\" cx=\"14\" cy=\"14\" r=\"6.4\"/><circle class=\"l1\" cx=\"15.3\" cy=\"12.9\" r=\"2.7\"/></svg></span><span>Eyes Hub</span><span class=\"lomitko\">/</span><b id=\"drobek\">Dashboard</b></div>\n<main id=\"hlavni\">\n<section id=\"vPrehled\">\n\t<div class=\"obal\">\n\t\t<header><h2 id=\"pozdrav\">Přehled</h2><span class=\"verze\" id=\"prehledStav\"></span><button class=\"tlacitko\" id=\"obnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"chybaPrehled\"></div>\n\t\t<div class=\"banner skryte\" id=\"msBanner\">Nejsi přihlášený k Microsoft 365 – bez toho se nezaloží složka na SharePointu.<button class=\"tlacitko\" id=\"msBannerBtn\">Přihlásit</button></div>\n\t\t<div class=\"mrizka\">\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty tento měsíc</div><div class=\"hodnota\" id=\"kMesic\">–</div><div class=\"trend\" id=\"tMesic\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Nové projekty letos</div><div class=\"hodnota\" id=\"kRok\">–</div><div class=\"trend\" id=\"tRok\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Počet zakázek letos</div><div class=\"hodnota\" id=\"kZakazky\">–</div><div class=\"trend\" id=\"tZakazky\"></div></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;margin-bottom:6px\">\n\t\t\t\t<label class=\"popis\" style=\"margin:0\">Nové projekty ve Freelu po měsících</label>\n\t\t\t\t<div class=\"legenda\" style=\"margin-left:auto\"><span><i style=\"background:var(--graf)\"></i>posledních 12 měsíců</span><span><i style=\"background:var(--loni)\"></i>o rok dříve</span></div>\n\t\t\t</div>\n\t\t\t<div class=\"graf\" id=\"graf\"></div>\n\t\t</div>\n\t\t<div class=\"dva\">\n\t\t\t<div class=\"karta\"><label class=\"popis\">Nejčastější klienti letos</label><table class=\"tabulka\" id=\"topKlienti\"></table></div>\n\t\t\t<div class=\"karta\"><label class=\"popis\">Poslední zakázky</label><table class=\"tabulka\" id=\"posledni\"></table></div>\n\t\t</div>\n\t</div>\n</section>\n<section id=\"vNovy\" class=\"skryte\">\n<div class=\"nacitani skryte\" id=\"nacitani\">\n\t<div class=\"oko\"><i></i></div>\n\t<div id=\"nacitaniText\">Načítám číslo projektu a klienty…</div>\n</div>\n\n<div class=\"obal\">\n\t<header>\n\t\t<h1 id=\"nadpis\">Nový projekt</h1>\n\t\t<span class=\"cislo\" id=\"cislo\">—</span>\n\t</header>\n\n\t<div class=\"chyba\" id=\"chyba\"></div>\n\n\t<!-- FORMULÁŘ -->\n\t<section id=\"formular\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"nazev\">Název zakázky</label>\n\t\t\t<input class=\"pole\" id=\"nazev\" placeholder=\"např. Stánek PIXLIP Thermia\" autocomplete=\"off\">\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"hledat\">Klient</label>\n\t\t\t<div id=\"hledaniObal\" class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"hledat\" placeholder=\"Hledej podle názvu nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t\t<div class=\"naseptavac\" id=\"naseptavac\"></div>\n\t\t\t</div>\n\t\t\t<div id=\"vybranyObal\" class=\"skryte\">\n\t\t\t\t<div class=\"vybrany\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<div class=\"jm\" id=\"vybranyJmeno\"></div>\n\t\t\t\t\t\t<div class=\"detail\" id=\"vybranyDetail\"></div>\n\t\t\t\t\t</div>\n\t\t\t\t\t<span class=\"odkaz\" id=\"zmenitKlienta\">Změnit</span>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"kratky\">Krátký název klienta</label>\n\t\t\t\t<input class=\"pole\" id=\"kratky\" autocomplete=\"off\">\n\t\t\t\t<div class=\"napoveda\">Použije se v tabulce, v názvu projektu ve Freelu a na SharePointu.</div>\n\t\t\t</div>\n\n\t\t\t<!-- nový klient -->\n\t\t\t<div id=\"novyKlient\" class=\"skryte\">\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<label class=\"popis\" for=\"nkIco\">IČO</label>\n\t\t\t\t\t\t<input class=\"pole\" id=\"nkIco\" placeholder=\"8 číslic\" autocomplete=\"off\" inputmode=\"numeric\">\n\t\t\t\t\t</div>\n\t\t\t\t\t<div style=\"display:flex;align-items:flex-end\">\n\t\t\t\t\t\t<button class=\"tlacitko\" id=\"nkAres\">Načíst z ARES</button>\n\t\t\t\t\t</div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"nkNazev\">Oficiální název</label>\n\t\t\t\t<input class=\"pole\" id=\"nkNazev\" autocomplete=\"off\">\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek3\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkUlice\">Ulice</label><input class=\"pole\" id=\"nkUlice\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkMesto\">Město</label><input class=\"pole\" id=\"nkMesto\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkPsc\">PSČ</label><input class=\"pole\" id=\"nkPsc\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkDic\">DIČ</label><input class=\"pole\" id=\"nkDic\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkEmail\">E-mail pro faktury</label><input class=\"pole\" id=\"nkEmail\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"tlacitka\">\n\t\t\t\t\t<button class=\"tlacitko\" id=\"nkZrusit\">Zpět</button>\n\t\t\t\t\t<button class=\"tlacitko hlavni\" id=\"nkUlozit\">Uložit do Fakturoidu</button>\n\t\t\t\t</div>\n\t\t\t</div>\n\t\t</div>\n\n\t\t<div class=\"karta\" id=\"tymKarta\">\n\t\t\t<label class=\"popis\">Spolupracovníci z Creative Lab</label>\n\t\t\t<div class=\"lide\" id=\"tym\"></div>\n\t\t\t<div class=\"napoveda\">Vybraní lidé se přidají do projektu ve Freelu. Ty a kapitán jste v projektu vždy.</div>\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"budget\">Budget <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<div style=\"position:relative\">\n\t\t\t\t<input class=\"pole\" id=\"budget\" placeholder=\"0\" autocomplete=\"off\" inputmode=\"numeric\" style=\"padding-right:44px\">\n\t\t\t\t<span style=\"position:absolute;right:14px;top:10px;color:var(--sede)\">Kč</span>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">Bez DPH. Čerpá se podle natrackovaných hodin a sazby v projektu.</div>\n\t\t</div>\n\n\t\t<div class=\"karta nahled\">\n\t\t\t<label class=\"popis\">Co se založí</label>\n\t\t\t<dl id=\"nahled\"></dl>\n\t\t</div>\n\t</section>\n\n\t<!-- SLOŽKA KLIENTA NENALEZENA -->\n\t<section id=\"slozkaKlienta\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" id=\"skTitulek\"></label>\n\t\t\t<div class=\"napoveda\" id=\"skText\" style=\"margin:0 0 12px\"></div>\n\t\t\t<button class=\"tlacitko hlavni\" id=\"skNova\"></button>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"skHledat\" placeholder=\"…nebo vyber existující složku\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t</div>\n\t\t\t<div class=\"seznam-slozek\" id=\"skSeznam\"></div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko\" id=\"skZpet\">Zpět k formuláři</button></div>\n\t\t</div>\n\t</section>\n\n\t<!-- PRŮBĚH -->\n\t<section id=\"prubeh\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<ul class=\"kroky\" id=\"kroky\"></ul>\n\t\t</div>\n\t\t<div class=\"tlacitka\" id=\"vysledekTlacitka\"></div>\n\t</section>\n</div>\n\n<div class=\"lista\" id=\"lista\">\n\t<div class=\"info\" id=\"listaInfo\">Vyplň název zakázky a vyber klienta.</div>\n\t<button class=\"tlacitko\" id=\"zavrit\">Zrušit</button>\n\t<button class=\"tlacitko hlavni\" id=\"zalozit\" disabled>Založit projekt</button>\n</div>\n\n</section>\n<section id=\"vKlienti\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Klienti</h2><span class=\"verze\" id=\"klStav\"></span><button class=\"tlacitko\" id=\"klObnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"klChyba\"></div>\n\t\t<div class=\"mrizka\" id=\"klKpi\">\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Vyfakturováno letos (bez DPH)</div><div class=\"hodnota mensi\" id=\"klKLetos\">–</div><div class=\"trend\" id=\"klTLetos\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Klienti s aktivitou letos</div><div class=\"hodnota mensi\" id=\"klKAktivni\">–</div><div class=\"trend stejne\" id=\"klTAktivni\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Neuhrazeno</div><div class=\"hodnota mensi\" id=\"klKDluh\">–</div><div class=\"trend\" id=\"klTDluh\"></div></div>\n\t\t</div>\n\t\t<div class=\"filtry\" id=\"klFiltry\"></div>\n\t\t<div class=\"hledani\" style=\"margin-bottom:12px\"><span class=\"lupa\"></span><input class=\"pole\" id=\"klHledat\" placeholder=\"Hledat klienta podle názvu nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\"></div>\n\t\t<div class=\"seznam\" id=\"klSeznam\"></div>\n\t</div>\n</section>\n<section id=\"vKlient\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<span class=\"zpet\" id=\"klZpet\"><span class=\"ms\">&#xe5c4;</span>Klienti</span>\n\t\t<header><h2 id=\"kdNazev\">Klient</h2>\n\t\t\t<span style=\"margin-left:auto;display:flex;gap:8px\">\n\t\t\t\t<button class=\"tlacitko\" id=\"kdFakturoid\" style=\"padding:8px 12px;font-size:13px;display:inline-flex;align-items:center;gap:5px\"><span class=\"ms\" style=\"font-size:17px\">&#xe895;</span>Fakturoid</button>\n\t\t\t\t<button class=\"tlacitko hlavni\" id=\"kdNovy\" style=\"padding:8px 14px 8px 10px;font-size:13px;display:inline-flex;align-items:center;gap:5px\"><span class=\"ms\" style=\"font-size:18px\">&#xe145;</span>Založit projekt</button>\n\t\t\t</span>\n\t\t</header>\n\t\t<div class=\"kl-podtitul\" id=\"kdPodtitul\"></div>\n\t\t<div class=\"chyba\" id=\"kdChyba\"></div>\n\t\t<div id=\"kdObsah\"></div>\n\t</div>\n</section>\n<section id=\"vPalubovka\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Palubovka</h2><span class=\"verze\" id=\"pbStav\"></span><button class=\"tlacitko\" id=\"pbObnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"pbChyba\"></div>\n\t\t<div class=\"mrizka ctyri\">\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Aktivní projekty</div><div class=\"hodnota mensi\" id=\"pbK1\">–</div><div class=\"trend stejne\" id=\"pbT1\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Čerpání nad 75 %</div><div class=\"hodnota mensi\" id=\"pbK2\">–</div><div class=\"trend stejne\" id=\"pbT2\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Přečerpané</div><div class=\"hodnota mensi\" id=\"pbK3\">–</div><div class=\"trend stejne\" id=\"pbT3\"></div></div>\n\t\t\t<div class=\"karta kpi\"><div class=\"popisek\">Naklikáno celkem</div><div class=\"hodnota mensi\" id=\"pbK4\">–</div><div class=\"trend stejne\" id=\"pbT4\"></div></div>\n\t\t</div>\n\t\t<div class=\"filtry\" id=\"pbFiltry\"></div>\n\t\t<div class=\"hledani\" style=\"margin-bottom:12px\"><span class=\"lupa\"></span><input class=\"pole\" id=\"pbHledat\" placeholder=\"Hledat projekt nebo klienta…\" autocomplete=\"off\" spellcheck=\"false\"></div>\n\t\t<div class=\"seznam\" id=\"pbSeznam\"></div>\n\t</div>\n</section>\n<section id=\"vNotifikace\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Notifikace</h2><button class=\"tlacitko\" id=\"ntVse\" style=\"margin-left:auto;padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe877;</span>Označit vše jako přečtené</button></header>\n\t\t<div class=\"napoveda\" style=\"margin:-8px 0 14px\">Upozornění, když projekt vyčerpá 75 %, 90 % a 100 % budgetu. Kontroluje se při otevření aplikace a pak každých 20 minut.</div>\n\t\t<div class=\"filtry\" id=\"ntFiltry\"></div>\n\t\t<div class=\"seznam\" id=\"ntSeznam\"></div>\n\t</div>\n</section>\n<section id=\"vVykazy\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<div id=\"vkVyber\">\n\t\t\t<header><h2>Výkazy</h2></header>\n\t\t\t<div class=\"napoveda\" style=\"margin:-8px 0 14px\">Vyber klienta, zaškrtni projekty a období. Výkaz půjde připravit, až budou mít všechny záznamy poznámku.</div>\n\t\t\t<div class=\"vk-klient hledani\"><span class=\"lupa\"></span><input class=\"pole\" id=\"vkHledat\" placeholder=\"Klient – název nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\"><div class=\"naseptavac\" id=\"vkNaseptavac\"></div></div>\n\t\t\t<div class=\"chyba\" id=\"vkChyba\"></div>\n\t\t\t<div id=\"vkObsah\"></div>\n\t\t</div>\n\t\t<div id=\"vkNahled\" class=\"skryte\">\n\t\t\t<span class=\"zpet\" id=\"vkZpet\"><span class=\"ms\">&#xe5c4;</span>Zpět k výběru</span>\n\t\t\t<header><h2>Náhled výkazu</h2><button class=\"tlacitko hlavni\" id=\"vkUlozit\" style=\"margin-left:auto;padding:8px 16px;font-size:13px\">Uložit PDF</button></header>\n\t\t\t<div id=\"vkUlozeno\"></div>\n\t\t\t<div class=\"a4-obal\"><div class=\"a4\" id=\"vkA4\"></div></div>\n\t\t</div>\n\t</div>\n</section>\n<div class=\"toast\" id=\"toast\"><span class=\"ms\">&#xe7f4;</span><span id=\"toastText\"></span></div>\n<section id=\"vPoptavky\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Poptávky</h2><span class=\"verze\" id=\"popStav\"></span><button class=\"tlacitko\" id=\"popObnovit\" style=\"padding:6px 12px 6px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px\"><span class=\"ms\" style=\"font-size:18px\">&#xe5d5;</span>Obnovit</button></header>\n\t\t<div class=\"chyba\" id=\"popChyba\"></div>\n\t\t<div class=\"filtry\" id=\"popFiltry\"></div>\n\t\t<div class=\"hledani\" style=\"margin-bottom:12px\"><span class=\"lupa\"></span><input class=\"pole\" id=\"popHledat\" placeholder=\"Hledat v poptávkách…\" autocomplete=\"off\" spellcheck=\"false\"></div>\n\t\t<div class=\"seznam\" id=\"popSeznam\"></div>\n\t\t<div class=\"tlacitka\" style=\"justify-content:center\"><button class=\"tlacitko skryte\" id=\"popDalsi\">Načíst starší</button></div>\n\t</div>\n</section>\n\n<section id=\"vNastaveni\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Nastavení</h2></header>\n\t\t<div class=\"banner skryte\" id=\"nastBanner\">Pro zakládání projektů ještě dokonči nastavení níže.</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Freelo</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloEmail\" style=\"font-weight:500\">Přihlašovací e-mail</label><input class=\"pole\" id=\"sFreeloEmail\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFreeloKlic\" style=\"font-weight:500\">API klíč</label><input class=\"pole\" id=\"sFreeloKlic\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">API klíč najdeš ve Freelu v Nastavení profilu → API. Ukládá se do Klíčenky.</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sSablona\" style=\"font-weight:500\">Šablona nového projektu</label>\n\t\t\t<select class=\"pole\" id=\"sSablona\"></select>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"freelo\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-freelo\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Fakturoid</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sFakId\" style=\"font-weight:500\">Client ID</label><input class=\"pole\" id=\"sFakId\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sFakSecret\" style=\"font-weight:500\">Client Secret</label><input class=\"pole\" id=\"sFakSecret\" type=\"password\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sFakSlug\" style=\"font-weight:500\">Účet <span style=\"font-weight:400;color:var(--sede)\">(z adresy app.fakturoid.cz/ÚČET, nech prázdné = automaticky)</span></label>\n\t\t\t<input class=\"pole\" id=\"sFakSlug\" autocomplete=\"off\">\n\t\t\t<div class=\"napoveda\">Ve Fakturoidu: Nastavení → Uživatelský účet → API v3.</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"fakturoid\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-fakturoid\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Microsoft 365 a SharePoint</label>\n\t\t\t<div class=\"radek\">\n\t\t\t\t<div><label class=\"popis\" for=\"sTenant\" style=\"font-weight:500\">ID adresáře (tenanta)</label><input class=\"pole\" id=\"sTenant\" autocomplete=\"off\"></div>\n\t\t\t\t<div><label class=\"popis\" for=\"sClient\" style=\"font-weight:500\">ID aplikace (klienta)</label><input class=\"pole\" id=\"sClient\" autocomplete=\"off\"></div>\n\t\t\t</div>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sWeb\" style=\"font-weight:500\">Web Agentura maveb (s knihovnami A-F, G-L, M-R, S-Z)</label>\n\t\t\t<input class=\"pole\" id=\"sWeb\" autocomplete=\"off\" placeholder=\"https://maveb.sharepoint.com/sites/ma-maveb\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sVzor\" style=\"font-weight:500\">Vzorová složka nového klienta <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<input class=\"pole\" id=\"sVzor\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sPodslozky\" style=\"font-weight:500\">Podsložky každého projektu</label>\n\t\t\t<input class=\"pole\" id=\"sPodslozky\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div id=\"msStav\" class=\"vybrany\"></div>\n\t\t\t<div id=\"msKod\" class=\"skryte\" style=\"margin-top:12px\">\n\t\t\t\t<div class=\"napoveda\" style=\"margin-bottom:8px\">V prohlížeči se otevřela stránka Microsoftu. Vlož tam tento kód (už je ve schránce) a přihlas se účtem maveb:</div>\n\t\t\t\t<span class=\"kod\" id=\"msKodText\"></span>\n\t\t\t\t<div class=\"napoveda\" id=\"msCekam\" style=\"margin-top:8px\">Čekám na přihlášení…</div>\n\t\t\t</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"microsoft\">Uložit a ověřit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-microsoft\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Složka projektu na Macu</label>\n\t\t\t<label class=\"popis\" for=\"sLokalCil\" style=\"font-weight:500\">Kde se zakládají projekty</label>\n\t\t\t<input class=\"pole\" id=\"sLokalCil\" autocomplete=\"off\">\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<label class=\"popis\" for=\"sLokalVzor\" style=\"font-weight:500\">Vzorová složka <span style=\"font-weight:400;color:var(--sede)\">(prázdné = založí se prázdná složka)</span></label>\n\t\t\t<input class=\"pole\" id=\"sLokalVzor\" autocomplete=\"off\">\n\t\t\t<div class=\"napoveda\">Cestu zkopíruješ ve Finderu: pravé tlačítko se stisknutým ⌥ → Zkopírovat jako cestu.</div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"lokal\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-lokal\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"sExcel\">Tabulka s čísly projektů</label>\n\t\t\t<input class=\"pole\" id=\"sExcel\" autocomplete=\"off\">\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"excel\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-excel\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Krátké názvy klientů</label>\n\t\t\t<div class=\"napoveda\" style=\"margin:0 0 10px\">Jak klient vystupuje v tabulce, ve Freelu a na SharePointu. Smazáním názvu se aplikace příště zeptá znovu.</div>\n\t\t\t<table class=\"tabulka\" id=\"sKratke\"></table>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko hlavni\" data-uloz=\"kratke\">Uložit</button></div>\n\t\t\t<div class=\"stav\" id=\"st-kratke\"></div>\n\t\t</div>\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\">Štítek Grafika u starších projektů</label>\n\t\t\t<div class=\"napoveda\" style=\"margin:0 0 10px\">Najde ve Freelu projekty bez štítku pojmenované podle pravidla <b>KLIENT / Název projektu / 0001-26</b> (i archivované) a přidá jim veřejný štítek Grafika. Nejdřív ukáže seznam, nic se nezmění bez potvrzení.</div>\n\t\t\t<div id=\"gfSeznam\"></div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko\" id=\"gfNajit\">Najít projekty</button><button class=\"tlacitko hlavni skryte\" id=\"gfPridat\">Přidat štítek</button></div>\n\t\t\t<div class=\"stav\" id=\"st-gf\"></div>\n\t\t</div>\n\t</div>\n</section>\n\n<section id=\"vAktualizace\" class=\"skryte\">\n\t<div class=\"obal\">\n\t\t<header><h2>Centrum aktualizací</h2></header>\n\t\t<div class=\"karta\">\n\t\t\t<div style=\"display:flex;align-items:center;gap:12px\">\n\t\t\t\t<div><div class=\"popis\" style=\"font-weight:600\" id=\"aStav\">Zjišťuji…</div><div class=\"napoveda\" id=\"aVerze\"></div></div>\n\t\t\t\t<button class=\"tlacitko\" id=\"aZkontrolovat\" style=\"margin-left:auto\">Zkontrolovat</button>\n\t\t\t\t<button class=\"tlacitko hlavni skryte\" id=\"aAktualizovat\">Aktualizovat</button>\n\t\t\t</div>\n\t\t</div>\n\t\t<div class=\"karta zmeny\"><label class=\"popis\">Historie změn</label><div id=\"aZmeny\"></div></div>\n\t</div>\n</section>\n</main>\n</div>\n\n<script>\n(function () {\n\t'use strict';\n\n\t/* ── most do aplikace ── */\n\tvar poradi = 0, cekajici = {};\n\twindow.__odpoved = function (o) {\n\t\tif (!o) return;\n\t\tvar c = cekajici[o.id]; delete cekajici[o.id];\n\t\tif (!c) return;\n\t\tif (o.ok) c.ok(o.data); else c.chyba(o);\n\t};\n\tfunction hub(akce, data) {\n\t\treturn new Promise(function (ok, chyba) {\n\t\t\tvar id = ++poradi;\n\t\t\tcekajici[id] = { ok: ok, chyba: chyba };\n\t\t\t// nech okno nejdřív překreslit (aplikace během práce stojí)\n\t\t\trequestAnimationFrame(function () { setTimeout(function () {\n\t\t\t\ttry {\n\t\t\t\t\twindow.webkit.messageHandlers.hub.postMessage(JSON.stringify({ id: id, akce: akce, data: data || {} }));\n\t\t\t\t} catch (e) { delete cekajici[id]; chyba({ chyba: 'Spojení s aplikací selhalo: ' + e }); }\n\t\t\t}, 30); });\n\t\t});\n\t}\n\n\tfunction $(id) { return document.getElementById(id); }\n\tfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n\tfunction norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }\n\tfunction slug(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }\n\tvar PRAVNI_FORMA = /[,\\s]+(spol\\.?\\s*s\\s*r\\.?\\s*o\\.?|s\\.?\\s*r\\.?\\s*o\\.?|a\\.\\s*s\\.?|as|k\\.\\s*s\\.?|v\\.\\s*o\\.\\s*s\\.?|z\\.\\s*s\\.?|z\\.\\s*ú\\.?|o\\.\\s*p\\.\\s*s\\.?|s\\.\\s*p\\.?|se|gmbh|ltd\\.?|inc\\.?|llc)\\s*$/i;\n\tfunction bezPravniFormy(n) {\n\t\tvar t = String(n).trim();\n\t\tfor (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();\n\t\treturn t.replace(/[,\\s]+$/, '') || String(n).trim();\n\t}\n\tvar SKUPINY = [['A-F', 'ABCDEF'], ['G-L', 'GHIJKL'], ['M-R', 'MNOPQR'], ['S-Z', 'STUVWXYZ']];\n\tfunction skupina(k) {\n\t\tvar p = norm(k).trim().charAt(0).toUpperCase();\n\t\tfor (var i = 0; i < SKUPINY.length; i++) if (SKUPINY[i][1].indexOf(p) >= 0) return SKUPINY[i][0];\n\t\treturn 'A-F';\n\t}\n\tfunction chyba(text) { var e = $('chyba'); e.textContent = text || ''; e.classList.toggle('vid', !!text); if (text) window.scrollTo(0, 0); }\n\n\tvar S = { klienti: [], kratke: {}, excelKlienti: [], cislo: '', rok: '', podslozky: [], klient: null, volbaSlozky: null, tym: [], vybrani: [] };\n\tfunction vykresliTym() {\n\t\t$('tymKarta').classList.toggle('skryte', !S.tym.length);\n\t\t$('tym').innerHTML = S.tym.map(function (c) {\n\t\t\treturn '<div class=\"clovek' + (S.vybrani.indexOf(c.id) >= 0 ? ' zvoleny' : '') + '\" data-id=\"' + c.id + '\">' + avatarHtml(c.jmeno, c.avatar) + esc(c.jmeno) + '</div>';\n\t\t}).join('');\n\t}\n\n\t/* ── navigace ── */\n\tvar nacteno = false;\n\tfunction ukaz(pohled) {\n\t\t$('vPrehled').classList.toggle('skryte', pohled !== 'prehled');\n\t\t$('vNovy').classList.toggle('skryte', pohled !== 'novy');\n\t\t$('vNastaveni').classList.toggle('skryte', pohled !== 'nastaveni');\n\t\t$('vPoptavky').classList.toggle('skryte', pohled !== 'poptavky');\n\t\t$('vKlienti').classList.toggle('skryte', pohled !== 'klienti');\n\t\t$('vPalubovka').classList.toggle('skryte', pohled !== 'palubovka');\n\t\t$('vVykazy').classList.toggle('skryte', pohled !== 'vykazy');\n\t\t$('mVykazy').classList.toggle('aktivni', pohled === 'vykazy');\n\t\t$('vNotifikace').classList.toggle('skryte', pohled !== 'notifikace');\n\t\t$('mPalubovka').classList.toggle('aktivni', pohled === 'palubovka');\n\t\t$('mNotifikace').classList.toggle('aktivni', pohled === 'notifikace');\n\t\t$('vKlient').classList.toggle('skryte', pohled !== 'klient');\n\t\t$('mKlienti').classList.toggle('aktivni', pohled === 'klienti' || pohled === 'klient');\n\t\t$('mPoptavky').classList.toggle('aktivni', pohled === 'poptavky');\n\t\t$('vAktualizace').classList.toggle('skryte', pohled !== 'aktualizace');\n\t\t$('mPrehled').classList.toggle('aktivni', pohled === 'prehled');\n\t\t$('mNastaveni').classList.toggle('aktivni', pohled === 'nastaveni');\n\t\t$('mAktualizace').classList.toggle('aktivni', pohled === 'aktualizace');\n\t\t$('drobek').textContent = { vykazy: 'Výkazy', palubovka: 'Palubovka', notifikace: 'Notifikace', klienti: 'Klienti', klient: 'Klienti', prehled: 'Dashboard', poptavky: 'Poptávky', novy: 'Nový projekt', nastaveni: 'Nastavení', aktualizace: 'Centrum aktualizací' }[pohled];\n\t\twindow.scrollTo(0, 0);\n\t\tif (pohled === 'novy') {\n\t\t\tif (!nacteno) nactiFormular(); else if (S.predvyber) { vyberKlienta(S.predvyber); S.predvyber = null; } else $('nazev').focus();\n\t\t}\n\t}\n\t$('mPrehled').addEventListener('click', function () { ukaz('prehled'); nactiPrehled(); });\n\twindow.addEventListener('keydown', function (e) { if (e.metaKey && e.key === 'r') { e.preventDefault(); if (!$('vPrehled').classList.contains('skryte')) nactiPrehled(true); } });\n\t$('mNovy').addEventListener('click', function () { resetFormular(); ukaz('novy'); });\n\t$('mNastaveni').addEventListener('click', function () { ukaz('nastaveni'); nactiNastaveni(); });\n\t$('mAktualizace').addEventListener('click', function () { ukaz('aktualizace'); zkontrolujAktualizace(); });\n\n\t/* ── poptávky ── */\n\tvar P = { ulohy: [], stavy: [], strana: 0, filtr: '', otevrena: null, nacteno: false, razeni: 'termin' };\n\tfunction stavTrida(n) { return 'st-' + norm(n).replace(/[^a-z]/g, '').replace(/^./, function (c) { return c.toUpperCase(); }); }\n\tvar BARVY_AV = ['#0a0a0a', '#EC614B', '#70B665', '#0071e3', '#b88a00', '#c2577a'];\n\tfunction avatarHtml(jmeno, url, vel) {\n\t\tvar ini = String(jmeno || '?').split(/\\s+/).map(function (x) { return x.charAt(0); }).join('').slice(0, 2).toUpperCase();\n\t\tvar h = 0; for (var i = 0; i < (jmeno || '').length; i++) h = (h * 31 + jmeno.charCodeAt(i)) >>> 0;\n\t\tvar st = 'background:' + BARVY_AV[h % BARVY_AV.length] + (vel ? ';width:' + vel + 'px;height:' + vel + 'px' : '');\n\t\treturn '<span class=\"avatar\" style=\"' + st + '\" title=\"' + esc(jmeno) + '\">' + esc(ini) +\n\t\t\t(url ? '<img src=\"' + esc(url) + '\" alt=\"\" onload=\"this.parentNode.classList.add(\\'foto\\')\" onerror=\"this.remove()\">' : '') + '</span>';\n\t}\n\tfunction stitkyHtml(st) {\n\t\tif (!st || !st.length) return '';\n\t\treturn '<span class=\"stitky\">' + st.map(function (l) {\n\t\t\tvar c = /^#[0-9a-f]{6}$/i.test(l.c) ? l.c : '#888888';\n\t\t\treturn '<span class=\"fstitek\" style=\"color:' + c + ';background:' + c + '14\">' + esc(l.n) + '</span>';\n\t\t}).join('') + '</span>';\n\t}\n\tvar DNY = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];\n\tfunction dnesIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }\n\tfunction kratkeDatum(iso, sDnem) {\n\t\tvar x = String(iso).split('-'); if (x.length !== 3) return iso;\n\t\tvar d = new Date(+x[0], +x[1] - 1, +x[2]);\n\t\treturn (sDnem ? DNY[d.getDay()] + ' ' : '') + (+x[2]) + '. ' + (+x[1]) + '.' + (+x[0] !== new Date().getFullYear() ? ' ' + x[0].slice(2) : '');\n\t}\n\tfunction dnyDo(iso) { var a = new Date(dnesIso() + 'T00:00:00'), b = new Date(iso + 'T00:00:00'); return Math.round((b - a) / 86400000); }\n\tfunction uzavrenaPoptavka(u) { return /^(vyhr|ztrac)/.test(norm(u.stav)); }\n\tfunction terminHtml(u) {\n\t\tif (!u.termin && !u.terminDo) return '<span class=\"termin\" style=\"opacity:.45\">bez termínu</span>';\n\t\tvar konec = u.terminDo || u.termin, zbyva = dnyDo(konec);\n\t\tvar uzavrena = u.hotovo || uzavrenaPoptavka(u);\n\t\tvar stav = uzavrena ? 'hotovo' : zbyva < 0 ? 'po' : zbyva === 0 ? 'dnes' : 'cas';\n\t\tvar text = u.terminDo && u.terminDo !== u.termin ? kratkeDatum(u.termin) + ' → ' + kratkeDatum(u.terminDo) : kratkeDatum(konec, true);\n\t\tvar tip = uzavrena ? 'Uzavřená poptávka' : zbyva < 0 ? (-zbyva) + ' ' + (-zbyva === 1 ? 'den' : -zbyva < 5 ? 'dny' : 'dní') + ' po termínu' : zbyva === 0 ? 'Termín je dnes' : 'Zbývá ' + zbyva + ' ' + (zbyva === 1 ? 'den' : zbyva < 5 ? 'dny' : 'dní');\n\t\treturn '<span class=\"termin ' + stav + '\" title=\"' + tip + '\"><span class=\"ms\">&#xe935;</span>' + esc(text) + '</span>';\n\t}\n\tfunction datumCz(d) { var x = String(d).split('-'); return x.length === 3 ? parseInt(x[2], 10) + '. ' + parseInt(x[1], 10) + '.' : d; }\n\tfunction nactiPoptavky(znovu) {\n\t\tif (znovu) { P.ulohy = []; P.strana = 0; }\n\t\t$('popStav').textContent = 'Načítám…';\n\t\thub('poptavky', { strana: P.strana }).then(function (r) {\n\t\t\tP.stavy = r.stavy; P.nacteno = true;\n\t\t\tvar ids = {}; P.ulohy.forEach(function (u) { ids[u.id] = 1; });\n\t\t\tr.ulohy.forEach(function (u) { if (!ids[u.id]) P.ulohy.push(u); });\n\t\t\t$('popDalsi').classList.toggle('skryte', !r.dalsi);\n\t\t\t$('popStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('popChyba').classList.remove('vid');\n\t\t\tvykresliPoptavky();\n\t\t}, function (e) { $('popStav').textContent = ''; var c = $('popChyba'); c.textContent = 'Poptávky se nepodařilo načíst: ' + e.chyba; c.classList.add('vid'); });\n\t}\n\tfunction vykresliPoptavky() {\n\t\tvar pocty = {};\n\t\tP.ulohy.forEach(function (u) { pocty[u.stav] = (pocty[u.stav] || 0) + 1; });\n\t\tvar nove = pocty['Poptávky'] || 0;\n\t\t$('mPoptavkyPocet').textContent = nove; $('mPoptavkyPocet').classList.toggle('skryte', !nove);\n\t\tvar volba = function (aktivni, attr, text, pocet) {\n\t\t\treturn '<span class=\"volba' + (aktivni ? ' aktivni' : '') + '\" ' + attr + '>' + esc(text) + (pocet !== undefined ? '<span class=\"pocet\">' + pocet + '</span>' : '') + '</span>';\n\t\t};\n\t\tvar razeni = '<span class=\"segment\" style=\"margin-left:auto\">' +\n\t\t\tvolba(P.razeni === 'termin', 'data-r=\"termin\"', 'Podle termínu') + volba(P.razeni === 'nove', 'data-r=\"nove\"', 'Nejnovější') + '</span>';\n\t\t$('popFiltry').innerHTML = '<span class=\"segment\">' + volba(!P.filtr, 'data-f=\"\"', 'Vše', P.ulohy.length) +\n\t\t\tP.stavy.map(function (s) { return volba(P.filtr === s.nazev, 'data-f=\"' + esc(s.nazev) + '\"', s.nazev, pocty[s.nazev] || 0); }).join('') + '</span>' + razeni;\n\t\tvar q = norm($('popHledat').value).trim();\n\t\tvar vyber = P.ulohy.filter(function (u) {\n\t\t\treturn (!P.filtr || u.stav === P.filtr) && (!q || norm(u.nazev + ' ' + u.email + ' ' + u.telefon + ' ' + u.resitel + ' ' + u.stitky.map(function (l) { return l.n; }).join(' ')).indexOf(q) >= 0);\n\t\t});\n\t\tif (P.razeni === 'termin') vyber.sort(function (a, b) {\n\t\t\tvar ua = a.hotovo || uzavrenaPoptavka(a), ub = b.hotovo || uzavrenaPoptavka(b);\n\t\t\tif (ua !== ub) return ua ? 1 : -1;\n\t\t\tvar x = a.terminDo || a.termin || '9999', y = b.terminDo || b.termin || '9999';\n\t\t\treturn x < y ? -1 : x > y ? 1 : 0;\n\t\t});\n\t\t$('popSeznam').innerHTML = vyber.length ? vyber.map(function (u) {\n\t\t\tvar kontakt = [u.email, u.telefon].filter(Boolean).join(' · ');\n\t\t\treturn '<div class=\"pr-radek\" data-id=\"' + u.id + '\">' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(u.nazev) + (u.web ? '<span class=\"web-stitek\">web</span>' : '') + stitkyHtml(u.stitky) + '</div>' +\n\t\t\t\t(kontakt ? '<div class=\"pr-kontakt\">' + esc(kontakt) + '</div>' : '') + '</div>' +\n\t\t\t\tterminHtml(u) +\n\t\t\t\t'<div class=\"pr-resitel\">' + (u.resitel ? '<span class=\"osoba\">' + avatarHtml(u.resitel, u.avatar) + '<span class=\"jm\">' + esc(u.resitel.split(' ')[0]) + '</span></span>' : '—') + '</div>' +\n\n\t\t\t\t'<span class=\"ikona-btn\" data-otevrit=\"' + u.id + '\" title=\"Otevřít ve Freelu\"><span class=\"ms\" style=\"font-size:18px\">&#xe895;</span></span>' +\n\t\t\t\t'</div>' + (P.otevrena === u.id ? '<div class=\"pr-detail\" id=\"popDetail\">' +\n\t\t\t\t'<div class=\"filtry\" style=\"margin:4px 0 10px\"><span style=\"color:var(--sede);font-size:12px\">Přesunout do:</span><span class=\"segment\">' +\n\t\t\t\tP.stavy.map(function (s) { return '<span class=\"volba' + (s.id === u.stavId ? ' aktivni' : '') + '\" data-presun=\"' + s.id + '\" data-id=\"' + u.id + '\">' + esc(s.nazev) + '</span>'; }).join('') +\n\t\t\t\t'</span></div><div class=\"popis-ulohy\">Načítám…</div></div>' : '');\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:20px\">Žádné poptávky.</div>';\n\t\tif (P.otevrena) nactiDetail(P.otevrena);\n\t}\n\tfunction nactiDetail(id) {\n\t\thub('poptavkaDetail', { id: id }).then(function (d) {\n\t\t\tvar el = $('popDetail'); if (!el) return;\n\t\t\tvar div = document.createElement('div'); div.innerHTML = d.html || '';\n\t\t\tdiv.querySelectorAll('script,style,iframe').forEach(function (x) { x.remove(); });\n\t\t\tdiv.querySelectorAll('a').forEach(function (a) { a.removeAttribute('href'); });\n\t\t\tel.querySelector('.popis-ulohy').innerHTML = div.innerHTML.trim() || '<span style=\"color:var(--sede)\">Poptávka nemá popis.</span>';\n\t\t}, function (e) { var el = $('popDetail'); if (el) el.querySelector('.popis-ulohy').textContent = e.chyba; });\n\t}\n\t$('popFiltry').addEventListener('click', function (e) {\n\t\tvar r = e.target.closest('[data-r]'); if (r) { P.razeni = r.getAttribute('data-r'); vykresliPoptavky(); return; }\n\t\tvar c = e.target.closest('[data-f]'); if (!c) return; P.filtr = c.getAttribute('data-f'); vykresliPoptavky();\n\t});\n\t$('popHledat').addEventListener('input', vykresliPoptavky);\n\t$('popObnovit').addEventListener('click', function () { nactiPoptavky(true); });\n\t$('popDalsi').addEventListener('click', function () { P.strana++; nactiPoptavky(false); });\n\t$('popSeznam').addEventListener('click', function (e) {\n\t\tvar pr = e.target.closest('[data-presun]');\n\t\tif (pr) { var tl = parseInt(pr.getAttribute('data-presun'), 10), pid = parseInt(pr.getAttribute('data-id'), 10); if (!pr.classList.contains('aktivni')) presun(pid, tl); return; }\n\t\tif (e.target.closest('.pr-detail')) return;\n\t\tvar o = e.target.closest('[data-otevrit]');\n\t\tif (o) { hub('otevri', { url: 'https://app.freelo.io/task/' + o.getAttribute('data-otevrit') }); return; }\n\t\tvar r = e.target.closest('.pr-radek'); if (!r) return;\n\t\tvar id = parseInt(r.getAttribute('data-id'), 10);\n\t\tP.otevrena = P.otevrena === id ? null : id;\n\t\tvykresliPoptavky();\n\t});\n\tfunction presun(id, tl) {\n\t\tvar u = P.ulohy.filter(function (x) { return x.id === id; })[0];\n\t\tvar stary = u.stav, staryId = u.stavId;\n\t\tvar novy = P.stavy.filter(function (s) { return s.id === tl; })[0];\n\t\tu.stav = novy.nazev; u.stavId = novy.id; vykresliPoptavky();\n\t\thub('poptavkaPresun', { id: id, tasklistId: tl }).then(function () { }, function (er) {\n\t\t\tu.stav = stary; u.stavId = staryId; vykresliPoptavky();\n\t\t\tvar c = $('popChyba'); c.textContent = 'Stav se nepodařilo změnit: ' + er.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\t$('mPoptavky').addEventListener('click', function () { ukaz('poptavky'); nactiPoptavky(true); });\n\n\n\t/* ── klienti ── */\n\tvar K = { seznam: [], filtr: '', razeni: 'aktivita', smer: -1, nacteno: false, detail: null };\n\tfunction kc(n) { return Math.round(n || 0).toLocaleString('cs-CZ') + ' Kč'; }\n\tfunction kcKratce(n) { n = Math.round(n || 0); return n >= 1e6 ? (n / 1e6).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) + ' mil.' : n >= 1000 ? Math.round(n / 1000) + ' tis.' : String(n); }\n\tfunction predCasem(iso) {\n\t\tif (!iso) return '';\n\t\tvar d = -dnyDo(iso);\n\t\tif (d <= 0) return 'dnes'; if (d === 1) return 'včera';\n\t\tif (d < 7) return 'před ' + d + ' dny';\n\t\tif (d < 31) { var t = Math.round(d / 7); return 'před ' + t + (t === 1 ? ' týdnem' : ' týdny'); }\n\t\tif (d < 365) { var m = Math.round(d / 30.4); return 'před ' + m + (m === 1 ? ' měsícem' : ' měsíci'); }\n\t\tvar r = Math.floor(d / 365); return 'před ' + (r === 1 ? 'rokem' : r + ' lety');\n\t}\n\tfunction spi(k) { return !k.aktivita || dnyDo(k.aktivita.d) < -180; }\n\tfunction nactiKlienty(obnovit) {\n\t\t$('klStav').textContent = obnovit ? 'Načítám z Fakturoidu a Freela…' : 'Načítám…';\n\t\tif (!K.nacteno) $('klSeznam').innerHTML = '<div class=\"nacitani-blok\"><div class=\"oko\"><i></i></div>Načítám faktury z Fakturoidu a projekty z Freela – poprvé to chvíli potrvá…</div>';\n\t\thub('klienti', { obnovit: !!obnovit }).then(function (r) {\n\t\t\tK.seznam = r.klienti; K.rok = r.rok; K.nacteno = true;\n\t\t\t$('klStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('klChyba').classList.remove('vid');\n\t\t\tvar letos = 0, loni = 0, aktivni = 0, dluh = 0, po = 0, rok = String(r.rok);\n\t\t\tK.seznam.forEach(function (k) {\n\t\t\t\tletos += k.letos; loni += k.loniKDni; dluh += k.dluh; po += k.poSplatnosti;\n\t\t\t\tif (k.letos || (k.aktivita && k.aktivita.d.slice(0, 4) === rok)) aktivni++;\n\t\t\t});\n\t\t\t$('klKLetos').textContent = kc(letos);\n\t\t\tvar rozdil = letos - loni, pct = loni ? Math.round(rozdil / loni * 100) : null;\n\t\t\t$('klTLetos').className = 'trend ' + (rozdil > 0 ? 'nahoru' : rozdil < 0 ? 'dolu' : 'stejne');\n\t\t\t$('klTLetos').textContent = (rozdil >= 0 ? '▲ ' : '▼ ') + (pct !== null ? (pct > 0 ? '+' : '') + pct + ' % ' : '') + 'oproti loňsku ke stejnému dni';\n\t\t\t$('klKAktivni').textContent = aktivni;\n\t\t\t$('klTAktivni').textContent = 'z ' + K.seznam.length + ' klientů s historií';\n\t\t\t$('klKDluh').textContent = kc(dluh);\n\t\t\t$('klTDluh').className = 'trend ' + (po ? 'dolu' : 'stejne');\n\t\t\t$('klTDluh').textContent = po ? kc(po) + ' po splatnosti' : 'nic po splatnosti';\n\t\t\tvykresliKlienty();\n\t\t}, function (e) {\n\t\t\t$('klStav').textContent = ''; $('klSeznam').innerHTML = '';\n\t\t\tvar c = $('klChyba'); c.textContent = 'Klienty se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\tfunction vykresliKlienty() {\n\t\tvar rok = String(K.rok);\n\t\tvar testy = {\n\t\t\t'': function () { return true; },\n\t\t\tletos: function (k) { return k.letos > 0 || (k.aktivita && k.aktivita.d.slice(0, 4) === rok); },\n\t\t\tspici: spi,\n\t\t\tdluh: function (k) { return k.dluh > 0; },\n\t\t\tprojekty: function (k) { return k.aktivniProjekty > 0; }\n\t\t};\n\t\tvar volba = function (aktivni, attr, text, pocet) {\n\t\t\treturn '<span class=\"volba' + (aktivni ? ' aktivni' : '') + '\" ' + attr + '>' + esc(text) + (pocet !== undefined ? '<span class=\"pocet\">' + pocet + '</span>' : '') + '</span>';\n\t\t};\n\t\tvar pocet = function (f) { return K.seznam.filter(testy[f]).length; };\n\t\t$('klFiltry').innerHTML = '<span class=\"segment\">' +\n\t\t\tvolba(!K.filtr, 'data-f=\"\"', 'Všichni', K.seznam.length) +\n\t\t\tvolba(K.filtr === 'letos', 'data-f=\"letos\"', 'Aktivní letos', pocet('letos')) +\n\t\t\tvolba(K.filtr === 'projekty', 'data-f=\"projekty\"', 'S běžícím projektem', pocet('projekty')) +\n\t\t\tvolba(K.filtr === 'spici', 'data-f=\"spici\"', 'Spící přes půl roku', pocet('spici')) +\n\t\t\tvolba(K.filtr === 'dluh', 'data-f=\"dluh\"', 'Neuhrazeno', pocet('dluh')) + '</span>' +\n'';\n\t\tvar q = norm($('klHledat').value).trim();\n\t\tvar vyber = K.seznam.filter(testy[K.filtr]).filter(function (k) { return !q || norm(k.name + ' ' + k.kratky + ' ' + k.ico).indexOf(q) >= 0; });\n\t\tvyber.sort(function (a, b) {\n\t\t\tvar v;\n\t\t\tif (K.razeni === 'obrat') v = a.letos - b.letos || a.loni - b.loni;\n\t\t\telse if (K.razeni === 'projekty') v = a.aktivniProjekty - b.aktivniProjekty || a.projektu - b.projektu;\n\t\t\telse if (K.razeni === 'nazev') v = -a.kratky.localeCompare(b.kratky, 'cs');\n\t\t\telse { var x = a.aktivita ? a.aktivita.d : '', y = b.aktivita ? b.aktivita.d : ''; v = x < y ? -1 : x > y ? 1 : 0; }\n\t\t\treturn v * K.smer;\n\t\t});\n\t\tvar sl = function (klic, text, vpravo) {\n\t\t\tvar akt = K.razeni === klic;\n\t\t\treturn '<span class=\"raditko' + (vpravo ? ' vpravo' : '') + (akt ? ' aktivni' : '') + '\" data-razeni=\"' + klic + '\">' + text +\n\t\t\t\t'<span class=\"ms\">' + (akt ? (K.smer < 0 ? '&#xe5cf;' : '&#xe5ce;') : '&#xe5cf;') + '</span></span>';\n\t\t};\n\t\tvar hlava = '<div class=\"kl-hlava\">' + sl('nazev', 'Klient') + sl('aktivita', 'Naposledy') + sl('obrat', 'Letos bez DPH', 1) + sl('projekty', 'Projekty', 1) + '</div>';\n\t\t$('klSeznam').innerHTML = vyber.length ? hlava + vyber.map(function (k) {\n\t\t\tvar a = k.aktivita;\n\t\t\tvar akt = a ? '<div class=\"aktivita\" title=\"' + esc(a.text) + ' · ' + kratkeDatum(a.d) + '\"><span class=\"ms\">' + (a.typ === 'faktura' ? '&#xef6e;' : '&#xe2c8;') + '</span><b>' + predCasem(a.d) + '</b><span class=\"t\">' + esc(a.typ === 'faktura' ? 'faktura' : 'projekt') + '</span></div>' : '<div class=\"aktivita\"><span class=\"t\">—</span></div>';\n\t\t\tvar tr = k.loniKDni ? Math.round((k.letos - k.loniKDni) / k.loniKDni * 100) : null;\n\t\t\tvar castka = '<div class=\"kl-castka\">' + (k.letos ? kc(k.letos) : '<span style=\"color:var(--slaby)\">—</span>') +\n\t\t\t\t(k.loni ? '<small class=\"' + (tr === null ? '' : tr >= 0 ? 'nahoru' : 'dolu') + '\">loni ' + kcKratce(k.loni) + ' Kč</small>' : '') + '</div>';\n\t\t\tvar znacky = (k.poSplatnosti ? '<span class=\"znacka-mala dluh\">po splatnosti ' + kcKratce(k.poSplatnosti) + ' Kč</span>' : k.dluh ? '<span class=\"znacka-mala spi\">čeká na úhradu</span>' : '') +\n\t\t\t\t(spi(k) ? '<span class=\"znacka-mala spi\">spí</span>' : '') + (k.jenFreelo ? '<span class=\"znacka-mala freelo\">jen ve Freelu</span>' : '');\n\t\t\treturn '<div class=\"pr-radek kl-radek\" data-id=\"' + esc(k.id) + '\">' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(k.kratky) + znacky + '</div>' +\n\t\t\t\t'<div class=\"pr-kontakt\">' + esc([k.name !== k.kratky ? k.name : '', k.ico ? 'IČO ' + k.ico : ''].filter(Boolean).join(' · ') || ' ') + '</div></div>' +\n\t\t\t\takt + castka +\n\t\t\t\t'<div class=\"kl-proj\">' + (k.aktivniProjekty ? '<b>' + k.aktivniProjekty + '</b> aktivní' : k.projektu ? k.projektu + ' celkem' : '—') + '</div></div>';\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:20px\">Žádní klienti.</div>';\n\t}\n\t$('klFiltry').addEventListener('click', function (e) {\n\t\tvar r = e.target.closest('[data-r]'); if (r) { K.razeni = r.getAttribute('data-r'); vykresliKlienty(); return; }\n\t\tvar c = e.target.closest('[data-f]'); if (!c) return; K.filtr = c.getAttribute('data-f'); vykresliKlienty();\n\t});\n\t$('klHledat').addEventListener('input', vykresliKlienty);\n\t$('klSeznam').addEventListener('click', function (e) {\n\t\tvar h = e.target.closest('[data-razeni]'); if (!h) return;\n\t\tvar k = h.getAttribute('data-razeni');\n\t\tif (K.razeni === k) K.smer = -K.smer; else { K.razeni = k; K.smer = k === 'nazev' ? 1 : -1; }\n\t\tvykresliKlienty();\n\t});\n\t$('klObnovit').addEventListener('click', function () { nactiKlienty(true); });\n\t$('mKlienti').addEventListener('click', function () { ukaz('klienti'); nactiKlienty(false); });\n\t$('klZpet').addEventListener('click', function () { ukaz('klienti'); if (!K.nacteno) nactiKlienty(false); });\n\t$('klSeznam').addEventListener('click', function (e) {\n\t\tvar r = e.target.closest('.kl-radek'); if (!r) return;\n\t\totevriKlienta(r.getAttribute('data-id'));\n\t});\n\tvar STAVY_FAKTUR = { paid: ['Zaplaceno', 'ok'], open: ['Vystaveno', 'spi'], sent: ['Odesláno', 'spi'], overdue: ['Po splatnosti', 'dluh'], cancelled: ['Stornováno', 'spi'], uncollectible: ['Nedobytná', 'spi'] };\n\tfunction otevriKlienta(id) {\n\t\tvar k = K.seznam.filter(function (x) { return x.id === id; })[0];\n\t\tukaz('klient');\n\t\t$('drobek').textContent = 'Klienti / ' + (k ? k.kratky : '');\n\t\t$('kdNazev').textContent = k ? k.kratky : 'Klient';\n\t\t$('kdPodtitul').textContent = '';\n\t\t$('kdChyba').classList.remove('vid');\n\t\t$('kdFakturoid').classList.add('skryte'); $('kdNovy').classList.add('skryte');\n\t\t$('kdObsah').innerHTML = '<div class=\"nacitani-blok\"><div class=\"oko\"><i></i></div>Načítám…</div>';\n\t\thub('klientDetail', { id: id }).then(function (d) {\n\t\t\tK.detail = d;\n\t\t\t$('kdNazev').textContent = d.kratky;\n\t\t\t$('kdPodtitul').textContent = [d.name !== d.kratky ? d.name : '', d.ico ? 'IČO ' + d.ico : '', d.dic ? 'DIČ ' + d.dic : '', d.adresa, d.email].filter(Boolean).join(' · ');\n\t\t\t$('kdFakturoid').classList.toggle('skryte', !d.fakturoidUrl);\n\t\t\t$('kdNovy').classList.toggle('skryte', !d.klient);\n\t\t\tvar s = d.souhrn, rozdil = s.letos - s.loniKDni, pct = s.loniKDni ? Math.round(rozdil / s.loniKDni * 100) : null;\n\t\t\tvar trendL = s.loniKDni || s.letos ? '<div class=\"trend ' + (rozdil > 0 ? 'nahoru' : rozdil < 0 ? 'dolu' : 'stejne') + '\">' + (rozdil >= 0 ? '▲ ' : '▼ ') + (pct !== null ? (pct > 0 ? '+' : '') + pct + ' % ' : '') + 'oproti loňsku ke stejnému dni</div>' : '<div class=\"trend stejne\">letos zatím nic</div>';\n\t\t\tvar max = Math.max.apply(null, d.mesice.map(function (m) { return Math.max(m.letos, m.loni); }).concat([1]));\n\t\t\tvar graf = d.mesice.map(function (m, i) {\n\t\t\t\treturn '<div class=\"sl\"><div class=\"dvojice\">' +\n\t\t\t\t\t'<div class=\"bar loni\" style=\"height:' + (m.loni / max * 100) + '%\" title=\"' + (d.rok - 1) + ': ' + kc(m.loni) + '\"></div>' +\n\t\t\t\t\t'<div class=\"bar\" style=\"height:' + (m.letos / max * 100) + '%\" title=\"' + d.rok + ': ' + kc(m.letos) + '\"><span>' + (m.letos ? Math.max(1, Math.round(m.letos / 1000)).toLocaleString('cs-CZ') : '') + '</span></div>' +\n\t\t\t\t\t'</div><div class=\"mes\">' + MESICE[i] + '</div></div>';\n\t\t\t}).join('');\n\t\t\tvar projekty = d.projekty.slice(0, 40).map(function (p) {\n\t\t\t\treturn '<tr class=\"klik\" data-freelo=\"' + p.id + '\"><td class=\"mono\">' + esc(p.cislo || '') + '</td><td><span class=\"tecka' + (p.aktivni ? '' : ' archiv') + '\" title=\"' + (p.aktivni ? 'aktivní' : 'archiv') + '\"></span>' + esc(p.nazev) + '</td><td class=\"vpravo\" style=\"color:var(--sede)\">' + kratkeDatum(p.datum) + '</td></tr>';\n\t\t\t}).join('') || '<tr><td class=\"pr\" style=\"text-align:left\">Žádné projekty ve Freelu.</td></tr>';\n\t\t\tvar faktury = d.faktury.map(function (f) {\n\t\t\t\tvar st = f.dluh && f.splatnost && dnyDo(f.splatnost) < 0 ? STAVY_FAKTUR.overdue : STAVY_FAKTUR[f.stav] || [f.stav, 'spi'];\n\t\t\t\treturn '<tr class=\"klik\" data-url=\"' + esc(f.url || '') + '\"><td class=\"mono\">' + esc(f.cislo) + '</td><td style=\"color:var(--sede)\">' + kratkeDatum(f.datum) + '<span class=\"znacka-mala ' + st[1] + '\">' + st[0] + '</span></td><td class=\"vpravo\"' + (f.stav === 'cancelled' ? ' style=\"text-decoration:line-through;color:var(--slaby)\"' : '') + '>' + kc(f.bezDph) + (f.mena && f.mena !== 'CZK' ? ' <small style=\"color:var(--sede)\">(' + esc(f.mena) + ')</small>' : '') + '</td></tr>';\n\t\t\t}).join('') || '<tr><td class=\"pr\" style=\"text-align:left\">Žádné faktury ve Fakturoidu.</td></tr>';\n\t\t\t$('kdObsah').innerHTML =\n\t\t\t\t'<div class=\"mrizka ctyri\">' +\n\t\t\t\t'<div class=\"karta kpi\"><div class=\"popisek\">Letos bez DPH</div><div class=\"hodnota mensi\">' + kc(s.letos) + '</div>' + trendL + '</div>' +\n\t\t\t\t'<div class=\"karta kpi\"><div class=\"popisek\">Loni celkem</div><div class=\"hodnota mensi\">' + kc(s.loni) + '</div><div class=\"trend stejne\">bez DPH</div></div>' +\n\t\t\t\t'<div class=\"karta kpi\"><div class=\"popisek\">Neuhrazeno</div><div class=\"hodnota mensi\">' + kc(s.dluh) + '</div><div class=\"trend ' + (s.poSplatnosti ? 'dolu' : 'stejne') + '\">' + (s.poSplatnosti ? kc(s.poSplatnosti) + ' po splatnosti' : 'nic po splatnosti') + '</div></div>' +\n\t\t\t\t'<div class=\"karta kpi\"><div class=\"popisek\">Průměrná faktura</div><div class=\"hodnota mensi\">' + kc(d.prumer) + '</div><div class=\"trend stejne\">' + d.fakturCelkem + ' faktur · ' + d.projekty.length + ' projektů</div></div>' +\n\t\t\t\t'</div>' +\n\t\t\t\t'<div class=\"karta\"><div style=\"display:flex;align-items:center;margin-bottom:6px\"><label class=\"popis\" style=\"margin:0\">Fakturace po měsících (tis. Kč bez DPH)</label>' +\n\t\t\t\t'<div class=\"legenda\" style=\"margin-left:auto\"><span><i style=\"background:var(--graf)\"></i>' + d.rok + '</span><span><i style=\"background:var(--loni)\"></i>' + (d.rok - 1) + '</span></div></div>' +\n\t\t\t\t'<div class=\"graf\">' + graf + '</div>' +\n\t\t\t\t(d.roky.length ? '<div class=\"roky\">' + d.roky.map(function (r) { return '<span>' + r.rok + ': <b>' + kc(r.castka) + '</b></span>'; }).join('') + '</div>' : '') + '</div>' +\n\t\t\t\t'<div class=\"dva\"><div class=\"karta\"><label class=\"popis\">Projekty ve Freelu' + (s.aktivniProjekty ? ' · ' + s.aktivniProjekty + ' aktivní' : '') + '</label><table class=\"tabulka\" id=\"kdProjekty\">' + projekty + '</table></div>' +\n\t\t\t\t'<div class=\"karta\"><label class=\"popis\">Faktury z Fakturoidu</label><table class=\"tabulka\" id=\"kdFaktury\">' + faktury + '</table></div></div>';\n\t\t}, function (e) {\n\t\t\t$('kdObsah').innerHTML = '';\n\t\t\tvar c = $('kdChyba'); c.textContent = 'Klienta se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\t$('kdObsah').addEventListener('click', function (e) {\n\t\tvar p = e.target.closest('[data-freelo]'); if (p) { hub('otevri', { url: 'https://app.freelo.io/project/' + p.getAttribute('data-freelo') }); return; }\n\t\tvar f = e.target.closest('[data-url]'); if (f && f.getAttribute('data-url')) hub('otevri', { url: f.getAttribute('data-url') });\n\t});\n\t$('kdFakturoid').addEventListener('click', function () { if (K.detail && K.detail.fakturoidUrl) hub('otevri', { url: K.detail.fakturoidUrl }); });\n\t$('kdNovy').addEventListener('click', function () {\n\t\tif (!K.detail || !K.detail.klient) return;\n\t\tresetFormular(); S.predvyber = K.detail.klient; ukaz('novy');\n\t});\n\n\n\n\t/* ── palubovka ── */\n\tvar PB = { projekty: [], filtr: '', razeni: 'cerpani', smer: -1, nacteno: false };\n\tfunction hodiny(min) { min = Math.round(min || 0); var h = Math.floor(min / 60), m = min % 60; return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min'; }\n\tfunction uroven(p) { return p >= 100 ? 'l100' : p >= 90 ? 'l90' : p >= 75 ? 'l75' : ''; }\n\tfunction nactiPalubovku(tiche) {\n\t\tif (!tiche) $('pbStav').textContent = 'Načítám z Freela…';\n\t\tif (!PB.nacteno && !tiche) $('pbSeznam').innerHTML = '<div class=\"nacitani-blok\"><div class=\"oko\"><i></i></div>Načítám aktivní projekty…</div>';\n\t\treturn hub('palubovka').then(function (r) {\n\t\t\tPB.projekty = r.projekty; PB.nacteno = true;\n\t\t\t$('pbStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('pbChyba').classList.remove('vid');\n\t\t\tvar sB = PB.projekty.filter(function (p) { return p.budget; });\n\t\t\tvar n75 = sB.filter(function (p) { return p.procento >= 75 && p.procento < 100; }).length, n100 = sB.filter(function (p) { return p.procento >= 100; }).length;\n\t\t\tvar min = 0, kc_ = 0; PB.projekty.forEach(function (p) { min += p.minuty; kc_ += p.naklad; });\n\t\t\t$('pbK1').textContent = PB.projekty.length; $('pbT1').textContent = sB.length + ' s budgetem · ' + (PB.projekty.length - sB.length) + ' bez';\n\t\t\t$('pbK2').textContent = n75; $('pbT2').textContent = 'mezi 75 a 100 %'; $('pbT2').className = 'trend ' + (n75 ? 'dolu' : 'stejne');\n\t\t\t$('pbK3').textContent = n100; $('pbT3').textContent = n100 ? 'nad 100 % budgetu' : 'nic přes budget'; $('pbT3').className = 'trend ' + (n100 ? 'dolu' : 'stejne');\n\t\t\t$('pbK4').textContent = hodiny(min); $('pbT4').textContent = kc(kc_) + ' podle sazby';\n\t\t\tvykresliPalubovku();\n\t\t\taktualizujNotifikace(r.neprectene, r.nove);\n\t\t}, function (e) {\n\t\t\tif (tiche) return;\n\t\t\t$('pbStav').textContent = ''; $('pbSeznam').innerHTML = '';\n\t\t\tvar c = $('pbChyba'); c.textContent = 'Palubovku se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\tfunction vykresliPalubovku() {\n\t\tvar testy = {\n\t\t\t'': function () { return true; },\n\t\t\tbudget: function (p) { return !!p.budget; },\n\t\t\tbez: function (p) { return !p.budget; },\n\t\t\tnad: function (p) { return p.procento >= 75; }\n\t\t};\n\t\tvar volba = function (aktivni, f, text, pocet) {\n\t\t\treturn '<span class=\"volba' + (aktivni ? ' aktivni' : '') + '\" data-f=\"' + f + '\">' + esc(text) + '<span class=\"pocet\">' + pocet + '</span></span>';\n\t\t};\n\t\tvar pocet = function (f) { return PB.projekty.filter(testy[f]).length; };\n\t\t$('pbFiltry').innerHTML = '<span class=\"segment\">' + volba(!PB.filtr, '', 'Všechny', PB.projekty.length) + volba(PB.filtr === 'budget', 'budget', 'S budgetem', pocet('budget')) +\n\t\t\tvolba(PB.filtr === 'bez', 'bez', 'Bez budgetu', pocet('bez')) + volba(PB.filtr === 'nad', 'nad', 'Nad 75 %', pocet('nad')) + '</span>';\n\t\tvar q = norm($('pbHledat').value).trim();\n\t\tvar vyber = PB.projekty.filter(testy[PB.filtr]).filter(function (p) { return !q || norm(p.name).indexOf(q) >= 0; });\n\t\tvyber.sort(function (a, b) {\n\t\t\tvar v;\n\t\t\tif (PB.razeni === 'nazev') v = -a.name.localeCompare(b.name, 'cs');\n\t\t\telse if (PB.razeni === 'naklik') v = a.minuty - b.minuty;\n\t\t\telse if (PB.razeni === 'zmena') v = a.zmena < b.zmena ? -1 : a.zmena > b.zmena ? 1 : 0;\n\t\t\telse { var x = a.procento === null ? -1 : a.procento, y = b.procento === null ? -1 : b.procento; v = x - y || a.minuty - b.minuty; }\n\t\t\treturn v * PB.smer;\n\t\t});\n\t\tvar sl = function (klic, text, vpravo) {\n\t\t\tvar akt = PB.razeni === klic;\n\t\t\treturn '<span class=\"raditko' + (vpravo ? ' vpravo' : '') + (akt ? ' aktivni' : '') + '\" data-razeni=\"' + klic + '\">' + text +\n\t\t\t\t'<span class=\"ms\">' + (akt && PB.smer > 0 ? '&#xe5ce;' : '&#xe5cf;') + '</span></span>';\n\t\t};\n\t\tvar hlava = '<div class=\"kl-hlava pb-hlava\">' + sl('nazev', 'Projekt') + sl('cerpani', 'Čerpání budgetu') + sl('naklik', 'Naklikáno', 1) + sl('zmena', 'Změna', 1) + '</div>';\n\t\t$('pbSeznam').innerHTML = vyber.length ? hlava + vyber.map(function (p) {\n\t\t\tvar c;\n\t\t\tif (p.budget) {\n\t\t\t\tvar u = uroven(p.procento);\n\t\t\t\tc = '<div class=\"cerpani ' + u + '\"><div class=\"cerpani-hor\"><b>' + p.procento.toLocaleString('cs-CZ') + ' %</b><span>' + Math.round(p.naklad).toLocaleString('cs-CZ') + ' / ' + kc(p.budget) + '</span></div>' +\n\t\t\t\t\t'<div class=\"pruh-c ' + u + '\"><i style=\"width:' + Math.min(100, p.procento) + '%\"></i></div></div>';\n\t\t\t} else c = '<div class=\"bez-budgetu\"><span class=\"znacka-mala spi\" style=\"margin:0\">bez budgetu</span></div>';\n\t\t\treturn '<div class=\"pr-radek pb-radek\" data-freelo=\"' + p.id + '\">' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(p.nazev) + '</div><div class=\"pr-kontakt\">' + esc([p.klient, p.cislo].filter(Boolean).join(' · ') || ' ') + '</div></div>' +\n\t\t\t\tc + '<div class=\"naklik\">' + hodiny(p.minuty) + '<small>' + kc(p.naklad) + '</small></div>' +\n\t\t\t\t'<div class=\"zmena-sl\">' + predCasem(String(p.zmena || '').slice(0, 10)) + '</div></div>';\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:20px\">Žádné projekty.</div>';\n\t}\n\t$('pbFiltry').addEventListener('click', function (e) { var c = e.target.closest('[data-f]'); if (!c) return; PB.filtr = c.getAttribute('data-f'); vykresliPalubovku(); });\n\t$('pbHledat').addEventListener('input', vykresliPalubovku);\n\t$('pbObnovit').addEventListener('click', function () { nactiPalubovku(); });\n\t$('mPalubovka').addEventListener('click', function () { ukaz('palubovka'); nactiPalubovku(); });\n\t$('pbSeznam').addEventListener('click', function (e) {\n\t\tvar h = e.target.closest('[data-razeni]');\n\t\tif (h) { var k = h.getAttribute('data-razeni'); if (PB.razeni === k) PB.smer = -PB.smer; else { PB.razeni = k; PB.smer = k === 'nazev' ? 1 : -1; } vykresliPalubovku(); return; }\n\t\tvar r = e.target.closest('[data-freelo]'); if (r) hub('otevri', { url: 'https://app.freelo.io/project/' + r.getAttribute('data-freelo') });\n\t});\n\n\t/* ── notifikace ── */\n\tfunction aktualizujNotifikace(neprectene, nove) {\n\t\tvar b = $('mNotifikacePocet');\n\t\tb.textContent = neprectene || ''; b.classList.toggle('skryte', !neprectene);\n\t\tif (nove) {\n\t\t\t$('toastText').textContent = nove === 1 ? 'Nová notifikace o čerpání budgetu' : nove + ' nové notifikace o čerpání budgetu';\n\t\t\t$('toast').classList.add('vid');\n\t\t\tclearTimeout(window.__toast); window.__toast = setTimeout(function () { $('toast').classList.remove('vid'); }, 6000);\n\t\t\tif (!$('vNotifikace').classList.contains('skryte')) nactiNotifikace();\n\t\t}\n\t}\n\t$('toast').addEventListener('click', function () { $('toast').classList.remove('vid'); ukaz('notifikace'); nactiNotifikace(); });\n\tvar NT = { filtr: 'neprectene', data: null };\n\tfunction vykresliNotifikace(r) {\n\t\tif (r) NT.data = r; else r = NT.data;\n\t\taktualizujNotifikace(r.neprectene);\n\t\tvar volba = function (f, text, pocet) {\n\t\t\treturn '<span class=\"volba' + (NT.filtr === f ? ' aktivni' : '') + '\" data-f=\"' + f + '\">' + text + (pocet !== null ? '<span class=\"pocet\">' + pocet + '</span>' : '') + '</span>';\n\t\t};\n\t\t$('ntFiltry').innerHTML = '<span class=\"segment\">' + volba('', 'Bez filtru', null) + volba('neprectene', 'Nepřečtené', r.neprectene) + '</span>';\n\t\tvar polozky = NT.filtr ? r.polozky.filter(function (n) { return !n.precteno; }) : r.polozky;\n\t\t$('ntSeznam').innerHTML = polozky.length ? polozky.map(function (n) {\n\t\t\tvar titul = n.prah >= 100 ? 'přečerpal budget' : 'dosáhl <b>' + n.prah + ' %</b> budgetu';\n\t\t\treturn '<div class=\"notif p' + n.prah + (n.precteno ? ' precteno' : '') + '\" data-id=\"' + esc(n.id) + '\" data-freelo=\"' + n.projekt + '\">' +\n\t\t\t\t'<div class=\"ikona-n\"><span class=\"ms\">' + (n.prah >= 100 ? '&#xe002;' : '&#xe9e4;') + '</span></div>' +\n\t\t\t\t'<div class=\"telo\"><div class=\"titul\"><b>' + esc(n.nazev) + '</b> ' + titul + '</div>' +\n\t\t\t\t'<div class=\"pod\">' + String(n.procento).replace('.', ',') + ' % · ' + Math.round(n.naklad).toLocaleString('cs-CZ') + ' / ' + kc(n.budget) + ' · ' + predCasem(n.cas.slice(0, 10)) + ' ' + new Date(n.cas).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) + '</div></div>' +\n\t\t\t\t'<span class=\"tecka-n\"></span></div>';\n\t\t}).join('') : '<div class=\"prazdne\" style=\"padding:24px;text-align:center\">' + (NT.filtr && r.polozky.length ? 'Všechno přečteno. Starší notifikace najdeš pod Bez filtru.' : 'Zatím žádné notifikace. Ozvu se, až některý projekt vyčerpá 75 % budgetu.') + '</div>';\n\t}\n\tfunction nactiNotifikace() { hub('notifikace').then(vykresliNotifikace, function () { }); }\n\t$('mNotifikace').addEventListener('click', function () { NT.filtr = 'neprectene'; ukaz('notifikace'); nactiNotifikace(); });\n\t$('ntFiltry').addEventListener('click', function (e) { var c = e.target.closest('[data-f]'); if (!c || !NT.data) return; NT.filtr = c.getAttribute('data-f'); vykresliNotifikace(); });\n\t$('ntVse').addEventListener('click', function () { hub('notifikaceOznac', {}).then(vykresliNotifikace); });\n\t$('ntSeznam').addEventListener('click', function (e) {\n\t\tvar n = e.target.closest('.notif'); if (!n) return;\n\t\thub('notifikaceOznac', { id: n.getAttribute('data-id') }).then(vykresliNotifikace);\n\t\thub('otevri', { url: 'https://app.freelo.io/project/' + n.getAttribute('data-freelo') });\n\t});\n\t// kontrola čerpání na pozadí: chvíli po startu a pak každých 20 minut\n\tfunction kontrolaCerpani() { nactiPalubovku(true); }\n\tsetTimeout(function () { hub('notifikace').then(function (r) { aktualizujNotifikace(r.neprectene); }); kontrolaCerpani(); }, 5000);\n\tsetInterval(kontrolaCerpani, 20 * 60 * 1000);\n\n\n\t/* ── výkazy práce ── */\n\tvar LOGO_MAVEB = 'data:image/png;base64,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';\n\tvar VK = { klienti: null, klient: null, data: null, stav: {}, otevreny: {}, vykaz: null };\n\tfunction hhmm(min) { return Math.floor(min / 60) + ':' + ('0' + (min % 60)).slice(-2); }\n\tfunction hodinyText(min) { var h = Math.floor(min / 60), m = min % 60; return (h ? h + ' h' : '') + (h && m ? ' ' : '') + (m || !h ? m + ' min' : ''); }\n\tfunction hodinyDes(min) { var h = min / 60; return (Math.round(h * 100) / 100).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' h'; }\n\tfunction denIso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }\n\tfunction casText(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }\n\tfunction gcd(a, b) { return b ? gcd(b, a % b) : a; }\n\tfunction obdobiRozsah(st) {\n\t\tvar d = new Date(), y = d.getFullYear(), m = d.getMonth();\n\t\tif (st.obdobi === 'tento') return [denIso(new Date(y, m, 1)), denIso(new Date(y, m + 1, 0))];\n\t\tif (st.obdobi === 'minuly') return [denIso(new Date(y, m - 1, 1)), denIso(new Date(y, m, 0))];\n\t\tif (st.obdobi === 'vlastni') return [st.od || '0000-00-00', st.do || '9999-99-99'];\n\t\treturn ['0000-00-00', '9999-99-99'];\n\t}\n\tfunction zaznamyVObdobi(p) {\n\t\tvar r = obdobiRozsah(VK.stav[p.id]);\n\t\treturn p.zaznamy.filter(function (z) { var d = denIso(new Date(z.od)); return z.min > 0 && d >= r[0] && d <= r[1]; });\n\t}\n\tfunction nactiVykazyKlienty() {\n\t\tif (VK.klienti) return;\n\t\thub('vykazyKlienti').then(function (k) { VK.klienti = k; }, function (e) { var c = $('vkChyba'); c.textContent = 'Klienty se nepodařilo načíst: ' + e.chyba; c.classList.add('vid'); });\n\t}\n\tfunction vkNavrhy() {\n\t\tvar q = norm($('vkHledat').value).trim(), n = $('vkNaseptavac');\n\t\tif (!VK.klienti) { n.innerHTML = '<div class=\"prazdne\">Načítám klienty…</div>'; n.classList.add('otevreny'); return; }\n\t\tvar vyber = VK.klienti.filter(function (k) { return !q || norm(k.kratky + ' ' + k.name + ' ' + k.ico).indexOf(q) >= 0; }).slice(0, 20);\n\t\tn.innerHTML = vyber.length ? vyber.map(function (k) {\n\t\t\treturn '<div class=\"polozka\" data-id=\"' + esc(k.id) + '\"><span class=\"jm\"><b>' + esc(k.kratky) + '</b>' + (k.name !== k.kratky ? ' <span style=\"color:var(--sede)\">' + esc(k.name) + '</span>' : '') + '</span><span class=\"ico\">' + k.aktivni + ' akt.</span></div>';\n\t\t}).join('') : '<div class=\"prazdne\">Žádný klient s aktivním projektem.</div>';\n\t\tn.classList.add('otevreny');\n\t}\n\t$('vkHledat').addEventListener('input', vkNavrhy);\n\t$('vkHledat').addEventListener('focus', vkNavrhy);\n\t$('vkHledat').addEventListener('blur', function () { setTimeout(function () { $('vkNaseptavac').classList.remove('otevreny'); }, 150); });\n\t$('vkNaseptavac').addEventListener('mousedown', function (e) {\n\t\tvar p = e.target.closest('[data-id]'); if (!p) return;\n\t\tvar k = VK.klienti.filter(function (x) { return x.id === p.getAttribute('data-id'); })[0];\n\t\t$('vkHledat').value = k.kratky; $('vkNaseptavac').classList.remove('otevreny');\n\t\tnactiVykazyProjekty(k);\n\t});\n\tfunction nactiVykazyProjekty(k) {\n\t\tVK.klient = k; VK.data = null; VK.stav = {}; VK.otevreny = {};\n\t\t$('vkChyba').classList.remove('vid');\n\t\t$('vkObsah').innerHTML = '<div class=\"nacitani-blok\"><div class=\"oko\"><i></i></div>Načítám záznamy z Freela…</div>';\n\t\thub('vykazyProjekty', { id: k.id }).then(function (d) {\n\t\t\tVK.data = d;\n\t\t\td.projekty.forEach(function (p) { VK.stav[p.id] = { vybrano: false, obdobi: 'vse', od: '', do: '' }; });\n\t\t\tvykresliVykazy();\n\t\t}, function (e) { $('vkObsah').innerHTML = ''; var c = $('vkChyba'); c.textContent = 'Záznamy se nepodařilo načíst: ' + e.chyba; c.classList.add('vid'); });\n\t}\n\tfunction vykresliVykazy() {\n\t\tvar d = VK.data; if (!d) return;\n\t\tif (!d.projekty.length) { $('vkObsah').innerHTML = '<div class=\"karta prazdne\">Klient nemá žádný aktivní projekt se štítkem Grafika.</div>'; return; }\n\t\tvar volba = function (pid, o, t) { return '<span class=\"volba' + (VK.stav[pid].obdobi === o ? ' aktivni' : '') + '\" data-obdobi=\"' + o + '\" data-p=\"' + pid + '\">' + t + '</span>'; };\n\t\tvar html = '<div class=\"seznam\">' + d.projekty.map(function (p) {\n\t\t\tvar st = VK.stav[p.id], z = zaznamyVObdobi(p), min = 0, chybi = z.filter(function (x) { return !x.pozn.trim(); });\n\t\t\tz.forEach(function (x) { min += x.min; });\n\t\t\tvar radek = '<div class=\"vk-proj\" data-proj=\"' + p.id + '\"><div class=\"vk-hlava\">' +\n\t\t\t\t'<input type=\"checkbox\" data-vyber=\"' + p.id + '\"' + (st.vybrano ? ' checked' : '') + '>' +\n\t\t\t\t'<div style=\"min-width:0\"><div class=\"pr-nazev\">' + esc(p.nazev) + '</div><div class=\"pr-kontakt\">' + esc([p.cislo, p.sazba ? p.sazba.toLocaleString('cs-CZ') + ' Kč/h' : ''].filter(Boolean).join(' · ')) + '</div></div>' +\n\t\t\t\t'<div class=\"vk-obdobi\"><span class=\"segment\">' + volba(p.id, 'vse', 'Celý projekt') + volba(p.id, 'minuly', 'Minulý měsíc') + volba(p.id, 'tento', 'Tento měsíc') + volba(p.id, 'vlastni', 'Vlastní') + '</span>' +\n\t\t\t\t(st.obdobi === 'vlastni' ? '<input type=\"date\" data-od=\"' + p.id + '\" value=\"' + st.od + '\"> – <input type=\"date\" data-do=\"' + p.id + '\" value=\"' + st.do + '\">' : '') + '</div>' +\n\t\t\t\t'<div class=\"vk-stat\"><b>' + z.length + '</b> záznamů · <b>' + hhmm(min) + '</b> h</div>' +\n\t\t\t\t(chybi.length ? '<button class=\"vk-chybi\" data-otevri=\"' + p.id + '\"><span class=\"ms\">&#xe002;</span>' + chybi.length + ' bez poznámky</button>' : '<span class=\"vk-chybi ok\"><span class=\"ms\">&#xe86c;</span>poznámky OK</span>') +\n\t\t\t\t'</div>';\n\t\t\tif (VK.otevreny[p.id] && chybi.length) {\n\t\t\t\tradek += '<div class=\"vk-detail\">' + chybi.map(function (x) {\n\t\t\t\t\tvar dt = new Date(x.od);\n\t\t\t\t\treturn '<div class=\"vk-z\" data-z=\"' + x.id + '\" data-p=\"' + p.id + '\"><span class=\"sede\">' + kratkeDatum(denIso(dt)) + ' ' + casText(dt) + '</span><span class=\"sede\">' + esc(x.kdo) + '</span><span class=\"sede\" title=\"' + esc(x.ukol) + '\">' + esc(x.ukol) + '</span><span class=\"sede\" style=\"text-align:right\">' + x.min + ' min</span>' +\n\t\t\t\t\t\t'<input placeholder=\"Co se dělalo…\" data-pozn=\"' + x.id + '\"><button data-ulozit=\"' + x.id + '\">Uložit</button></div>';\n\t\t\t\t}).join('') + '</div>';\n\t\t\t}\n\t\t\treturn radek + '</div>';\n\t\t}).join('') + '</div>';\n\t\tvar vybrane = d.projekty.filter(function (p) { return VK.stav[p.id].vybrano; });\n\t\tvar vz = [], chybiCelkem = 0, minC = 0;\n\t\tvybrane.forEach(function (p) { var z = zaznamyVObdobi(p); vz = vz.concat(z); chybiCelkem += z.filter(function (x) { return !x.pozn.trim(); }).length; });\n\t\tvz.forEach(function (x) { minC += x.min; });\n\t\tvar info = !vybrane.length ? 'Zaškrtni projekty, které mají být ve výkazu.' :\n\t\t\t'Vybráno <b>' + vybrane.length + '</b> ' + (vybrane.length === 1 ? 'projekt' : vybrane.length < 5 ? 'projekty' : 'projektů') + ' · <b>' + vz.length + '</b> záznamů · <b>' + hhmm(minC) + '</b> h' +\n\t\t\t(chybiCelkem ? ' · <span style=\"color:#c94632;font-weight:600\">' + chybiCelkem + ' záznamů ještě nemá poznámku</span>' : '');\n\t\thtml += '<div class=\"vk-lista\"><div class=\"info\">' + info + '</div><button class=\"tlacitko hlavni\" id=\"vkPripravit\"' + (!vybrane.length || chybiCelkem || !vz.length ? ' disabled' : '') + ' style=\"padding:9px 16px;font-size:13px\">Připravit výkaz</button></div>';\n\t\tvar fokus = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-pozn');\n\t\t$('vkObsah').innerHTML = html;\n\t\tif (fokus) { var f = document.querySelector('[data-pozn=\"' + fokus + '\"]'); if (f) f.focus(); }\n\t}\n\t$('vkObsah').addEventListener('click', function (e) {\n\t\tvar t = e.target;\n\t\tvar o = t.closest('[data-obdobi]');\n\t\tif (o) { var st = VK.stav[o.getAttribute('data-p')]; st.obdobi = o.getAttribute('data-obdobi'); vykresliVykazy(); return; }\n\t\tvar ot = t.closest('[data-otevri]');\n\t\tif (ot) { var id = ot.getAttribute('data-otevri'); VK.otevreny[id] = !VK.otevreny[id]; vykresliVykazy(); var i = document.querySelector('.vk-proj[data-proj=\"' + id + '\"] [data-pozn]'); if (i) i.focus(); return; }\n\t\tvar u = t.closest('[data-ulozit]');\n\t\tif (u) { ulozPoznamku(u.getAttribute('data-ulozit')); return; }\n\t\tif (t.id === 'vkPripravit') { pripravVykaz(); return; }\n\t});\n\t$('vkObsah').addEventListener('change', function (e) {\n\t\tvar t = e.target;\n\t\tif (t.hasAttribute('data-vyber')) { VK.stav[t.getAttribute('data-vyber')].vybrano = t.checked; vykresliVykazy(); }\n\t\tif (t.hasAttribute('data-od')) { VK.stav[t.getAttribute('data-od')].od = t.value; vykresliVykazy(); }\n\t\tif (t.hasAttribute('data-do')) { VK.stav[t.getAttribute('data-do')].do = t.value; vykresliVykazy(); }\n\t});\n\t$('vkObsah').addEventListener('keydown', function (e) {\n\t\tif (e.key === 'Enter' && e.target.hasAttribute('data-pozn')) { e.preventDefault(); ulozPoznamku(e.target.getAttribute('data-pozn')); }\n\t});\n\tfunction ulozPoznamku(id) {\n\t\tvar inp = document.querySelector('[data-pozn=\"' + id + '\"]'), btn = document.querySelector('[data-ulozit=\"' + id + '\"]');\n\t\tvar text = inp.value.trim(); if (!text) { inp.focus(); return; }\n\t\tinp.disabled = true; btn.disabled = true; btn.textContent = 'Ukládám…';\n\t\thub('vykazPoznamka', { id: Number(id), pozn: text }).then(function () {\n\t\t\tVK.data.projekty.forEach(function (p) { p.zaznamy.forEach(function (z) { if (String(z.id) === String(id)) z.pozn = text; }); });\n\t\t\tvar dalsi = inp.closest('.vk-z').nextElementSibling;\n\t\t\tvar dalsiId = dalsi && dalsi.getAttribute('data-z');\n\t\t\tvykresliVykazy();\n\t\t\tvar f = dalsiId && document.querySelector('[data-pozn=\"' + dalsiId + '\"]'); if (f) f.focus();\n\t\t}, function (e) { inp.disabled = false; btn.disabled = false; btn.textContent = 'Uložit'; alertChyba('Poznámku se nepodařilo uložit: ' + e.chyba); });\n\t}\n\tfunction alertChyba(t) { var c = $('vkChyba'); c.textContent = t; c.classList.add('vid'); }\n\n\t// úprava časů: pod 5 min → 5 min, celkový čas projektu dorovnaný tak, aby čas × sazba vyšel na celé koruny,\n\t// a žádné dva záznamy jednoho člověka se ve stejný den nepřekrývají\n\tfunction upravCasy(vybrane) {\n\t\tvar vse = [];\n\t\tvybrane.forEach(function (p) {\n\t\t\tvar radky = zaznamyVObdobi(p).map(function (z) {\n\t\t\t\tvar d = new Date(z.od); d.setSeconds(0, 0);\n\t\t\t\treturn { z: z, p: p, start: d.getTime(), den: denIso(d), kdo: z.kdoId || z.kdo, min: Math.max(5, z.min) };\n\t\t\t});\n\t\t\tvar celkem = 0; radky.forEach(function (r) { celkem += r.min; });\n\t\t\tvar krok = p.sazba ? 60 / gcd(p.sazba, 60) : 1, navic = (krok - celkem % krok) % krok;\n\t\t\tif (navic && radky.length) { var nej = radky.slice().sort(function (a, b) { return b.min - a.min; })[0]; nej.min += navic; }\n\t\t\tvse = vse.concat(radky);\n\t\t});\n\t\tvar skup = {};\n\t\tvse.forEach(function (r) { var k = r.kdo + '|' + r.den; (skup[k] = skup[k] || []).push(r); });\n\t\tObject.keys(skup).forEach(function (k) {\n\t\t\tvar konec = 0;\n\t\t\tskup[k].sort(function (a, b) { return a.start - b.start; }).forEach(function (r) {\n\t\t\t\tif (r.start < konec) r.start = konec;\n\t\t\t\tkonec = r.start + r.min * 60000;\n\t\t\t});\n\t\t});\n\t\treturn vse;\n\t}\n\tfunction pripravVykaz() {\n\t\tvar d = VK.data, vybrane = d.projekty.filter(function (p) { return VK.stav[p.id].vybrano && zaznamyVObdobi(p).length; });\n\t\tvar radky = upravCasy(vybrane);\n\t\tvar minCelkem = 0, castka = 0, od = null, doD = null, sazby = {};\n\t\tvar bloky = vybrane.map(function (p) {\n\t\t\tvar r = radky.filter(function (x) { return x.p === p; }).sort(function (a, b) { return a.start - b.start; });\n\t\t\tvar min = 0; r.forEach(function (x) { min += x.min; });\n\t\t\tminCelkem += min; castka += Math.round(min * p.sazba / 60); sazby[p.sazba] = 1;\n\t\t\tr.forEach(function (x) { if (!od || x.den < od) od = x.den; if (!doD || x.den > doD) doD = x.den; });\n\t\t\treturn { p: p, radky: r, min: min };\n\t\t});\n\t\tvar jednaSazba = Object.keys(sazby).length === 1 ? vybrane[0].sazba : null;\n\t\tvar datum = function (iso) { var x = iso.split('-'); return parseInt(x[2], 10) + '. ' + parseInt(x[1], 10) + '. ' + x[0]; };\n\t\tvar dnes = new Date();\n\t\tvar h = '<div class=\"vykaz\">' +\n\t\t\t'<div class=\"vz-hlava\"><img src=\"' + LOGO_MAVEB + '\" alt=\"maveb\"><div class=\"vz-titul\"><h1>Výkaz práce</h1><div>Vystaveno ' + datum(denIso(dnes)) + '</div></div></div>' +\n\t\t\t'<div class=\"vz-info\"><div>' +\n\t\t\t'<div class=\"vz-blok\"><div class=\"vz-l\">Klient</div><div class=\"vz-klient\">' + esc(d.klient.name) + '</div>' + (d.klient.ico ? '<div style=\"color:#666\">IČO ' + esc(d.klient.ico) + '</div>' : '') + '</div>' +\n\t\t\t'<div class=\"vz-blok\"><div class=\"vz-l\">Období</div><div>' + (od === doD ? datum(od) : datum(od) + ' – ' + datum(doD)) + '</div></div>' +\n\t\t\t'<div class=\"vz-blok\"><div class=\"vz-l\">Projekty</div><ul class=\"vz-projekty\">' + bloky.map(function (b) {\n\t\t\t\treturn '<li><span class=\"c\">' + esc(b.p.cislo) + '</span><span>' + esc(b.p.nazev) + '</span><span class=\"h\">' + hodinyDes(b.min) + (jednaSazba ? '' : ' · ' + b.p.sazba.toLocaleString('cs-CZ') + ' Kč/h') + '</span></li>';\n\t\t\t}).join('') + '</ul></div></div>' +\n\t\t\t'<div class=\"vz-souhrn\">' +\n\t\t\t'<div class=\"r\"><span>Odpracovaný čas</span><b>' + hodinyText(minCelkem) + '</b></div>' +\n\t\t\t'<div class=\"r\"><span>V hodinách</span><b>' + hodinyDes(minCelkem) + '</b></div>' +\n\t\t\t'<div class=\"r\"><span>Hodinová sazba</span><b>' + (jednaSazba ? jednaSazba.toLocaleString('cs-CZ') + ' Kč/h' : 'dle projektu') + '</b></div>' +\n\t\t\t'<div class=\"celkem\"><div class=\"l\">Celkem k fakturaci</div><div class=\"v\">' + castka.toLocaleString('cs-CZ') + ' Kč</div><div class=\"p\">bez DPH</div></div>' +\n\t\t\t'</div></div>' +\n\t\t\tbloky.map(function (b) {\n\t\t\t\treturn '<h2><span class=\"c\">' + esc(b.p.cislo) + '</span>' + esc(b.p.nazev) + '</h2><table><thead><tr><th class=\"n\" style=\"width:62px\">Datum</th><th class=\"n\" style=\"width:72px\">Čas</th><th style=\"width:96px\">Kdo</th><th>Činnost</th><th class=\"n r\" style=\"width:40px\">Doba</th></tr></thead><tbody>' +\n\t\t\t\t\tb.radky.map(function (x) {\n\t\t\t\t\t\tvar s0 = new Date(x.start), s1 = new Date(x.start + x.min * 60000);\n\t\t\t\t\t\treturn '<tr><td class=\"n\">' + datum(x.den) + '</td><td class=\"n\">' + casText(s0) + '–' + casText(s1) + '</td><td>' + esc(x.z.kdo) + '</td><td>' + (x.z.ukol ? '<span class=\"u\">' + esc(x.z.ukol) + ' – </span>' : '') + esc(x.z.pozn) + '</td><td class=\"n r\">' + hhmm(x.min) + '</td></tr>';\n\t\t\t\t\t}).join('') +\n\t\t\t\t\t'<tr class=\"soucet\"><td colspan=\"4\">Celkem za projekt · ' + hodinyDes(b.min) + '</td><td class=\"n r\">' + hhmm(b.min) + '</td></tr></tbody></table>';\n\t\t\t}).join('') +\n\t\t\t'<div class=\"vz-pata\"><span>maveb. media s.r.o. · www.maveb.cz</span><span>Výkaz práce · ' + esc(d.klient.kratky) + '</span></div>' +\n\t\t\t'</div>';\n\t\tvar mes = function (iso) { return iso.slice(0, 7); };\n\t\tVK.vykaz = { html: h, nazev: 'Výkaz práce – ' + d.klient.kratky.replace(/[\\/:]/g, '-') + ' – ' + (mes(od) === mes(doD) ? mes(od) : mes(od) + ' až ' + mes(doD)) + '.pdf' };\n\t\t$('vkA4').innerHTML = h; $('vkUlozeno').innerHTML = '';\n\t\t$('vkVyber').classList.add('skryte'); $('vkNahled').classList.remove('skryte');\n\t\t$('vVykazy').scrollTop = 0; window.scrollTo(0, 0);\n\t}\n\t$('vkZpet').addEventListener('click', function () { $('vkNahled').classList.add('skryte'); $('vkVyber').classList.remove('skryte'); });\n\t$('vkUlozit').addEventListener('click', function () {\n\t\tif (!VK.vykaz) return;\n\t\t$('tisk').innerHTML = VK.vykaz.html;\n\t\tvar b = $('vkUlozit'); b.disabled = true;\n\t\thub('vykazUlozit', { nazev: VK.vykaz.nazev }).then(function (r) {\n\t\t\tif (r.zruseno) { b.disabled = false; return; }\n\t\t\tvar pokus = 0;\n\t\t\t(function cekej() {\n\t\t\t\thub('souborExistuje', { cesta: r.cesta }).then(function (ok) {\n\t\t\t\t\tif (!ok && ++pokus < 20) { setTimeout(cekej, 400); return; }\n\t\t\t\t\tb.disabled = false;\n\t\t\t\t\tvar jm = r.cesta.split('/').pop();\n\t\t\t\t\t$('vkUlozeno').innerHTML = ok ? '<div class=\"vk-ulozeno\"><span class=\"ms\">&#xe86c;</span>Uloženo: ' + esc(jm) + '<button class=\"tlacitko\" id=\"vkFinder\">Ukázat ve Finderu</button></div>'\n\t\t\t\t\t\t: '<div class=\"chyba vid\">PDF se nepodařilo uložit.</div>';\n\t\t\t\t\tvar fb = $('vkFinder'); if (fb) fb.onclick = function () { hub('ukazVeFinderu', { cesta: r.cesta }); };\n\t\t\t\t});\n\t\t\t})();\n\t\t}, function (e) { b.disabled = false; $('vkUlozeno').innerHTML = '<div class=\"chyba vid\">' + esc(e.chyba) + '</div>'; });\n\t});\n\t$('mVykazy').addEventListener('click', function () { ukaz('vykazy'); nactiVykazyKlienty(); if (!VK.data) setTimeout(function () { $('vkHledat').focus(); }, 50); });\n\n\t/* ── údržba: štítek Grafika ── */\n\tvar GF = [];\n\t$('gfNajit').addEventListener('click', function () {\n\t\t$('gfNajit').disabled = true; stav('gf', 'Procházím projekty ve Freelu bez štítku…');\n\t\t$('gfSeznam').innerHTML = ''; $('gfPridat').classList.add('skryte');\n\t\thub('stitekNahled').then(function (r) {\n\t\t\t$('gfNajit').disabled = false; GF = r.kandidati;\n\t\t\tvar arch = GF.filter(function (p) { return p.archiv; }).length;\n\t\t\tstav('gf', GF.length ? 'Nalezeno ' + GF.length + ' projektů (z toho ' + arch + ' archivovaných) z ' + r.bezStitku + ' projektů bez štítku. Zkontroluj seznam a potvrď.' : 'Žádný projekt bez štítku podle pravidla nenalezen.', GF.length ? null : true);\n\t\t\t$('gfSeznam').innerHTML = GF.length ? '<div style=\"max-height:260px;overflow:auto;border:1px solid var(--linka);border-radius:10px;margin-bottom:6px\"><table class=\"tabulka\">' +\n\t\t\t\tGF.map(function (p) { return '<tr><td style=\"height:34px;padding:0 12px\">' + esc(p.name) + (p.archiv ? '<span class=\"znacka-mala spi\">archiv</span>' : '') + '</td></tr>'; }).join('') + '</table></div>' : '';\n\t\t\t$('gfPridat').textContent = 'Přidat štítek Grafika (' + GF.length + ')';\n\t\t\t$('gfPridat').classList.toggle('skryte', !GF.length);\n\t\t}, function (e) { $('gfNajit').disabled = false; stav('gf', e.chyba, false); });\n\t});\n\t$('gfPridat').addEventListener('click', function () {\n\t\tvar ids = GF.map(function (p) { return p.id; }), hotovo = 0, chyb = 0, i = 0;\n\t\t$('gfPridat').disabled = true; $('gfNajit').disabled = true;\n\t\t(function dalsi() {\n\t\t\tif (i >= ids.length) {\n\t\t\t\t$('gfPridat').disabled = false; $('gfNajit').disabled = false; $('gfPridat').classList.add('skryte');\n\t\t\t\tstav('gf', 'Hotovo: štítek Grafika přidán u ' + hotovo + ' projektů' + (chyb ? ', ' + chyb + ' se nepodařilo (detaily v logu)' : '') + '.', !chyb);\n\t\t\t\tK.nacteno = false; return;\n\t\t\t}\n\t\t\tvar davka = ids.slice(i, i + 15); i += 15;\n\t\t\tstav('gf', 'Přidávám štítek… ' + Math.min(i, ids.length) + ' / ' + ids.length);\n\t\t\thub('stitekPridej', { ids: davka }).then(function (r) { hotovo += r.ok; chyb += r.chyby.length; dalsi(); },\n\t\t\t\tfunction (e) { $('gfPridat').disabled = false; $('gfNajit').disabled = false; stav('gf', 'Zastaveno po ' + hotovo + ' projektech: ' + e.chyba, false); });\n\t\t})();\n\t});\n\n\t/* ── nastavení ── */\n\tvar NS = {};\n\tfunction stav(sekce, text, ok) { var e = $('st-' + sekce); e.textContent = text || ''; e.className = 'stav ' + (ok === true ? 'ok' : ok === false ? 'ne' : ''); }\n\tfunction nactiNastaveni() {\n\t\thub('nastaveniNacti').then(function (n) {\n\t\t\tNS = n;\n\t\t\t$('nastBanner').classList.toggle('skryte', !n.chybi.length);\n\t\t\t$('sFreeloEmail').value = n.freeloEmail;\n\t\t\t$('sFreeloKlic').value = ''; $('sFreeloKlic').placeholder = n.freeloKlic ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož API klíč';\n\t\t\tvar sab = n.sablony.length ? n.sablony : [{ id: n.freeloSablona, name: 'Šablona #' + n.freeloSablona }];\n\t\t\t$('sSablona').innerHTML = sab.map(function (x) { return '<option value=\"' + x.id + '\"' + (x.id == n.freeloSablona ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');\n\t\t\t$('sFakId').value = n.fakturoidId;\n\t\t\t$('sFakSecret').value = ''; $('sFakSecret').placeholder = n.fakturoidSecret ? '•••••••• (uložený – vyplň jen pro změnu)' : 'vlož Client Secret';\n\t\t\t$('sFakSlug').value = n.fakturoidSlug;\n\t\t\t$('sTenant').value = n.tenant; $('sClient').value = n.client;\n\t\t\t$('sWeb').value = n.webUrl; $('sVzor').value = n.klientVzorUrl; $('sPodslozky').value = n.podslozky;\n\t\t\t$('sExcel').value = n.excel;\n\t\t\t$('sLokalCil').value = n.lokalCil; $('sLokalVzor').value = n.lokalVzor;\n\t\t\tvykresliMs(n.msPrihlasen);\n\t\t\tvar k = Object.keys(n.kratke || {});\n\t\t\t$('sKratke').innerHTML = k.length ? k.map(function (klic) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(/^\\d+$/.test(klic) ? 'IČO ' + klic : klic) + '</td><td><input class=\"pole\" data-klic=\"' + esc(klic) + '\" value=\"' + esc(n.kratke[klic]) + '\"></td></tr>';\n\t\t\t}).join('') : '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné – ukládají se při zakládání projektů.</td></tr>';\n\t\t}, function (e) { stav('freelo', e.chyba, false); });\n\t}\n\tfunction vykresliMs(prihlasen) {\n\t\t$('msStav').innerHTML = prihlasen\n\t\t\t? '<div><div class=\"jm\">Přihlášeno k Microsoft 365</div><div class=\"detail\">Přístup k SharePointu je aktivní.</div></div><span class=\"odkaz\" id=\"msOdhlasit\">Odhlásit</span>'\n\t\t\t: '<div><div class=\"jm\">Nepřihlášeno k Microsoft 365</div><div class=\"detail\">Bez přihlášení se nezaloží složka na SharePointu.</div></div><span class=\"odkaz\" id=\"msPrihlasit\">Přihlásit</span>';\n\t\tvar o = $('msOdhlasit'); if (o) o.onclick = function () { hub('msOdhlasit').then(function () { vykresliMs(false); }); };\n\t\tvar p = $('msPrihlasit'); if (p) p.onclick = prihlasMs;\n\t}\n\tfunction prihlasMs() {\n\t\tstav('microsoft', '');\n\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t.then(function () { return hub('msZacit'); })\n\t\t\t.then(function (r) {\n\t\t\t\t$('msKod').classList.remove('skryte'); $('msKodText').textContent = r.kod;\n\t\t\t\tvar konec = Date.now() + 15 * 60 * 1000;\n\t\t\t\t(function cekej() {\n\t\t\t\t\tsetTimeout(function () {\n\t\t\t\t\t\thub('msDokoncit', { device: r.device }).then(function (x) {\n\t\t\t\t\t\t\tif (x.hotovo) {\n\t\t\t\t\t\t\t\t$('msKod').classList.add('skryte'); vykresliMs(true);\n\t\t\t\t\t\t\t\tstav('microsoft', 'Přihlášeno. Ověřuji SharePoint…');\n\t\t\t\t\t\t\t\thub('nastaveniUloz', { sekce: 'microsoft', tenant: $('sTenant').value, client: $('sClient').value, webUrl: $('sWeb').value, klientVzorUrl: $('sVzor').value, podslozky: $('sPodslozky').value })\n\t\t\t\t\t\t\t\t\t.then(function (t) { stav('microsoft', t, true); }, function (e) { stav('microsoft', e.chyba, false); });\n\t\t\t\t\t\t\t} else if (Date.now() < konec) cekej();\n\t\t\t\t\t\t\telse { $('msKod').classList.add('skryte'); stav('microsoft', 'Přihlášení vypršelo, zkus to znovu.', false); }\n\t\t\t\t\t\t}, function (e) { $('msKod').classList.add('skryte'); stav('microsoft', e.chyba, false); });\n\t\t\t\t\t}, (r.interval || 5) * 1000);\n\t\t\t\t})();\n\t\t\t}, function (e) { stav('microsoft', e.chyba, false); });\n\t}\n\tdocument.querySelectorAll('[data-uloz]').forEach(function (b) {\n\t\tb.addEventListener('click', function () {\n\t\t\tvar sekce = b.getAttribute('data-uloz'), d = { sekce: sekce };\n\t\t\tif (sekce === 'freelo') { d.email = $('sFreeloEmail').value; d.klic = $('sFreeloKlic').value; d.sablona = $('sSablona').value; }\n\t\t\tif (sekce === 'fakturoid') { d.clientId = $('sFakId').value; d.secret = $('sFakSecret').value; d.slug = $('sFakSlug').value; }\n\t\t\tif (sekce === 'microsoft') { d.tenant = $('sTenant').value; d.client = $('sClient').value; d.webUrl = $('sWeb').value; d.klientVzorUrl = $('sVzor').value; d.podslozky = $('sPodslozky').value; }\n\t\t\tif (sekce === 'excel') d.cesta = $('sExcel').value;\n\t\t\tif (sekce === 'lokal') { d.cil = $('sLokalCil').value; d.vzor = $('sLokalVzor').value; }\n\t\t\tif (sekce === 'kratke') {\n\t\t\t\td.mapa = {};\n\t\t\t\tdocument.querySelectorAll('#sKratke input[data-klic]').forEach(function (i) { if (i.value.trim()) d.mapa[i.getAttribute('data-klic')] = i.value.trim(); });\n\t\t\t}\n\t\t\tstav(sekce, 'Ukládám…');\n\t\t\tb.disabled = true;\n\t\t\thub('nastaveniUloz', d).then(function (t) {\n\t\t\t\tb.disabled = false; stav(sekce, t, true); nacteno = false; nactiNastaveni();\n\t\t\t}, function (e) { b.disabled = false; stav(sekce, e.chyba, false); });\n\t\t});\n\t});\n\n\t/* ── aktualizace ── */\n\tvar STITKY = { pridano: 'Přidáno', upraveno: 'Upraveno', opraveno: 'Opraveno' };\n\tfunction zkontrolujAktualizace() {\n\t\t$('aStav').textContent = 'Zjišťuji…'; $('aAktualizovat').classList.add('skryte');\n\t\thub('aktualizaceInfo').then(function (a) {\n\t\t\t$('aStav').textContent = a.nova ? 'Je k dispozici verze ' + a.nejnovejsi : 'Máš nejnovější verzi';\n\t\t\t$('aVerze').textContent = 'Nainstalovaná verze ' + a.verze;\n\t\t\t$('aAktualizovat').classList.toggle('skryte', !a.nova);\n\t\t\t$('aZmeny').innerHTML = a.historie.map(function (v) {\n\t\t\t\treturn '<h4>Verze ' + esc(v.verze) + ' <span style=\"color:var(--sede);font-weight:400\">· ' + esc(v.datum) + '</span></h4><ul>' +\n\t\t\t\t\t(v.zmeny || []).map(function (z) { return '<li><span class=\"pill ' + esc(z[0]) + '\">' + esc(STITKY[z[0]] || z[0]) + '</span>' + esc(z[1]) + '</li>'; }).join('') + '</ul>';\n\t\t\t}).join('');\n\t\t}, function (e) { $('aStav').textContent = 'Aktualizace nejde zjistit'; $('aVerze').textContent = e.chyba; });\n\t}\n\t$('aZkontrolovat').addEventListener('click', zkontrolujAktualizace);\n\t$('aAktualizovat').addEventListener('click', function () {\n\t\t$('aStav').textContent = 'Instaluji…'; $('aAktualizovat').disabled = true;\n\t\thub('aktualizovat').then(function () { }, function (e) { $('aAktualizovat').disabled = false; $('aStav').textContent = 'Aktualizace se nepovedla'; $('aVerze').textContent = e.chyba; });\n\t});\n\n\t/* ── načtení formuláře ── */\n\tfunction nactiFormular() {\n\t\t$('nacitani').classList.remove('skryte');\n\t\thub('init').then(function (d) {\n\t\t\tnacteno = true;\n\t\t\tS.klienti = d.klienti; S.kratke = d.kratke || {}; S.excelKlienti = d.excelKlienti || [];\n\t\t\tS.cislo = d.cislo; S.rok = d.rok; S.podslozky = d.podslozky || []; S.tym = d.tym || [];\n\t\t\tvykresliTym();\n\t\t\t$('cislo').textContent = d.cislo;\n\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\t$('nazev').focus();\n\t\t\tprekresli();\n\t\t\tif (S.predvyber) { vyberKlienta(S.predvyber); S.predvyber = null; $('nazev').focus(); }\n\t\t}, function (e) {\n\t\t\t$('nacitani').classList.add('skryte');\n\t\t\tchyba('Nepodařilo se načíst data: ' + e.chyba);\n\t\t});\n\t}\n\n\tfunction resetFormular() {\n\t\tchyba('');\n\t\tS.klient = null; S.volbaSlozky = null; S.vybrani = []; vykresliTym();\n\t\t['nazev', 'hledat', 'kratky', 'budget'].forEach(function (i) { $(i).value = ''; });\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\t$('prubeh').classList.add('skryte'); $('slozkaKlienta').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte'); $('vybranyObal').classList.add('skryte'); $('novyKlient').classList.add('skryte');\n\t\t$('nadpis').textContent = 'Nový projekt';\n\t\tprekresli();\n\t}\n\n\t/* ── přehled ── */\n\tvar MESICE = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];\n\tfunction trend(el, ted, pred, popis) {\n\t\tvar e = $(el);\n\t\tif (!pred && !ted) { e.className = 'trend stejne'; e.textContent = popis; return; }\n\t\tvar rozdil = ted - pred, pct = pred ? Math.round(rozdil / pred * 100) : null;\n\t\te.className = 'trend ' + (rozdil > 0 ? 'nahoru' : rozdil < 0 ? 'dolu' : 'stejne');\n\t\te.textContent = (rozdil > 0 ? '▲ ' : rozdil < 0 ? '▼ ' : '= ') + (rozdil > 0 ? '+' : '') + rozdil + (pct !== null ? ' (' + (pct > 0 ? '+' : '') + pct + ' %)' : '') + ' ' + popis;\n\t}\n\t$('obnovit').addEventListener('click', function () { nactiPrehled(true); });\n\tfunction nactiPrehled(obnovit) {\n\t\t$('prehledStav').textContent = obnovit ? 'Načítám z Freela…' : 'Načítám…';\n\t\tvar h = new Date().getHours();\n\t\t$('pozdrav').textContent = h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer';\n\t\thub('prehled', { obnovit: !!obnovit }).then(function (p) {\n\t\t\t$('prehledStav').textContent = 'Aktualizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });\n\t\t\t$('chybaPrehled').classList.remove('vid');\n\t\t\t$('kMesic').textContent = p.tentoMesic;\n\t\t\ttrend('tMesic', p.tentoMesic, p.minulyDoDne, 'oproti stejnému dni minulého měsíce');\n\t\t\t$('kRok').textContent = p.letos;\n\t\t\ttrend('tRok', p.letos, p.loniStejne, 'oproti loňsku ke stejnému dni');\n\t\t\t$('kZakazky').textContent = p.zakazkyLetos;\n\t\t\t$('tZakazky').className = 'trend stejne';\n\t\t\t$('tZakazky').textContent = 'loni celkem ' + p.zakazkyLoni;\n\t\t\tvar max = Math.max.apply(null, p.mesice.map(function (m) { return Math.max(m.pocet, m.loni); }).concat([1]));\n\t\t\t$('graf').innerHTML = p.mesice.map(function (m) {\n\t\t\t\tvar mes = MESICE[parseInt(m.klic.slice(5), 10) - 1];\n\t\t\t\treturn '<div class=\"sl\"><div class=\"dvojice\">' +\n\t\t\t\t\t'<div class=\"bar loni\" style=\"height:' + (m.loni / max * 100) + '%\" title=\"o rok dříve: ' + m.loni + '\"></div>' +\n\t\t\t\t\t'<div class=\"bar\" style=\"height:' + (m.pocet / max * 100) + '%\" title=\"' + m.pocet + '\"><span>' + (m.pocet || '') + '</span></div>' +\n\t\t\t\t\t'</div><div class=\"mes\">' + mes + '</div></div>';\n\t\t\t}).join('');\n\t\t\tvar maxK = p.topKlienti.length ? p.topKlienti[0][1] : 1;\n\t\t\t$('topKlienti').innerHTML = p.topKlienti.map(function (k) {\n\t\t\t\treturn '<tr><td>' + esc(k[0]) + '<div class=\"pruh\" style=\"width:' + (k[1] / maxK * 100) + '%\"></div></td><td class=\"pr\">' + k[1] + '</td></tr>';\n\t\t\t}).join('') || '<tr><td class=\"pr\" style=\"text-align:left\">Zatím žádné zakázky.</td></tr>';\n\t\t\t$('posledni').innerHTML = p.posledni.map(function (z) {\n\t\t\t\treturn '<tr><td class=\"mono\">' + esc(z.cislo) + '</td><td>' + esc(z.nazev) + '<div style=\"color:var(--sede);font-size:12px\">' + esc(z.klient) + '</div></td></tr>';\n\t\t\t}).join('');\n\t\t}, function (e) {\n\t\t\t$('prehledStav').textContent = '';\n\t\t\tvar c = $('chybaPrehled'); c.textContent = 'Přehled se nepodařilo načíst: ' + e.chyba; c.classList.add('vid');\n\t\t});\n\t}\n\tsetTimeout(function () { hub('aktualizaceTicho').then(function (n) { $('mNova').classList.toggle('skryte', !n); }); }, 4000);\n\t/* ── menu: sbalení, vzhled, hledání ── */\n\tfunction nastavSbaleni(ano) {\n\t\tdocument.documentElement.classList.toggle('sbalene', !!ano);\n\t\t$('mSbal').innerHTML = '<span class=\"ms\">' + (ano ? '&#xf716;' : '&#xf717;') + '</span>';\n\t\t$('mSbal').title = ano ? 'Rozbalit menu' : 'Sbalit menu';\n\t}\n\t$('mSbal').addEventListener('click', function () {\n\t\tvar ano = !document.documentElement.classList.contains('sbalene');\n\t\tnastavSbaleni(ano); hub('volby', { menuSbalene: ano });\n\t});\n\tvar TEMA = 'auto', MQ = window.matchMedia('(prefers-color-scheme: dark)');\n\tfunction pouzijTema() {\n\t\tvar tmave = TEMA === 'tmavy' || (TEMA === 'auto' && MQ.matches);\n\t\tdocument.documentElement.classList.toggle('tmavy', tmave);\n\t\t$('mTemaIk').innerHTML = TEMA === 'tmavy' ? '&#xe51c;' : TEMA === 'svetly' ? '&#xe518;' : '&#xeb37;';\n\t\t$('mTemaTxt').textContent = 'Vzhled: ' + ({ auto: 'automaticky', svetly: 'světlý', tmavy: 'tmavý' })[TEMA];\n\t}\n\ttry { MQ.addEventListener('change', pouzijTema); } catch (e) { MQ.addListener(pouzijTema); }\n\t$('mTema').addEventListener('click', function () {\n\t\tTEMA = { auto: 'svetly', svetly: 'tmavy', tmavy: 'auto' }[TEMA];\n\t\tpouzijTema(); hub('volby', { tema: TEMA });\n\t});\n\tpouzijTema();\n\tfunction rychleHledani() { ukaz('poptavky'); if (!P.nacteno) nactiPoptavky(true); setTimeout(function () { $('popHledat').focus(); $('popHledat').select(); }, 50); }\n\t$('mHledat').addEventListener('click', rychleHledani);\n\twindow.addEventListener('keydown', function (e) { if (e.metaKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); rychleHledani(); } });\n\n\thub('info').then(function (i) {\n\t\t$('verze').textContent = (i.email ? i.email + ' · ' : '') + 'verze ' + i.verze;\n\t\t$('mJmeno').textContent = i.jmeno || 'Eyes Hub';\n\t\t$('mAvatar').innerHTML = avatarHtml(i.jmeno || 'E H', i.avatar);\n\t\tTEMA = i.tema || 'auto'; pouzijTema();\n\t\tnastavSbaleni(!!i.menuSbalene);\n\t\tif (i.chybi.length) { ukaz('nastaveni'); nactiNastaveni(); return; }\n\t\tif (!i.msPrihlasen) {\n\t\t\tvar b = $('msBanner'); b.classList.remove('skryte');\n\t\t\t$('msBannerBtn').onclick = function () { ukaz('nastaveni'); nactiNastaveni(); };\n\t\t}\n\t\tnactiPrehled();\n\t}, function () { nactiPrehled(); });\n\n\t/* ── našeptávač klientů ── */\n\tvar nalezeno = [], aktivni = 0;\n\tfunction hledej(q) {\n\t\tvar n = norm(q).trim();\n\t\tif (!n) return [];\n\t\tvar cisla = n.replace(/\\s/g, '');\n\t\tvar slova = n.split(/\\s+/);\n\t\tvar out = [];\n\t\tS.klienti.forEach(function (k) {\n\t\t\tvar jm = norm(k.name), skore = -1;\n\t\t\tif (/^\\d+$/.test(cisla) && k.ico && k.ico.indexOf(cisla) >= 0) skore = k.ico.indexOf(cisla) === 0 ? 0 : 2;\n\t\t\telse if (slova.every(function (s) { return jm.indexOf(s) >= 0; })) skore = jm.indexOf(n) === 0 ? 0 : (jm.indexOf(' ' + slova[0]) >= 0 ? 1 : 2);\n\t\t\tif (skore >= 0) out.push({ k: k, s: skore });\n\t\t});\n\t\tout.sort(function (a, b) { return a.s - b.s || a.k.name.localeCompare(b.k.name, 'cs'); });\n\t\treturn out.slice(0, 20).map(function (x) { return x.k; });\n\t}\n\tfunction zvyrazni(text, q) {\n\t\tvar n = norm(q).trim(); if (!n) return esc(text);\n\t\tvar t = norm(text), i = t.indexOf(n);\n\t\tif (i < 0) return esc(text);\n\t\treturn esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + n.length)) + '</mark>' + esc(text.slice(i + n.length));\n\t}\n\tfunction vykresliNaseptavac() {\n\t\tvar q = $('hledat').value, box = $('naseptavac');\n\t\tif (!q.trim()) { box.classList.remove('otevreny'); return; }\n\t\tnalezeno = hledej(q);\n\t\tif (aktivni > nalezeno.length) aktivni = 0;\n\t\tvar h = '';\n\t\tif (!nalezeno.length) h += '<div class=\"prazdne\">Klient „' + esc(q) + '“ ve Fakturoidu není.</div>';\n\t\tnalezeno.forEach(function (k, i) {\n\t\t\th += '<div class=\"polozka' + (i === aktivni ? ' aktivni' : '') + '\" data-i=\"' + i + '\"><span class=\"jm\">' + zvyrazni(k.name, q) + '</span>' +\n\t\t\t\t(k.ico ? '<span class=\"ico\">' + zvyrazni(k.ico, q.replace(/\\s/g, '')) + '</span>' : '') + '</div>';\n\t\t});\n\t\th += '<div class=\"polozka nova' + (aktivni === nalezeno.length ? ' aktivni' : '') + '\" data-i=\"' + nalezeno.length + '\">＋ Založit nového klienta' + (q.trim() ? ' „' + esc(q.trim()) + '“' : '') + '</div>';\n\t\tbox.innerHTML = h;\n\t\tbox.classList.add('otevreny');\n\t\tvar a = box.querySelector('.aktivni'); if (a) a.scrollIntoView({ block: 'nearest' });\n\t}\n\t$('hledat').addEventListener('input', function () { aktivni = 0; vykresliNaseptavac(); });\n\t$('hledat').addEventListener('focus', vykresliNaseptavac);\n\t$('hledat').addEventListener('keydown', function (e) {\n\t\tvar max = nalezeno.length;\n\t\tif (e.key === 'ArrowDown') { aktivni = Math.min(max, aktivni + 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'ArrowUp') { aktivni = Math.max(0, aktivni - 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'Enter') { e.preventDefault(); zvol(aktivni); }\n\t\telse if (e.key === 'Escape') { $('naseptavac').classList.remove('otevreny'); }\n\t});\n\t$('naseptavac').addEventListener('mousedown', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\te.preventDefault(); zvol(parseInt(p.getAttribute('data-i'), 10));\n\t});\n\tdocument.addEventListener('mousedown', function (e) { if (!e.target.closest('#hledaniObal')) $('naseptavac').classList.remove('otevreny'); });\n\n\tfunction zvol(i) {\n\t\t$('naseptavac').classList.remove('otevreny');\n\t\tif (i >= nalezeno.length) { otevriNovehoKlienta($('hledat').value.trim()); return; }\n\t\tvyberKlienta(nalezeno[i]);\n\t}\n\n\tfunction navrhKratkeho(k) {\n\t\tvar klic = k.ico || k.name;\n\t\tif (S.kratke[klic]) return S.kratke[klic];\n\t\tvar navrh = bezPravniFormy(k.name);\n\t\tS.excelKlienti.forEach(function (x) { if (slug(x).toLowerCase() === slug(navrh).toLowerCase()) navrh = x; });\n\t\treturn navrh;\n\t}\n\tfunction vyberKlienta(k) {\n\t\tS.klient = k; S.volbaSlozky = null;\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('vybranyObal').classList.remove('skryte');\n\t\t$('vybranyJmeno').textContent = k.name;\n\t\t$('vybranyDetail').textContent = [k.ico ? 'IČO ' + k.ico : 'bez IČO', [k.street, [k.zip, k.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ');\n\t\t$('kratky').value = navrhKratkeho(k);\n\t\tprekresli();\n\t\t$('budget').focus();\n\t}\n\t$('zmenitKlienta').addEventListener('click', function () {\n\t\tS.klient = null;\n\t\t$('vybranyObal').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus(); $('hledat').select();\n\t\tprekresli();\n\t});\n\n\t/* ── nový klient ── */\n\tfunction otevriNovehoKlienta(dotaz) {\n\t\tchyba('');\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.remove('skryte');\n\t\t['nkIco', 'nkNazev', 'nkUlice', 'nkMesto', 'nkPsc', 'nkDic', 'nkEmail'].forEach(function (i) { $(i).value = ''; });\n\t\tvar cisla = (dotaz || '').replace(/\\s/g, '');\n\t\tif (/^\\d{6,8}$/.test(cisla)) { $('nkIco').value = cisla; nactiAres(); }\n\t\telse { $('nkNazev').value = dotaz || ''; $('nkIco').focus(); }\n\t}\n\tfunction nactiAres() {\n\t\tvar ico = $('nkIco').value.replace(/\\s/g, '');\n\t\tif (!/^\\d{1,8}$/.test(ico)) { chyba('IČO musí mít až 8 číslic.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkAres'); b.disabled = true; b.textContent = 'Načítám…';\n\t\thub('ares', { ico: ico }).then(function (k) {\n\t\t\tb.disabled = false; b.textContent = 'Načíst z ARES';\n\t\t\tif (k.existujici) { vyberKlienta(k.existujici); return; }\n\t\t\t$('nkIco').value = k.ico || ico; $('nkNazev').value = k.name || ''; $('nkUlice').value = k.street || '';\n\t\t\t$('nkMesto').value = k.city || ''; $('nkPsc').value = k.zip || ''; $('nkDic').value = k.dic || '';\n\t\t\t$('nkEmail').focus();\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Načíst z ARES'; chyba(e.chyba); $('nkNazev').focus(); });\n\t}\n\t$('nkAres').addEventListener('click', nactiAres);\n\t$('nkIco').addEventListener('keydown', function (e) { if (e.key === 'Enter') nactiAres(); });\n\t$('nkZrusit').addEventListener('click', function () {\n\t\tchyba('');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus();\n\t});\n\t$('nkUlozit').addEventListener('click', function () {\n\t\tvar k = { ico: $('nkIco').value.replace(/\\s/g, ''), name: $('nkNazev').value.trim(), street: $('nkUlice').value.trim(), city: $('nkMesto').value.trim(), zip: $('nkPsc').value.trim(), dic: $('nkDic').value.trim(), email: $('nkEmail').value.trim() };\n\t\tif (!k.name) { chyba('Vyplň oficiální název klienta.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkUlozit'); b.disabled = true; b.textContent = 'Ukládám…';\n\t\thub('novyKlient', k).then(function (novy) {\n\t\t\tb.disabled = false; b.textContent = 'Uložit do Fakturoidu';\n\t\t\tif (!S.klienti.some(function (x) { return x.id === novy.id; })) S.klienti.push(novy);\n\t\t\tvyberKlienta(novy);\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Uložit do Fakturoidu'; chyba(e.chyba); });\n\t});\n\n\t$('tym').addEventListener('click', function (e) {\n\t\tvar c = e.target.closest('.clovek'); if (!c) return;\n\t\tvar id = parseInt(c.getAttribute('data-id'), 10), i = S.vybrani.indexOf(id);\n\t\tif (i >= 0) S.vybrani.splice(i, 1); else S.vybrani.push(id);\n\t\tvykresliTym(); prekresli();\n\t});\n\n\t/* ── budget ── */\n\t$('budget').addEventListener('input', function () {\n\t\tvar c = this.value.replace(/\\D/g, '');\n\t\tthis.value = c ? Number(c).toLocaleString('cs-CZ') : '';\n\t\tprekresli();\n\t});\n\tfunction budget() { return parseInt($('budget').value.replace(/\\D/g, ''), 10) || 0; }\n\n\t/* ── náhled ── */\n\tfunction hodnoty() {\n\t\tvar kr = $('kratky').value.trim();\n\t\treturn {\n\t\t\tnazev: $('nazev').value.trim(), kratky: kr,\n\t\t\tfreelo: kr + ' / ' + $('nazev').value.trim() + ' / ' + S.cislo,\n\t\t\tslozka: S.cislo + '-' + slug(kr).toUpperCase() + '-' + slug($('nazev').value.trim()).toLowerCase(),\n\t\t\tcesta: skupina(kr) + ' / ' + (S.volbaSlozky ? S.volbaSlozky.nazev : slug(kr).toLowerCase()) + ' / podklady-maveb / ' + S.rok + ' /'\n\t\t};\n\t}\n\tfunction prekresli() {\n\t\tvar h = hodnoty(), pripraveno = h.nazev && S.klient && h.kratky;\n\t\t$('zalozit').disabled = !pripraveno;\n\t\t$('listaInfo').textContent = pripraveno ? 'Zkontroluj náhled a založ projekt.' : (!h.nazev ? 'Vyplň název zakázky.' : 'Vyber klienta.');\n\t\tvar x = function (v, z) { return v ? esc(v) : '<span style=\"color:var(--slaby)\">' + z + '</span>'; };\n\t\t$('nahled').innerHTML =\n\t\t\t'<dt>Tabulka · ' + esc(S.rok) + '</dt><dd>' + esc(S.cislo) + ' · ' + x(h.nazev, 'název zakázky') + ' · ' + x(h.kratky, 'klient') + '</dd>' +\n\t\t\t'<dt>Projekt ve Freelu</dt><dd>' + (h.nazev && h.kratky ? esc(h.freelo) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(budget() ? '<span class=\"stitek\">budget ' + budget().toLocaleString('cs-CZ') + ' Kč</span>' : '') +\n\t\t\t(S.vybrani.length ? '<br><span class=\"cesta\">+ ' + esc(S.tym.filter(function (c) { return S.vybrani.indexOf(c.id) >= 0; }).map(function (c) { return c.jmeno; }).join(', ')) + '</span>' : '') + '</dd>' +\n\t\t\t'<dt>Složka na SharePointu</dt><dd><span class=\"cesta\">' + (h.kratky ? esc(h.cesta) : '…') + '</span><br>' +\n\t\t\t(h.nazev && h.kratky ? esc(h.slozka) : '<span style=\"color:var(--slaby)\">…</span>') +\n\t\t\t(S.podslozky.length ? '<br><span class=\"cesta\">└ ' + esc(S.podslozky.join(', ')) + '</span>' : '') + '</dd>' +\n\t\t\t'<dt>Složka na Macu</dt><dd><span class=\"cesta\">Zakázky /</span> ' + (h.nazev && h.kratky ? esc(h.slozka) : '<span style=\"color:var(--slaby)\">…</span>') + '</dd>';\n\t}\n\t['nazev', 'kratky'].forEach(function (i) { $(i).addEventListener('input', function () { if (i === 'kratky') S.volbaSlozky = null; prekresli(); }); });\n\t$('nazev').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); (S.klient ? $('budget') : $('hledat')).focus(); } });\n\t$('budget').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('zalozit').disabled) $('zalozit').click(); });\n\n\t/* ── složka klienta ── */\n\tvar slozky = [];\n\tfunction ukazVyberSlozky(info) {\n\t\tslozky = info.slozky || [];\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('slozkaKlienta').classList.remove('skryte');\n\t\t$('skTitulek').textContent = 'Složku klienta „' + info.navrh + '“ jsem v knihovně ' + info.knihovna + ' nenašel';\n\t\t$('skText').textContent = 'Pokud je klient nový, založ mu složku. Pokud má složku pod jiným názvem, vyber ji ze seznamu.';\n\t\t$('skNova').textContent = '＋ Založit novou složku „' + info.navrh + '“';\n\t\t$('skNova').onclick = function () { S.volbaSlozky = { nazev: info.navrh, nova: true }; zpetKFormulari(); spust(); };\n\t\t$('skHledat').value = ''; vykresliSlozky();\n\t\t$('skHledat').focus();\n\t}\n\tfunction vykresliSlozky() {\n\t\tvar q = norm($('skHledat').value);\n\t\tvar h = '';\n\t\tslozky.filter(function (s) { return !q || norm(s).indexOf(q) >= 0; }).slice(0, 200).forEach(function (s) {\n\t\t\th += '<div class=\"polozka\" data-s=\"' + esc(s) + '\"><span class=\"jm\">' + esc(s) + '</span></div>';\n\t\t});\n\t\t$('skSeznam').innerHTML = h || '<div class=\"prazdne\">Nic nenalezeno.</div>';\n\t}\n\t$('skHledat').addEventListener('input', vykresliSlozky);\n\t$('skSeznam').addEventListener('click', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\tS.volbaSlozky = { nazev: p.getAttribute('data-s'), nova: false };\n\t\tzpetKFormulari(); spust();\n\t});\n\tfunction zpetKFormulari() {\n\t\t$('slozkaKlienta').classList.add('skryte');\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\tprekresli();\n\t}\n\t$('skZpet').addEventListener('click', zpetKFormulari);\n\n\t/* ── založení ── */\n\t$('zalozit').addEventListener('click', spust);\n\t$('zavrit').addEventListener('click', function () { resetFormular(); ukaz('prehled'); });\n\n\tfunction spust() {\n\t\tchyba('');\n\t\tvar h = hodnoty();\n\t\tif (!S.volbaSlozky) {\n\t\t\tvar b = $('zalozit'); b.disabled = true; b.textContent = 'Kontroluji SharePoint…';\n\t\t\thub('spKlient', { kratky: h.kratky }).then(function (info) {\n\t\t\t\tb.textContent = 'Založit projekt'; b.disabled = false;\n\t\t\t\tif (info.nalezeno) { S.volbaSlozky = { nazev: info.nazev, nova: false }; prekresli(); zalozit(); }\n\t\t\t\telse ukazVyberSlozky(info);\n\t\t\t}, function (e) { b.textContent = 'Založit projekt'; b.disabled = false; chyba('SharePoint: ' + e.chyba); });\n\t\t\treturn;\n\t\t}\n\t\tzalozit();\n\t}\n\n\tvar KROKY = [\n\t\t['excel', 'Číslo zakázky v tabulce'],\n\t\t['freelo', 'Projekt ve Freelu (šablona, budget, štítek Grafika)'],\n\t\t['sharepoint', 'Složka na SharePointu'],\n\t\t['lokalni', 'Složka na Macu (Zakázky)'],\n\t\t['pin', 'Odkaz na složku připnutý ve Freelu']\n\t];\n\tfunction krok(id, stav, pozn) {\n\t\tvar li = $('k-' + id);\n\t\tli.querySelector('.znak').className = 'znak ' + stav;\n\t\tli.querySelector('.znak').textContent = stav === 'ok' ? '✓' : stav === 'ne' ? '!' : stav === 'preskoceno' ? '–' : '';\n\t\tif (pozn !== undefined) li.querySelector('.pozn').innerHTML = pozn;\n\t}\n\n\tfunction zalozit() {\n\t\tvar h = hodnoty(), k = S.klient;\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('prubeh').classList.remove('skryte');\n\t\t$('nadpis').textContent = 'Zakládám projekt';\n\t\t$('kroky').innerHTML = KROKY.map(function (x) {\n\t\t\treturn '<li id=\"k-' + x[0] + '\"><span class=\"znak\"></span><div><div>' + esc(x[1]) + '</div><div class=\"pozn\"></div></div></li>';\n\t\t}).join('');\n\t\tvar V = { cislo: S.cislo, projektId: null, url: null, chyby: 0 };\n\n\t\tkrok('excel', 'bezi');\n\t\thub('excel', { nazev: h.nazev, kratky: h.kratky, klicKratky: k.ico || k.name }).then(function (r) {\n\t\t\tV.cislo = r.cislo; S.cislo = r.cislo; $('cislo').textContent = r.cislo;\n\t\t\th = hodnoty();\n\t\t\tkrok('excel', 'ok', esc(r.cislo) + ' · list ' + esc(S.rok));\n\t\t\tkrok('freelo', 'bezi');\n\t\t\treturn hub('freelo', { nazev: h.nazev, kratky: h.kratky, cislo: V.cislo, klient: k, budget: budget(), spolupracovnici: S.vybrani }).then(function (f) {\n\t\t\t\tV.projektId = f.projektId;\n\t\t\t\tV.chyby += f.chyby.length;\n\t\t\t\tkrok('freelo', f.chyby.length ? 'ne' : 'ok', esc(h.freelo) + '<br>' + f.kroky.map(esc).join(' · ') + (f.chyby.length ? '<br><b>' + f.chyby.map(esc).join('<br>') + '</b>' : ''));\n\t\t\t}, function (e) { V.chyby++; krok('freelo', 'ne', esc(e.chyba)); });\n\t\t}, function (e) {\n\t\t\tkrok('excel', 'ne', esc(e.chyba) + '<br>Projekt jsem proto nezakládal.');\n\t\t\t['freelo', 'sharepoint', 'lokalni', 'pin'].forEach(function (x) { krok(x, 'preskoceno'); });\n\t\t\tthrow 'stop';\n\t\t}).then(function () {\n\t\t\tkrok('sharepoint', 'bezi');\n\t\t\treturn hub('sharepoint', { slozka: h.slozka, kratky: h.kratky, volba: S.volbaSlozky }).then(function (r) {\n\t\t\t\tV.url = r.url;\n\t\t\t\tkrok('sharepoint', 'ok', esc(h.cesta) + ' ' + esc(h.slozka));\n\t\t\t}, function (e) { V.chyby++; krok('sharepoint', 'ne', esc(e.chyba)); });\n\t\t}).then(function () {\n\t\t\tkrok('lokalni', 'bezi');\n\t\t\treturn hub('lokalni', { slozka: h.slozka }).then(function (r) {\n\t\t\t\tV.lokal = r.cesta;\n\t\t\t\tkrok('lokalni', 'ok', esc(r.cesta) + (r.vzor ? '' : ' (vzorová složka nenalezena – založena prázdná)'));\n\t\t\t}, function (e) { V.chyby++; krok('lokalni', 'ne', esc(e.chyba)); });\n\t\t}).then(function () {\n\t\t\tif (!V.url || !V.projektId) { krok('pin', 'preskoceno'); return; }\n\t\t\tkrok('pin', 'bezi');\n\t\t\treturn hub('pin', { projektId: V.projektId, url: V.url }).then(function () { krok('pin', 'ok'); },\n\t\t\t\tfunction (e) { V.chyby++; krok('pin', 'ne', esc(e.chyba)); });\n\t\t}).then(function () { hotovo(V); }, function (e) { if (e !== 'stop') chyba(String(e && e.chyba || e)); hotovo(V); });\n\t}\n\n\tfunction hotovo(V) {\n\t\t$('nadpis').textContent = V.chyby ? 'Hotovo, ale něco se nepovedlo' : 'Projekt ' + V.cislo + ' je založený';\n\t\tvar t = $('vysledekTlacitka'), h = '';\n\t\tif (V.projektId) h += '<button class=\"tlacitko\" id=\"otFreelo\">Otevřít ve Freelu</button>';\n\t\tif (V.url) h += '<button class=\"tlacitko\" id=\"otSlozka\">Otevřít SharePoint</button>';\n\t\tif (V.lokal) h += '<button class=\"tlacitko\" id=\"otLokal\">Otevřít ve Finderu</button>';\n\t\th += '<button class=\"tlacitko\" id=\"dalsi\">Založit další</button><button class=\"tlacitko hlavni\" id=\"konec\">Hotovo</button>';\n\t\tt.innerHTML = h;\n\t\tif (V.projektId) $('otFreelo').onclick = function () { hub('otevri', { url: 'https://app.freelo.io/project/' + V.projektId }); };\n\t\tif (V.url) $('otSlozka').onclick = function () { hub('otevri', { url: V.url }); };\n\t\tif (V.lokal) $('otLokal').onclick = function () { hub('otevriSlozku', { cesta: V.lokal }); };\n\t\t$('dalsi').onclick = function () { resetFormular(); nactiFormular(); };\n\t\t$('konec').onclick = function () { resetFormular(); nacteno = false; ukaz('prehled'); nactiPrehled(); };\n\t}\n})();\n</script>\n<div id=\"tisk\"></div>\n</body>\n</html>\n";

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
				}).map(function (w) { return { id: w.id, jmeno: w.fullname, avatar: avatarUrl(w.fullname) }; });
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
		if (akce === 'lokalni') {
			var cil = (N.lokalCil || VYCHOZI_LOKAL_CIL).replace(/\/+$/, '');
			var vzor = N.lokalVzor || VYCHOZI_LOKAL_VZOR;
			var nova = cil + '/' + d.slozka;
			try { sh('test -d ' + q(cil)); } catch (e) { throw new Error('Složka ' + cil + ' na Macu neexistuje (Nastavení → Složka na Macu).'); }
			try { sh('test -e ' + q(nova)); throw new Error('Složka „' + d.slozka + '“ už na Macu existuje.'); } catch (e) { if (/existuje/.test(e.message)) throw e; }
			var maVzor = true;
			try { sh('test -d ' + q(vzor)); } catch (e) { maVzor = false; }
			if (maVzor) sh('/usr/bin/ditto ' + q(vzor) + ' ' + q(nova));
			else sh('mkdir -p ' + q(nova));
			return { cesta: nova, vzor: maVzor };
		}
		if (akce === 'otevriSlozku') { sh('/usr/bin/open ' + q(d.cesta)); return true; }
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

	// Údržba: projekty bez štítku pojmenované podle pravidla KLIENT / Název projektu / 0001-26 dostanou štítek Grafika
	var VZOR_ZAKAZKY = /^[^\/]+\/.+\/\s*\d{4}-\d{2}\s*$/;
	var STITEK_ID = null;
	function stitekNahled() {
		var bez = freeloStrankovane('/all-projects?tags[]=without', 'projects');
		var uzMa = {};
		freeloStrankovane('/all-projects?tags[]=' + encodeURIComponent(STITEK_PROJEKTU), 'projects').forEach(function (p) { uzMa[p.id] = 1; });
		var kandidati = bez.filter(function (p) {
			var st = p.state && (p.state.state || p.state);
			return !uzMa[p.id] && st !== 'template' && VZOR_ZAKAZKY.test(String(p.name || ''));
		}).map(function (p) {
			var st = p.state && (p.state.state || p.state);
			return { id: p.id, name: p.name, archiv: st === 'archived' };
		});
		return { kandidati: kandidati, bezStitku: bez.length };
	}
	function stitekPridej(ids) {
		if (!STITEK_ID) {
			var r = freelo('GET', '/project-labels/find-available');
			var vse = r.labels || (r.data && r.data.labels) || [];
			var st = vse.filter(function (l) { return String(l.name || '').trim().toLowerCase() === STITEK_PROJEKTU.toLowerCase(); })[0];
			if (!st || !st.id) throw new Error('Veřejný štítek „' + STITEK_PROJEKTU + '“ jsem mezi dostupnými štítky nenašel.');
			STITEK_ID = st.id;
		}
		var ok = 0, chyby = [];
		ids.forEach(function (id) {
			try { freelo('POST', '/project-labels/add-to-project/' + id, { id: STITEK_ID }); ok++; }
			catch (e) { chyby.push(id + ': ' + e.message); }
		});
		try { sh('rm -f ' + q(DIR + '/projekty.json')); } catch (e) { }
		KLIENTI_DATA = null;
		if (chyby.length) log('štítek Grafika: ' + chyby.join('; '));
		return { ok: ok, chyby: chyby };
	}

	/* ── Poptávky (projekt Mavebáci / Poptávky služeb ve Freelu, plní je plugin z webu) ── */

	var POPTAVKY_PROJEKT = 105836;
	// Fotky uživatelů z Freela (API je nevrací; veřejné adresy avatarů z webového Freela). Ostatní mají kolečko s iniciálami.
	var AVATARY = {
		'Michal Brada': '551d5fb8-586f-4992-8602-875be4adb768',
		'Jiří Vohnický': '7a720a95-e085-4cd9-b815-4b5632cb2fb6',
		'Ondřej Zikeš': 'b83e5d63-c786-4a3c-976e-d6fd4e013b34',
		'Vašek Blažek': '63ee46eb-6123-4fc2-a943-7c2343956773',
		'Marek Kotrouš': '3b5a8410-6a5e-49de-b7a5-16347f946258'
	};
	function avatarUrl(jmeno) {
		var u = (N.avatary && N.avatary[jmeno]) || AVATARY[jmeno];
		return u ? 'https://app.freelo.io/public/file/avatar?uuid=' + u : '';
	}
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
					avatar: avatarUrl((u.worker && (u.worker.name || u.worker.fullname)) || ''),
					stitky: (u.labels || []).map(function (l) { return { n: l.name, c: l.color || '' }; }),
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

	// ve Freelu pracují dvě firmy – bereme jen projekty s veřejným štítkem Grafika (aktivní i archivované)
	function projektyFreelo() {
		var mapa = {};
		freeloStrankovane('/all-projects?tags[]=' + encodeURIComponent(STITEK_PROJEKTU), 'projects').forEach(function (p) {
			if (p && p.id) mapa[p.id] = p;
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
		if (!obnovit && c && c.cas && c.v === 3 && Date.now() - c.cas < 3600 * 1000) return c.projekty;
		var projekty = projektyFreelo().map(function (p) {
			var st = p.state && (p.state.state || p.state);
			return { id: p.id, name: p.name, date_add: p.date_add, aktivni: !st || st === 'active' };
		});
		zapis(cesta, JSON.stringify({ v: 3, cas: Date.now(), projekty: projekty }));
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


	/* ── Klienti: faktury z Fakturoidu + projekty z Freela ── */

	// faktury se drží v mezipaměti (faktury.json); poprvé se stáhnou za poslední roky, pak jen změny (updated_since)
	function fakturyCache(obnovit) {
		var cesta = DIR + '/faktury.json';
		var c = null;
		try { c = JSON.parse(cti(cesta) || 'null'); } catch (e) { }
		var od = (new Date().getFullYear() - 3) + '-01-01';
		if (!obnovit && c && c.cas && c.od === od && Date.now() - c.cas < 15 * 60 * 1000) return c.faktury;
		var mapa = {}, dotaz;
		if (c && c.sync && c.od === od) {
			c.faktury.forEach(function (f) { mapa[f.id] = f; });
			dotaz = 'updated_since=' + encodeURIComponent(c.sync);
		} else {
			dotaz = 'since=' + encodeURIComponent(od + 'T00:00:00+01:00');
		}
		var sync = new Date().toISOString();
		for (var p = 1; p <= 300; p++) {
			var d = fakturoid('/accounts/' + N.fakturoid.slug + '/invoices.json?' + dotaz + '&page=' + p) || [];
			d.forEach(function (f) {
				if (f.document_type === 'proforma' || f.proforma) { delete mapa[f.id]; return; }
				var cislo = function (x) { var n = parseFloat(x); return isNaN(n) ? 0 : n; };
				mapa[f.id] = {
					id: f.id, c: f.number, s: f.subject_id, d: f.issued_on, sp: f.due_on, pl: f.paid_on || null,
					st: f.status, z: cislo(f.native_subtotal != null ? f.native_subtotal : f.subtotal),
					t: cislo(f.native_total != null ? f.native_total : f.total), cur: f.currency, u: f.html_url
				};
			});
			if (d.length < 40) break;
		}
		var faktury = Object.keys(mapa).map(function (i) { return mapa[i]; });
		zapis(cesta, JSON.stringify({ cas: Date.now(), sync: sync, od: od, faktury: faktury }));
		return faktury;
	}

	function klicJmena(t) { return bezDiakritiky(String(t || '')).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
	function platnaFaktura(f) { return f.st !== 'cancelled' && f.st !== 'uncollectible'; }
	function neuhrazena(f) { return platnaFaktura(f) && !f.pl && f.st !== 'paid'; }

	var KLIENTI_DATA = null;
	function sestavKlienty(obnovit) {
		var subjekty = klientiZFakturoidu();
		var faktury = fakturyCache(obnovit);
		var projekty = [];
		try { projekty = projektyFreeloCache(obnovit); } catch (e) { log('klienti projekty: ' + e.message); }
		var kr = N.kratkeNazvy || {};
		var podleId = {}, podleJmena = {}, vsichni = [];
		subjekty.forEach(function (k) {
			var e = {
				id: String(k.id), fid: k.id, name: k.name, kratky: kr[k.ico] || kr[k.name] || bezPravniFormy(k.name),
				ico: k.ico, dic: k.dic, adresa: [k.street, [k.zip, k.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
				email: k.email, k: k, fak: [], proj: []
			};
			podleId[e.id] = e; vsichni.push(e);
			[e.kratky, bezPravniFormy(k.name)].forEach(function (j) { var x = klicJmena(j); if (x && !podleJmena[x]) podleJmena[x] = e; });
		});
		faktury.forEach(function (f) { var e = podleId[String(f.s)]; if (e) e.fak.push(f); });
		// klient podle čísla zakázky z tabulky (je spolehlivější než začátek názvu ve Freelu, např. „IVAR“ × „IVAR CS“)
		var klientCisla = {};
		try {
			var rokT = new Date().getFullYear(), listy = [];
			for (var y = rokT - 3; y <= rokT; y++) listy.push(String(y));
			var tab = xlsxCti(listy);
			Object.keys(tab).forEach(function (l) {
				var sl = sloupce(tab[l]);
				tab[l].radky.slice(1).forEach(function (rr) {
					var c = String(rr[sl.cislo] || '').trim(), k = String(rr[sl.klient] || '').trim();
					if (/^\d+-\d{2}$/.test(c) && k) klientCisla[c] = k;
				});
			});
		} catch (e) { log('klienti tabulka: ' + e.message); }
		var klice = Object.keys(podleJmena);
		function najdi(jmeno) {
			var x = klicJmena(jmeno);
			if (!x) return null;
			if (podleJmena[x]) return podleJmena[x];
			// zkrácený název (IVAR → IVAR CS) jen když je shoda jednoznačná
			var kand = klice.filter(function (k) { return x.length >= 3 && (k.indexOf(x) === 0 || x.indexOf(k) === 0) && podleJmena[k] && !podleJmena[k].jenFreelo; });
			var ruzne = kand.map(function (k) { return podleJmena[k]; }).filter(function (e, i, a) { return a.indexOf(e) === i; });
			return ruzne.length === 1 ? ruzne[0] : null;
		}
		projekty.forEach(function (p) {
			var cast = String(p.name || '').split(' / ');
			if (cast.length < 2) return;
			var cislo = (String(p.name).match(/(\d{4}-\d{2})\s*$/) || [])[1];
			var e = (cislo && klientCisla[cislo] && najdi(klientCisla[cislo])) || najdi(cast[0]);
			var x = klicJmena(cast[0]);
			if (!x) return;
			if (!e) {
				e = { id: 'f-' + x, name: cast[0].trim(), kratky: cast[0].trim(), jenFreelo: true, fak: [], proj: [] };
				podleJmena[x] = e; podleId[e.id] = e; vsichni.push(e);
			}
			e.proj.push(p);
		});
		KLIENTI_DATA = { podleId: podleId, vsichni: vsichni, cas: Date.now() };
		return KLIENTI_DATA;
	}

	function souhrnKlienta(e, ted) {
		var rok = String(ted.getFullYear()), loni = String(ted.getFullYear() - 1);
		var dnes = ted.toISOString().slice(0, 10), loniDnes = loni + dnes.slice(4);
		var letos = 0, loniKDni = 0, loniCelkem = 0, dluh = 0, poSplatnosti = 0, posledniF = null, posledniP = null;
		e.fak.forEach(function (f) {
			if (!platnaFaktura(f)) return;
			var r = String(f.d || '').slice(0, 4);
			if (r === rok) letos += f.z;
			if (r === loni) { loniCelkem += f.z; if (f.d <= loniDnes) loniKDni += f.z; }
			if (neuhrazena(f)) { dluh += f.t; if (f.sp && f.sp < dnes) poSplatnosti += f.t; }
			if (!posledniF || f.d > posledniF.d) posledniF = f;
		});
		var aktivni = 0;
		e.proj.forEach(function (p) {
			if (p.aktivni) aktivni++;
			var d = String(p.date_add || '').slice(0, 10);
			if (!posledniP || d > posledniP.d) posledniP = { d: d, nazev: p.name };
		});
		var akt = null;
		if (posledniF) akt = { d: posledniF.d, typ: 'faktura', text: 'Faktura ' + posledniF.c };
		if (posledniP && (!akt || posledniP.d > akt.d)) akt = { d: posledniP.d, typ: 'projekt', text: String(posledniP.nazev).split(' / ')[1] || posledniP.nazev };
		return {
			id: e.id, name: e.name, kratky: e.kratky, ico: e.ico || '', jenFreelo: !!e.jenFreelo,
			letos: Math.round(letos), loniKDni: Math.round(loniKDni), loni: Math.round(loniCelkem),
			dluh: Math.round(dluh), poSplatnosti: Math.round(poSplatnosti),
			aktivniProjekty: aktivni, projektu: e.proj.length, faktur: e.fak.length, aktivita: akt
		};
	}

	function klienti(obnovit) {
		var data = sestavKlienty(obnovit), ted = new Date();
		var seznam = data.vsichni.filter(function (e) { return e.fak.length || e.proj.length; }).map(function (e) { return souhrnKlienta(e, ted); });
		return { klienti: seznam, rok: ted.getFullYear(), bezHistorie: data.vsichni.length - seznam.length };
	}

	function klientDetail(id) {
		if (!KLIENTI_DATA || Date.now() - KLIENTI_DATA.cas > 15 * 60 * 1000) sestavKlienty(false);
		var e = KLIENTI_DATA.podleId[String(id)];
		if (!e) throw new Error('Klient nenalezen.');
		var ted = new Date(), rok = ted.getFullYear();
		var mesice = [];
		for (var m = 0; m < 12; m++) mesice.push({ letos: 0, loni: 0 });
		var roky = {};
		e.fak.forEach(function (f) {
			if (!platnaFaktura(f) || !f.d) return;
			var r = parseInt(f.d.slice(0, 4), 10), mm = parseInt(f.d.slice(5, 7), 10) - 1;
			roky[r] = (roky[r] || 0) + f.z;
			if (r === rok) mesice[mm].letos += f.z;
			if (r === rok - 1) mesice[mm].loni += f.z;
		});
		var faktury = e.fak.slice().sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; }).slice(0, 60).map(function (f) {
			return { id: f.id, cislo: f.c, datum: f.d, splatnost: f.sp, zaplaceno: f.pl, stav: f.st, bezDph: Math.round(f.z), sDph: Math.round(f.t), mena: f.cur, url: f.u, dluh: neuhrazena(f) };
		});
		var projekty = e.proj.slice().sort(function (a, b) {
			if (a.aktivni !== b.aktivni) return a.aktivni ? -1 : 1;
			return a.date_add < b.date_add ? 1 : -1;
		}).map(function (p) {
			var c = String(p.name).split(' / ');
			return { id: p.id, nazev: c.length > 1 ? c[1] : p.name, cislo: c.length > 2 ? c[c.length - 1] : '', datum: String(p.date_add || '').slice(0, 10), aktivni: !!p.aktivni };
		});
		var souhrn = souhrnKlienta(e, ted);
		var platne = e.fak.filter(platnaFaktura);
		return {
			souhrn: souhrn, name: e.name, kratky: e.kratky, ico: e.ico || '', dic: e.dic || '', adresa: e.adresa || '', email: e.email || '',
			klient: e.k || null, fakturoidUrl: e.fid ? 'https://app.fakturoid.cz/' + N.fakturoid.slug + '/subjects/' + e.fid : '',
			mesice: mesice, roky: Object.keys(roky).sort().reverse().map(function (r) { return { rok: r, castka: Math.round(roky[r]) }; }),
			prumer: platne.length ? Math.round(platne.reduce(function (a, f) { return a + f.z; }, 0) / platne.length) : 0,
			faktury: faktury, fakturCelkem: e.fak.length, projekty: projekty, rok: rok
		};
	}


	/* ── Palubovka: čerpání budgetů aktivních projektů Grafiky + notifikace ── */
	var PRAHY = [75, 90, 100];
	function notifikaceCti() {
		try { return JSON.parse(cti(DIR + '/notifikace.json') || 'null') || { polozky: [], odeslano: {} }; } catch (e) { return { polozky: [], odeslano: {} }; }
	}
	function notifikaceZapis(n) {
		n.polozky = n.polozky.slice(0, 200);
		zapis(DIR + '/notifikace.json', JSON.stringify(n));
	}
	function castka(x) { return x && x.amount != null ? parseFloat(x.amount) / 100 : null; }
	function palubovka() {
		var projekty = freeloStrankovane('/all-projects?tags[]=' + encodeURIComponent(STITEK_PROJEKTU), 'projects').filter(function (p) {
			var st = p.state && (p.state.state || p.state);
			return st === 'active';
		}).map(function (p) {
			var c = String(p.name || '').split(' / ');
			var budget = castka(p.budget), naklad = castka(p.real_cost) || 0;
			var maBudget = budget !== null && budget > 0;
			return {
				id: p.id, name: p.name, klient: c.length > 1 ? c[0].trim() : '', nazev: c.length > 1 ? c[1].trim() : p.name,
				cislo: c.length > 2 ? c[c.length - 1].trim() : '', budget: maBudget ? budget : null, naklad: naklad,
				minuty: p.real_minutes_spent || 0, minutyBudget: p.minutes_budget || null,
				procento: maBudget ? Math.round(naklad / budget * 1000) / 10 : null,
				zmena: p.date_edited_at || p.date_add, vznik: p.date_add
			};
		});
		// notifikace při překročení 75 / 90 / 100 % – každá hranice u projektu jen jednou
		var n = notifikaceCti(), nove = 0, ted = new Date().toISOString();
		projekty.forEach(function (p) {
			if (p.procento === null) return;
			var dosazeno = PRAHY.filter(function (h) { return p.procento >= h; });
			if (!dosazeno.length) return;
			var h = dosazeno[dosazeno.length - 1], klic = p.id + ':' + h;
			if (n.odeslano[klic]) return;
			dosazeno.forEach(function (x) { n.odeslano[p.id + ':' + x] = ted; });
			n.polozky.unshift({ id: klic + ':' + Date.now(), projekt: p.id, nazev: p.name, prah: h, procento: p.procento, budget: p.budget, naklad: p.naklad, cas: ted, precteno: false });
			nove++;
		});
		if (nove) notifikaceZapis(n);
		zapis(DIR + '/palubovka.json', JSON.stringify({ cas: Date.now(), projekty: projekty }));
		return { projekty: projekty, nove: nove, neprectene: n.polozky.filter(function (x) { return !x.precteno; }).length };
	}
	function notifikace() {
		var n = notifikaceCti();
		return { polozky: n.polozky, neprectene: n.polozky.filter(function (x) { return !x.precteno; }).length };
	}
	function notifikaceOznac(id) {
		var n = notifikaceCti();
		n.polozky.forEach(function (x) { if (!id || x.id === id) x.precteno = true; });
		notifikaceZapis(n);
		return notifikace();
	}


	/* ── Výkazy práce: záznamy z Freela pro PDF výkaz k fakturaci ── */
	function vykazyKlienti() {
		var data = sestavKlienty(false);
		return data.vsichni.filter(function (e) { return e.proj.some(function (p) { return p.aktivni; }); }).map(function (e) {
			return { id: e.id, kratky: e.kratky, name: e.name, ico: e.ico || '', aktivni: e.proj.filter(function (p) { return p.aktivni; }).length };
		});
	}
	function zaznamyProjektu(id) {
		var vse = [];
		for (var p = 0; p < 40; p++) {
			var d = freelo('GET', '/work-reports?projects_ids[]=' + id + '&p=' + p);
			var pole = [];
			if (d.data) {
				if (Array.isArray(d.data)) pole = d.data;
				else Object.keys(d.data).forEach(function (k) { if (Array.isArray(d.data[k]) && !pole.length) pole = d.data[k]; });
			}
			vse = vse.concat(pole);
			if (!pole.length || !d.total || vse.length >= d.total) break;
		}
		return vse;
	}
	function vykazyProjekty(id) {
		if (!KLIENTI_DATA || Date.now() - KLIENTI_DATA.cas > 15 * 60 * 1000) sestavKlienty(false);
		var e = KLIENTI_DATA.podleId[String(id)];
		if (!e) throw new Error('Klient nenalezen.');
		var projekty = e.proj.filter(function (p) { return p.aktivni; }).map(function (p) {
			var c = String(p.name).split(' / ');
			var zaznamy = zaznamyProjektu(p.id).map(function (z) {
				return {
					id: z.id, od: z.date_reported, min: z.minutes || 0,
					kdo: (z.worker && z.worker.fullname) || (z.author && z.author.fullname) || '', kdoId: (z.worker && z.worker.id) || 0,
					ukol: (z.task && z.task.name) || '', pozn: z.note || '',
					cena: z.cost && z.cost.amount != null ? parseFloat(z.cost.amount) : 0
				};
			}).sort(function (a, b) { return a.od < b.od ? -1 : a.od > b.od ? 1 : 0; });
			var min = 0, cena = 0;
			zaznamy.forEach(function (z) { min += z.min; cena += z.cena; });
			return {
				id: p.id, name: p.name, nazev: c.length > 1 ? c[1].trim() : p.name, cislo: c.length > 2 ? c[c.length - 1].trim() : '',
				sazba: min ? Math.round(cena / min * 60 / 100) : 0, zaznamy: zaznamy
			};
		});
		return { klient: { kratky: e.kratky, name: e.name, ico: e.ico || '' }, projekty: projekty };
	}
	function vykazPoznamka(id, pozn) {
		try { freelo('POST', '/work-reports/' + id, { note: pozn }); }
		catch (er) {
			if (er.kod === 404 || er.kod === 405) freelo('PUT', '/work-reports/' + id, { note: pozn });
			else throw er;
		}
		return true;
	}
	// PDF: uložení přes dialog a tisk připraveného výkazu (blok #tisk) z okna aplikace do souboru A4
	function vykazUlozit(nazev) {
		ObjC.import('AppKit');
		var panel = $.NSSavePanel.savePanel;
		panel.nameFieldStringValue = nazev;
		panel.allowedFileTypes = $(['pdf']);
		panel.directoryURL = $.NSURL.fileURLWithPath(sh('echo $HOME').trim() + '/Downloads');
		if (panel.runModal != 1) return { zruseno: true };
		var cesta = panel.URL.path.js;
		try { sh('rm -f ' + q(cesta)); } catch (e) { }
		var pi = $.NSPrintInfo.sharedPrintInfo.copy;
		pi.paperSize = $.NSMakeSize(595.28, 841.89);
		pi.topMargin = 34; pi.bottomMargin = 34; pi.leftMargin = 0; pi.rightMargin = 0;
		pi.horizontalPagination = 1; // přizpůsobit šířce
		pi.verticallyCentered = false; pi.horizontallyCentered = false;
		pi.jobDisposition = $.NSPrintSaveJob;
		pi.dictionary.setObjectForKey($.NSURL.fileURLWithPath(cesta), $.NSPrintJobSavingURL);
		var op = OKNO.web.printOperationWithPrintInfo(pi);
		op.showsPrintPanel = false;
		op.showsProgressPanel = false;
		op.view.frame = $.NSMakeRect(0, 0, 595, 842);
		op.runOperationModalForWindowDelegateDidRunSelectorContextInfo(OKNO.win, $(), $(), $());
		return { cesta: cesta };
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
			lokalCil: N.lokalCil || VYCHOZI_LOKAL_CIL, lokalVzor: N.lokalVzor || VYCHOZI_LOKAL_VZOR,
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
		if (sekce === 'lokal') {
			var c2 = String(d.cil || '').trim().replace(/\/+$/, ''), v2 = String(d.vzor || '').trim().replace(/\/+$/, '');
			try { sh('test -d ' + q(c2)); } catch (e) { throw new Error('Složka neexistuje: ' + c2); }
			if (v2) { try { sh('test -d ' + q(v2)); } catch (e) { throw new Error('Vzorová složka neexistuje: ' + v2); } }
			N.lokalCil = c2; N.lokalVzor = v2; ulozNastaveni();
			return 'Uloženo. Projekty se budou zakládat v ' + c2 + (v2 ? ' podle vzoru.' : ' jako prázdné složky.');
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
		if (akce === 'klienti') return klienti(!!d.obnovit);
		if (akce === 'palubovka') return palubovka();
		if (akce === 'vykazyKlienti') return vykazyKlienti();
		if (akce === 'vykazyProjekty') return vykazyProjekty(d.id);
		if (akce === 'vykazPoznamka') return vykazPoznamka(d.id, String(d.pozn || '').trim());
		if (akce === 'vykazUlozit') return vykazUlozit(d.nazev || 'Výkaz práce.pdf');
		if (akce === 'souborExistuje') return sh('test -s ' + q(d.cesta) + ' && echo 1 || echo 0').trim() === '1';
		if (akce === 'ukazVeFinderu') { sh('/usr/bin/open -R ' + q(d.cesta)); return true; }
		if (akce === 'notifikace') return notifikace();
		if (akce === 'notifikaceOznac') return notifikaceOznac(d.id || null);
		if (akce === 'stitekNahled') return stitekNahled();
		if (akce === 'stitekPridej') return stitekPridej(d.ids || []);
		if (akce === 'klientDetail') return klientDetail(d.id);
		if (akce === 'poptavkaDetail') return poptavkaDetail(d.id);
		if (akce === 'poptavkaPresun') {
			freelo('POST', '/task/' + d.id + '/move/' + d.tasklistId, {});
			return true;
		}
		if (akce === 'info') {
			var jmeno = N.jmeno || '';
			if (!jmeno && N.freeloEmail && klicCti('freelo')) {
				try { var ja = freelo('GET', '/users/me'); jmeno = (ja.user && ja.user.fullname) || ''; N.jmeno = jmeno; MOJE_ID = ja.user && ja.user.id; ulozNastaveni(); } catch (e) { }
			}
			return { verze: verze(), email: N.freeloEmail || '', jmeno: jmeno, avatar: avatarUrl(jmeno), chybi: chybi(), msPrihlasen: msPrihlasen(), tema: N.tema || 'auto', menuSbalene: !!N.menuSbalene };
		}
		if (akce === 'volby') {
			if (d.tema !== undefined) N.tema = d.tema;
			if (d.menuSbalene !== undefined) N.menuSbalene = !!d.menuSbalene;
			ulozNastaveni(); return true;
		}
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
