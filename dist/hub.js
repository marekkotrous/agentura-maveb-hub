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
			'silent', 'show-error',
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
		var d = http('POST', tokenUrl + '/devicecode', { form: { client_id: N.ms.client, scope: MS_SCOPE } });
		if (d.kod !== 200 || !d.data) {
			throw new Error('Přihlášení k Microsoftu nejde spustit: ' + ((d.data && d.data.error_description) || d.kod) + '\nZkontroluj ID tenanta a aplikace (Nastavení → Microsoft 365).');
		}
		app.setTheClipboardTo(d.data.user_code);
		app.openLocation(d.data.verification_uri);
		oznam('Jednorázové přihlášení k Microsoft 365.\n\nV prohlížeči se otevřela stránka přihlášení. Vlož tam kód (už je ve schránce):\n\n' +
			d.data.user_code + '\n\nPřihlas se svým účtem maveb, potvrď přístup a pak klikni na Hotovo.', ['Zrušit', 'Hotovo']);
		var konec = Date.now() + (d.data.expires_in || 900) * 1000;
		var pauza = d.data.interval || 5;
		while (Date.now() < konec) {
			var t = http('POST', tokenUrl + '/token', {
				form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: N.ms.client, device_code: d.data.device_code }
			});
			if (t.kod === 200 && t.data && t.data.access_token) {
				klicUloz('microsoft', t.data.refresh_token);
				msToken = t.data.access_token;
				return msToken;
			}
			var chyba = t.data && t.data.error;
			if (chyba === 'authorization_pending' || chyba === 'slow_down') {
				if (chyba === 'slow_down') pauza += 5;
				delay(pauza);
				continue;
			}
			throw new Error('Přihlášení k Microsoftu se nepovedlo: ' + ((t.data && t.data.error_description) || t.kod));
		}
		throw new Error('Přihlášení k Microsoftu vypršelo. Zkus to znovu.');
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
		am.addItemWithTitleActionKeyEquivalent('Ukončit ' + NAZEV, 'terminate:', 'q');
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
		try {
			var p = DIR + '/log.txt';
			var stary = cti(p) || '';
			if (stary.length > 200000) stary = stary.slice(-100000);
			zapis(p, stary + new Date().toISOString() + '  ' + t + '\n');
		} catch (e) { }
	}

	// Otevře okno s HTML a čeká, dokud se nezavře.
	// Stránka volá aplikaci přes fetch('eyeshub://api/AKCE?d=JSON') – vlastní URL schéma, bez blocků/callbacků.
	function okno(html, titulek, sirka, vyska, obsluha) {
		ObjC.import('Cocoa');
		ObjC.import('WebKit');
		var stav = { win: null, web: null, html: html, zavreno: false };
		var trida = 'EyesHubMost' + Date.now() + Math.floor(Math.random() * 1000);

		function odpovez(ukol, telo) {
			var data = $.NSString.alloc.initWithUTF8String(telo).dataUsingEncoding($.NSUTF8StringEncoding);
			var odp = $.NSHTTPURLResponse.alloc.initWithURLStatusCodeHTTPVersionHeaderFields(
				ukol.request.URL, 200, 'HTTP/1.1',
				$({ 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }));
			ukol.didReceiveResponse(odp);
			ukol.didReceiveData(data);
			ukol.didFinish;
		}

		ObjC.registerSubclass({
			name: trida,
			superclass: 'NSObject',
			protocols: ['WKURLSchemeHandler', 'NSWindowDelegate'],
			methods: {
				'webView:startURLSchemeTask:': {
					types: ['void', ['id', 'id']],
					implementation: function (wv, ukol) {
						var odpoved;
						var akce = '?';
						try {
							var url = ukol.request.URL.absoluteString.js;
							var m = url.match(/^eyeshub:\/\/app\/api\/([\w-]+)(?:\?d=(.*))?$/);
							if (!m) throw new Error('Neplatný požadavek: ' + url);
							akce = m[1];
							var d = m[2] ? JSON.parse(decodeURIComponent(m[2])) : {};
							log('akce ' + akce);
							odpoved = { ok: true, data: obsluha(akce, d, stav) };
						} catch (e) {
							log('chyba ' + akce + ': ' + ((e && e.message) || e));
							odpoved = { ok: false, chyba: String((e && e.message) || e) };
						}
						try {
							odpovez(ukol, JSON.stringify(odpoved === undefined ? { ok: true } : odpoved));
						} catch (e) { log('odpověď selhala: ' + e); }
						if (!stav.zavreno) {
							$.NSApp.activateIgnoringOtherApps(true);
							stav.win.makeKeyAndOrderFront(null);
						}
					}
				},
				'webView:stopURLSchemeTask:': {
					types: ['void', ['id', 'id']],
					implementation: function () { }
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
		cfg.setURLSchemeHandlerForURLScheme(most, 'eyeshub');
		var ramec = $.NSMakeRect(0, 0, sirka, vyska);
		var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(ramec, 1 | 2 | 4 | 8, 2, false);
		win.title = titulek;
		win.releasedWhenClosed = false;
		win.minSize = $.NSMakeSize(560, 520);
		win.delegate = most;
		var web = $.WKWebView.alloc.initWithFrameConfiguration(ramec, cfg);
		web.autoresizingMask = 2 | 16;
		win.contentView = web;
		web.loadHTMLStringBaseURL(html, $.NSURL.URLWithString('eyeshub://app/'));
		stav.win = win;
		stav.web = web;
		hlavniMenu();
		$.NSApp.setActivationPolicy(0);
		win.center;
		$.NSApp.activateIgnoringOtherApps(true);
		win.makeKeyAndOrderFront(null);
		log('okno otevřeno: ' + titulek);
		$.NSApp.runModalForWindow(win);
		log('okno zavřeno');
		win.orderOut(null);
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
		am.addItemWithTitleActionKeyEquivalent('Ukončit ' + NAZEV, 'terminate:', 'q');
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
	function okno(html, titulek, sirka, vyska, obsluha) {
		ObjC.import('Cocoa');
		ObjC.import('WebKit');
		var stav = { win: null, web: null, html: html };
		var trida = 'EyesHubMost' + Date.now() + Math.floor(Math.random() * 1000);
		ObjC.registerSubclass({
			name: trida,
			superclass: 'NSObject',
			protocols: ['WKScriptMessageHandler', 'NSWindowDelegate'],
			methods: {
				'userContentController:didReceiveScriptMessage:': {
					types: ['void', ['id', 'id']],
					implementation: function (ucc, zprava) {
						var z;
						try { z = JSON.parse(ObjC.unwrap(zprava.body)); } catch (e) { return; }
						var odpoved;
						try {
							odpoved = { id: z.id, ok: true, data: obsluha(z.akce, z.data || {}, stav) };
						} catch (e) {
							odpoved = { id: z.id, ok: false, chyba: String((e && e.message) || e) };
						}
						if (!stav.zavreno) {
							$.NSApp.activateIgnoringOtherApps(true);
							stav.win.makeKeyAndOrderFront(null);
						}
						if (stav.web) stav.web.evaluateJavaScriptCompletionHandler('window.__odpoved && window.__odpoved(' + JSON.stringify(odpoved) + ');void 0', $());
					}
				},
				'windowWillClose:': {
					types: ['void', ['id']],
					implementation: function () { $.NSApp.stopModal; }
				}
			}
		});
		var most = $[trida].alloc.init;
		var cfg = $.WKWebViewConfiguration.alloc.init;
		cfg.userContentController.addScriptMessageHandlerName(most, 'hub');
		var ramec = $.NSMakeRect(0, 0, sirka, vyska);
		var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(ramec, 1 | 2 | 4 | 8, 2, false);
		win.title = titulek;
		win.releasedWhenClosed = false;
		win.minSize = $.NSMakeSize(560, 520);
		win.delegate = most;
		var web = $.WKWebView.alloc.initWithFrameConfiguration(ramec, cfg);
		web.autoresizingMask = 2 | 16;
		win.contentView = web;
		web.loadHTMLStringBaseURL(html, $());
		stav.win = win;
		stav.web = web;
		hlavniMenu();
		$.NSApp.setActivationPolicy(0);
		win.center;
		$.NSApp.activateIgnoringOtherApps(true);
		win.makeKeyAndOrderFront(null);
		$.NSApp.runModalForWindow(win);
		win.orderOut(null);
	}

	/* ── Nový projekt ── */

	var UI_NOVY_PROJEKT = "<!DOCTYPE html>\n<html lang=\"cs\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n:root {\n\t--bg: #f4f3ef; --karta: #fff; --text: #16161a; --sede: #6d6d75; --linka: #e4e2dc;\n\t--zluta: #ffc21a; --modra: #1aa3e8; --cervena: #ee4036; --zelena: #22b45e; --fokus: #1aa3e8;\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; height: 100%; }\nbody {\n\tfont: 14px/1.45 -apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Helvetica Neue\", sans-serif;\n\tcolor: var(--text); background: var(--bg); -webkit-user-select: none; user-select: none;\n}\ninput, textarea { -webkit-user-select: text; user-select: text; }\n.obal { padding: 22px 26px 90px; max-width: 760px; margin: 0 auto; }\nheader { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }\n.oci { display: grid; grid-template-columns: 9px 9px; gap: 3px; }\n.oci i { width: 9px; height: 9px; border-radius: 50%; display: block; }\nh1 { font-size: 20px; margin: 0; font-weight: 650; letter-spacing: -.01em; }\n.verze { color: var(--sede); font-size: 12px; margin-left: auto; }\n.cislo { font: 600 13px/1 ui-monospace, \"SF Mono\", Menlo, monospace; background: var(--text); color: #fff; padding: 7px 10px; border-radius: 8px; }\n.karta { background: var(--karta); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; margin-bottom: 14px; }\nlabel.popis { display: block; font-weight: 600; margin: 0 0 6px; }\n.napoveda { color: var(--sede); font-size: 12px; margin-top: 5px; }\n.pole { width: 100%; font: inherit; padding: 10px 12px; border: 1px solid var(--linka); border-radius: 10px; background: #fff; color: var(--text); outline: none; transition: border-color .12s, box-shadow .12s; }\n.pole:focus { border-color: var(--fokus); box-shadow: 0 0 0 3px rgba(26,163,232,.18); }\n.radek { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n.radek3 { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 12px; }\n.mezera { height: 14px; }\n.hledani { position: relative; }\n.hledani .pole { padding-left: 34px; }\n.lupa { position: absolute; left: 12px; top: 11px; width: 14px; height: 14px; border: 2px solid var(--sede); border-radius: 50%; }\n.lupa:after { content: \"\"; position: absolute; width: 2px; height: 6px; background: var(--sede); right: -4px; bottom: -6px; transform: rotate(-45deg); }\n.naseptavac { position: absolute; left: 0; right: 0; top: calc(100% + 6px); background: #fff; border: 1px solid var(--linka); border-radius: 12px; box-shadow: 0 12px 32px rgba(0,0,0,.12); overflow: hidden; z-index: 10; max-height: 420px; overflow-y: auto; display: none; }\n.naseptavac.otevreny { display: block; }\n.polozka { display: flex; align-items: baseline; gap: 10px; padding: 9px 14px; cursor: pointer; }\n.polozka .jm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.polozka .ico { color: var(--sede); font: 12px ui-monospace, Menlo, monospace; }\n.polozka.aktivni { background: #eef7fd; }\n.polozka mark { background: #fff1c2; color: inherit; border-radius: 3px; padding: 0 1px; }\n.polozka.nova { border-top: 1px solid var(--linka); color: var(--modra); font-weight: 600; }\n.prazdne { padding: 12px 14px; color: var(--sede); }\n.vybrany { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--linka); border-radius: 10px; background: #fafaf7; }\n.vybrany .jm { font-weight: 600; }\n.vybrany .detail { color: var(--sede); font-size: 12px; }\n.odkaz { color: var(--modra); cursor: pointer; font-weight: 500; margin-left: auto; white-space: nowrap; }\n.tlacitko { font: 600 14px/1 inherit; font-family: inherit; padding: 11px 18px; border-radius: 10px; border: 1px solid var(--linka); background: #fff; color: var(--text); cursor: pointer; }\n.tlacitko:hover { background: #f7f7f4; }\n.tlacitko.hlavni { background: var(--text); color: #fff; border-color: var(--text); }\n.tlacitko.hlavni:hover { background: #000; }\n.tlacitko:disabled { opacity: .35; cursor: default; }\n.tlacitka { display: flex; gap: 10px; justify-content: flex-end; margin-top: 14px; }\n.nahled { font-size: 13px; }\n.nahled dt { color: var(--sede); font-size: 12px; margin-top: 10px; }\n.nahled dt:first-child { margin-top: 0; }\n.nahled dd { margin: 2px 0 0; font-family: ui-monospace, \"SF Mono\", Menlo, monospace; font-size: 12.5px; word-break: break-all; }\n.nahled dd .cesta { color: var(--sede); }\n.lista { position: fixed; left: 0; right: 0; bottom: 0; background: rgba(244,243,239,.92); backdrop-filter: blur(10px); border-top: 1px solid var(--linka); padding: 14px 26px; display: flex; align-items: center; gap: 12px; }\n.lista .info { color: var(--sede); font-size: 12px; flex: 1; }\n.chyba { background: #fdecea; color: #a5251c; border: 1px solid #f6c9c4; padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; display: none; white-space: pre-wrap; -webkit-user-select: text; user-select: text; }\n.chyba.vid { display: block; }\n.nacitani { position: fixed; inset: 0; background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; color: var(--sede); z-index: 50; }\n.oci-anim { display: flex; gap: 8px; }\n.oci-anim i { width: 14px; height: 14px; border-radius: 50%; animation: skok 1s infinite ease-in-out; }\n.oci-anim i:nth-child(2) { animation-delay: .12s; } .oci-anim i:nth-child(3) { animation-delay: .24s; } .oci-anim i:nth-child(4) { animation-delay: .36s; }\n@keyframes skok { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }\n.skryte { display: none !important; }\n.kroky { list-style: none; padding: 0; margin: 0; }\n.kroky li { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--linka); }\n.kroky li:last-child { border-bottom: 0; }\n.znak { width: 22px; height: 22px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #fff; background: #d8d6cf; }\n.znak.bezi { background: transparent; border: 2px solid var(--modra); border-right-color: transparent; animation: toc .8s linear infinite; }\n.znak.ok { background: var(--zelena); } .znak.ne { background: var(--cervena); } .znak.preskoceno { background: #bbb; }\n@keyframes toc { to { transform: rotate(360deg); } }\n.kroky .pozn { color: var(--sede); font-size: 12px; -webkit-user-select: text; user-select: text; }\n.seznam-slozek { max-height: 220px; overflow-y: auto; border: 1px solid var(--linka); border-radius: 10px; margin-top: 10px; }\n.seznam-slozek .polozka { padding: 7px 12px; }\n.stitek { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 20px; background: #eef7fd; color: #0b6fa3; margin-left: 6px; }\n</style>\n</head>\n<body>\n<div class=\"nacitani\" id=\"nacitani\">\n\t<div class=\"oci-anim\"><i style=\"background:var(--zluta)\"></i><i style=\"background:var(--modra)\"></i><i style=\"background:var(--cervena)\"></i><i style=\"background:var(--zelena)\"></i></div>\n\t<div id=\"nacitaniText\">Načítám číslo projektu a klienty…</div>\n</div>\n\n<div class=\"obal\">\n\t<header>\n\t\t<div class=\"oci\"><i style=\"background:var(--zluta)\"></i><i style=\"background:var(--modra)\"></i><i style=\"background:var(--cervena)\"></i><i style=\"background:var(--zelena)\"></i></div>\n\t\t<h1 id=\"nadpis\">Nový projekt</h1>\n\t\t<span class=\"cislo\" id=\"cislo\">—</span>\n\t\t<span class=\"verze\" id=\"verze\"></span>\n\t</header>\n\n\t<div class=\"chyba\" id=\"chyba\"></div>\n\n\t<!-- FORMULÁŘ -->\n\t<section id=\"formular\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"nazev\">Název zakázky</label>\n\t\t\t<input class=\"pole\" id=\"nazev\" placeholder=\"např. Stánek PIXLIP Thermia\" autocomplete=\"off\">\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"hledat\">Klient</label>\n\t\t\t<div id=\"hledaniObal\" class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"hledat\" placeholder=\"Hledej podle názvu nebo IČO…\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t\t<div class=\"naseptavac\" id=\"naseptavac\"></div>\n\t\t\t</div>\n\t\t\t<div id=\"vybranyObal\" class=\"skryte\">\n\t\t\t\t<div class=\"vybrany\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<div class=\"jm\" id=\"vybranyJmeno\"></div>\n\t\t\t\t\t\t<div class=\"detail\" id=\"vybranyDetail\"></div>\n\t\t\t\t\t</div>\n\t\t\t\t\t<span class=\"odkaz\" id=\"zmenitKlienta\">Změnit</span>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"kratky\">Krátký název klienta</label>\n\t\t\t\t<input class=\"pole\" id=\"kratky\" autocomplete=\"off\">\n\t\t\t\t<div class=\"napoveda\">Použije se v tabulce, v názvu projektu ve Freelu a na SharePointu. Ve Freelu zůstane klient s oficiálním názvem a IČO.</div>\n\t\t\t</div>\n\n\t\t\t<!-- nový klient -->\n\t\t\t<div id=\"novyKlient\" class=\"skryte\">\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div>\n\t\t\t\t\t\t<label class=\"popis\" for=\"nkIco\">IČO</label>\n\t\t\t\t\t\t<input class=\"pole\" id=\"nkIco\" placeholder=\"8 číslic\" autocomplete=\"off\" inputmode=\"numeric\">\n\t\t\t\t\t</div>\n\t\t\t\t\t<div style=\"display:flex;align-items:flex-end\">\n\t\t\t\t\t\t<button class=\"tlacitko\" id=\"nkAres\">Načíst z ARES</button>\n\t\t\t\t\t</div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<label class=\"popis\" for=\"nkNazev\">Oficiální název</label>\n\t\t\t\t<input class=\"pole\" id=\"nkNazev\" autocomplete=\"off\">\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek3\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkUlice\">Ulice</label><input class=\"pole\" id=\"nkUlice\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkMesto\">Město</label><input class=\"pole\" id=\"nkMesto\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkPsc\">PSČ</label><input class=\"pole\" id=\"nkPsc\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"mezera\"></div>\n\t\t\t\t<div class=\"radek\">\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkDic\">DIČ</label><input class=\"pole\" id=\"nkDic\" autocomplete=\"off\"></div>\n\t\t\t\t\t<div><label class=\"popis\" for=\"nkEmail\">E-mail pro faktury</label><input class=\"pole\" id=\"nkEmail\" autocomplete=\"off\"></div>\n\t\t\t\t</div>\n\t\t\t\t<div class=\"tlacitka\">\n\t\t\t\t\t<button class=\"tlacitko\" id=\"nkZrusit\">Zpět</button>\n\t\t\t\t\t<button class=\"tlacitko hlavni\" id=\"nkUlozit\">Uložit do Fakturoidu</button>\n\t\t\t\t</div>\n\t\t\t</div>\n\t\t</div>\n\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" for=\"budget\">Budget <span style=\"font-weight:400;color:var(--sede)\">(nepovinné)</span></label>\n\t\t\t<div style=\"position:relative\">\n\t\t\t\t<input class=\"pole\" id=\"budget\" placeholder=\"0\" autocomplete=\"off\" inputmode=\"numeric\" style=\"padding-right:44px\">\n\t\t\t\t<span style=\"position:absolute;right:14px;top:10px;color:var(--sede)\">Kč</span>\n\t\t\t</div>\n\t\t\t<div class=\"napoveda\">Bez DPH. Čerpá se podle natrackovaných hodin a sazby v projektu.</div>\n\t\t</div>\n\n\t\t<div class=\"karta nahled\">\n\t\t\t<label class=\"popis\">Co se založí</label>\n\t\t\t<dl id=\"nahled\"></dl>\n\t\t</div>\n\t</section>\n\n\t<!-- SLOŽKA KLIENTA NENALEZENA -->\n\t<section id=\"slozkaKlienta\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<label class=\"popis\" id=\"skTitulek\"></label>\n\t\t\t<div class=\"napoveda\" id=\"skText\" style=\"margin:0 0 12px\"></div>\n\t\t\t<button class=\"tlacitko hlavni\" id=\"skNova\"></button>\n\t\t\t<div class=\"mezera\"></div>\n\t\t\t<div class=\"hledani\">\n\t\t\t\t<span class=\"lupa\"></span>\n\t\t\t\t<input class=\"pole\" id=\"skHledat\" placeholder=\"…nebo vyber existující složku\" autocomplete=\"off\" spellcheck=\"false\">\n\t\t\t</div>\n\t\t\t<div class=\"seznam-slozek\" id=\"skSeznam\"></div>\n\t\t\t<div class=\"tlacitka\"><button class=\"tlacitko\" id=\"skZpet\">Zpět k formuláři</button></div>\n\t\t</div>\n\t</section>\n\n\t<!-- PRŮBĚH -->\n\t<section id=\"prubeh\" class=\"skryte\">\n\t\t<div class=\"karta\">\n\t\t\t<ul class=\"kroky\" id=\"kroky\"></ul>\n\t\t</div>\n\t\t<div class=\"tlacitka\" id=\"vysledekTlacitka\"></div>\n\t</section>\n</div>\n\n<div class=\"lista\" id=\"lista\">\n\t<div class=\"info\" id=\"listaInfo\">Vyplň název zakázky a vyber klienta.</div>\n\t<button class=\"tlacitko\" id=\"zavrit\">Zavřít</button>\n\t<button class=\"tlacitko hlavni\" id=\"zalozit\" disabled>Založit projekt</button>\n</div>\n\n<script>\n(function () {\n\t'use strict';\n\n\t/* ── most do aplikace: požadavky na vlastní schéma eyeshub:// ── */\n\tfunction hub(akce, data) {\n\t\treturn new Promise(function (ok, chyba) {\n\t\t\t// nech okno nejdřív překreslit (aplikace během práce stojí)\n\t\t\trequestAnimationFrame(function () { setTimeout(function () {\n\t\t\t\tfetch('eyeshub://app/api/' + akce + '?d=' + encodeURIComponent(JSON.stringify(data || {})), { cache: 'no-store' })\n\t\t\t\t\t.then(function (r) { return r.json(); })\n\t\t\t\t\t.then(function (o) { if (o.ok) ok(o.data); else chyba(o); },\n\t\t\t\t\t\tfunction (e) { chyba({ chyba: 'Spojení s aplikací selhalo: ' + e }); });\n\t\t\t}, 30); });\n\t\t});\n\t}\n\n\tfunction $(id) { return document.getElementById(id); }\n\tfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n\tfunction norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }\n\tfunction slug(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }\n\tvar PRAVNI_FORMA = /[,\\s]+(spol\\.?\\s*s\\s*r\\.?\\s*o\\.?|s\\.?\\s*r\\.?\\s*o\\.?|a\\.\\s*s\\.?|as|k\\.\\s*s\\.?|v\\.\\s*o\\.\\s*s\\.?|z\\.\\s*s\\.?|z\\.\\s*ú\\.?|o\\.\\s*p\\.\\s*s\\.?|s\\.\\s*p\\.?|se|gmbh|ltd\\.?|inc\\.?|llc)\\s*$/i;\n\tfunction bezPravniFormy(n) {\n\t\tvar t = String(n).trim();\n\t\tfor (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();\n\t\treturn t.replace(/[,\\s]+$/, '') || String(n).trim();\n\t}\n\tvar SKUPINY = [['A-F', 'ABCDEF'], ['G-L', 'GHIJKL'], ['M-R', 'MNOPQR'], ['S-Z', 'STUVWXYZ']];\n\tfunction skupina(k) {\n\t\tvar p = norm(k).trim().charAt(0).toUpperCase();\n\t\tfor (var i = 0; i < SKUPINY.length; i++) if (SKUPINY[i][1].indexOf(p) >= 0) return SKUPINY[i][0];\n\t\treturn 'A-F';\n\t}\n\tfunction chyba(text) { var e = $('chyba'); e.textContent = text || ''; e.classList.toggle('vid', !!text); if (text) window.scrollTo(0, 0); }\n\n\tvar S = { klienti: [], kratke: {}, excelKlienti: [], cislo: '', rok: '', podslozky: [], klient: null, volbaSlozky: null };\n\n\t/* ── načtení ── */\n\thub('init').then(function (d) {\n\t\tS.klienti = d.klienti; S.kratke = d.kratke || {}; S.excelKlienti = d.excelKlienti || [];\n\t\tS.cislo = d.cislo; S.rok = d.rok; S.podslozky = d.podslozky || [];\n\t\t$('cislo').textContent = d.cislo;\n\t\t$('verze').textContent = 'Eyes Hub ' + d.verze + ' · ' + d.klienti.length + ' klientů';\n\t\t$('nacitani').classList.add('skryte');\n\t\t$('nazev').focus();\n\t\tprekresli();\n\t}, function (e) {\n\t\t$('nacitani').classList.add('skryte');\n\t\tchyba('Nepodařilo se načíst data: ' + e.chyba);\n\t});\n\n\t/* ── našeptávač klientů ── */\n\tvar nalezeno = [], aktivni = 0;\n\tfunction hledej(q) {\n\t\tvar n = norm(q).trim();\n\t\tif (!n) return [];\n\t\tvar cisla = n.replace(/\\s/g, '');\n\t\tvar slova = n.split(/\\s+/);\n\t\tvar out = [];\n\t\tS.klienti.forEach(function (k) {\n\t\t\tvar jm = norm(k.name), skore = -1;\n\t\t\tif (/^\\d+$/.test(cisla) && k.ico && k.ico.indexOf(cisla) >= 0) skore = k.ico.indexOf(cisla) === 0 ? 0 : 2;\n\t\t\telse if (slova.every(function (s) { return jm.indexOf(s) >= 0; })) skore = jm.indexOf(n) === 0 ? 0 : (jm.indexOf(' ' + slova[0]) >= 0 ? 1 : 2);\n\t\t\tif (skore >= 0) out.push({ k: k, s: skore });\n\t\t});\n\t\tout.sort(function (a, b) { return a.s - b.s || a.k.name.localeCompare(b.k.name, 'cs'); });\n\t\treturn out.slice(0, 20).map(function (x) { return x.k; });\n\t}\n\tfunction zvyrazni(text, q) {\n\t\tvar n = norm(q).trim(); if (!n) return esc(text);\n\t\tvar t = norm(text), i = t.indexOf(n);\n\t\tif (i < 0) return esc(text);\n\t\treturn esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + n.length)) + '</mark>' + esc(text.slice(i + n.length));\n\t}\n\tfunction vykresliNaseptavac() {\n\t\tvar q = $('hledat').value, box = $('naseptavac');\n\t\tif (!q.trim()) { box.classList.remove('otevreny'); return; }\n\t\tnalezeno = hledej(q);\n\t\tif (aktivni > nalezeno.length) aktivni = 0;\n\t\tvar h = '';\n\t\tif (!nalezeno.length) h += '<div class=\"prazdne\">Klient „' + esc(q) + '“ ve Fakturoidu není.</div>';\n\t\tnalezeno.forEach(function (k, i) {\n\t\t\th += '<div class=\"polozka' + (i === aktivni ? ' aktivni' : '') + '\" data-i=\"' + i + '\"><span class=\"jm\">' + zvyrazni(k.name, q) + '</span>' +\n\t\t\t\t(k.ico ? '<span class=\"ico\">' + zvyrazni(k.ico, q.replace(/\\s/g, '')) + '</span>' : '') + '</div>';\n\t\t});\n\t\th += '<div class=\"polozka nova' + (aktivni === nalezeno.length ? ' aktivni' : '') + '\" data-i=\"' + nalezeno.length + '\">＋ Založit nového klienta' + (q.trim() ? ' „' + esc(q.trim()) + '“' : '') + '</div>';\n\t\tbox.innerHTML = h;\n\t\tbox.classList.add('otevreny');\n\t\tvar a = box.querySelector('.aktivni'); if (a) a.scrollIntoView({ block: 'nearest' });\n\t}\n\t$('hledat').addEventListener('input', function () { aktivni = 0; vykresliNaseptavac(); });\n\t$('hledat').addEventListener('focus', vykresliNaseptavac);\n\t$('hledat').addEventListener('keydown', function (e) {\n\t\tvar max = nalezeno.length;\n\t\tif (e.key === 'ArrowDown') { aktivni = Math.min(max, aktivni + 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'ArrowUp') { aktivni = Math.max(0, aktivni - 1); vykresliNaseptavac(); e.preventDefault(); }\n\t\telse if (e.key === 'Enter') { e.preventDefault(); zvol(aktivni); }\n\t\telse if (e.key === 'Escape') { $('naseptavac').classList.remove('otevreny'); }\n\t});\n\t$('naseptavac').addEventListener('mousedown', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\te.preventDefault(); zvol(parseInt(p.getAttribute('data-i'), 10));\n\t});\n\tdocument.addEventListener('mousedown', function (e) { if (!e.target.closest('#hledaniObal')) $('naseptavac').classList.remove('otevreny'); });\n\n\tfunction zvol(i) {\n\t\t$('naseptavac').classList.remove('otevreny');\n\t\tif (i >= nalezeno.length) { otevriNovehoKlienta($('hledat').value.trim()); return; }\n\t\tvyberKlienta(nalezeno[i]);\n\t}\n\n\tfunction navrhKratkeho(k) {\n\t\tvar klic = k.ico || k.name;\n\t\tif (S.kratke[klic]) return S.kratke[klic];\n\t\tvar navrh = bezPravniFormy(k.name);\n\t\tS.excelKlienti.forEach(function (x) { if (slug(x).toLowerCase() === slug(navrh).toLowerCase()) navrh = x; });\n\t\treturn navrh;\n\t}\n\tfunction vyberKlienta(k) {\n\t\tS.klient = k; S.volbaSlozky = null;\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('vybranyObal').classList.remove('skryte');\n\t\t$('vybranyJmeno').textContent = k.name;\n\t\t$('vybranyDetail').textContent = [k.ico ? 'IČO ' + k.ico : 'bez IČO', [k.street, [k.zip, k.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ');\n\t\t$('kratky').value = navrhKratkeho(k);\n\t\tprekresli();\n\t\t$('budget').focus();\n\t}\n\t$('zmenitKlienta').addEventListener('click', function () {\n\t\tS.klient = null;\n\t\t$('vybranyObal').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus(); $('hledat').select();\n\t\tprekresli();\n\t});\n\n\t/* ── nový klient ── */\n\tfunction otevriNovehoKlienta(dotaz) {\n\t\tchyba('');\n\t\t$('hledaniObal').classList.add('skryte');\n\t\t$('novyKlient').classList.remove('skryte');\n\t\t['nkIco', 'nkNazev', 'nkUlice', 'nkMesto', 'nkPsc', 'nkDic', 'nkEmail'].forEach(function (i) { $(i).value = ''; });\n\t\tvar cisla = (dotaz || '').replace(/\\s/g, '');\n\t\tif (/^\\d{6,8}$/.test(cisla)) { $('nkIco').value = cisla; nactiAres(); }\n\t\telse { $('nkNazev').value = dotaz || ''; $('nkIco').focus(); }\n\t}\n\tfunction nactiAres() {\n\t\tvar ico = $('nkIco').value.replace(/\\s/g, '');\n\t\tif (!/^\\d{1,8}$/.test(ico)) { chyba('IČO musí mít až 8 číslic.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkAres'); b.disabled = true; b.textContent = 'Načítám…';\n\t\thub('ares', { ico: ico }).then(function (k) {\n\t\t\tb.disabled = false; b.textContent = 'Načíst z ARES';\n\t\t\tif (k.existujici) { vyberKlienta(k.existujici); return; }\n\t\t\t$('nkIco').value = k.ico || ico; $('nkNazev').value = k.name || ''; $('nkUlice').value = k.street || '';\n\t\t\t$('nkMesto').value = k.city || ''; $('nkPsc').value = k.zip || ''; $('nkDic').value = k.dic || '';\n\t\t\t$('nkEmail').focus();\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Načíst z ARES'; chyba(e.chyba); $('nkNazev').focus(); });\n\t}\n\t$('nkAres').addEventListener('click', nactiAres);\n\t$('nkIco').addEventListener('keydown', function (e) { if (e.key === 'Enter') nactiAres(); });\n\t$('nkZrusit').addEventListener('click', function () {\n\t\tchyba('');\n\t\t$('novyKlient').classList.add('skryte');\n\t\t$('hledaniObal').classList.remove('skryte');\n\t\t$('hledat').focus();\n\t});\n\t$('nkUlozit').addEventListener('click', function () {\n\t\tvar k = { ico: $('nkIco').value.replace(/\\s/g, ''), name: $('nkNazev').value.trim(), street: $('nkUlice').value.trim(), city: $('nkMesto').value.trim(), zip: $('nkPsc').value.trim(), dic: $('nkDic').value.trim(), email: $('nkEmail').value.trim() };\n\t\tif (!k.name) { chyba('Vyplň oficiální název klienta.'); return; }\n\t\tchyba('');\n\t\tvar b = $('nkUlozit'); b.disabled = true; b.textContent = 'Ukládám…';\n\t\thub('novyKlient', k).then(function (novy) {\n\t\t\tb.disabled = false; b.textContent = 'Uložit do Fakturoidu';\n\t\t\tif (!S.klienti.some(function (x) { return x.id === novy.id; })) S.klienti.push(novy);\n\t\t\tvyberKlienta(novy);\n\t\t}, function (e) { b.disabled = false; b.textContent = 'Uložit do Fakturoidu'; chyba(e.chyba); });\n\t});\n\n\t/* ── budget ── */\n\t$('budget').addEventListener('input', function () {\n\t\tvar c = this.value.replace(/\\D/g, '');\n\t\tthis.value = c ? Number(c).toLocaleString('cs-CZ') : '';\n\t\tprekresli();\n\t});\n\tfunction budget() { return parseInt($('budget').value.replace(/\\D/g, ''), 10) || 0; }\n\n\t/* ── náhled ── */\n\tfunction hodnoty() {\n\t\tvar kr = $('kratky').value.trim();\n\t\treturn {\n\t\t\tnazev: $('nazev').value.trim(), kratky: kr,\n\t\t\tfreelo: kr + ' / ' + $('nazev').value.trim() + ' / ' + S.cislo,\n\t\t\tslozka: S.cislo + '-' + slug(kr).toUpperCase() + '-' + slug($('nazev').value.trim()).toLowerCase(),\n\t\t\tcesta: skupina(kr) + ' / ' + (S.volbaSlozky ? S.volbaSlozky.nazev : slug(kr).toLowerCase()) + ' / podklady-maveb / ' + S.rok + ' /'\n\t\t};\n\t}\n\tfunction prekresli() {\n\t\tvar h = hodnoty(), pripraveno = h.nazev && S.klient && h.kratky;\n\t\t$('zalozit').disabled = !pripraveno;\n\t\t$('listaInfo').textContent = pripraveno ? 'Zkontroluj náhled a založ projekt.' : (!h.nazev ? 'Vyplň název zakázky.' : 'Vyber klienta.');\n\t\tvar x = function (v, z) { return v ? esc(v) : '<span style=\"color:#aaa\">' + z + '</span>'; };\n\t\t$('nahled').innerHTML =\n\t\t\t'<dt>Tabulka · ' + esc(S.rok) + '</dt><dd>' + esc(S.cislo) + ' · ' + x(h.nazev, 'název zakázky') + ' · ' + x(h.kratky, 'klient') + '</dd>' +\n\t\t\t'<dt>Projekt ve Freelu</dt><dd>' + (h.nazev && h.kratky ? esc(h.freelo) : '<span style=\"color:#aaa\">…</span>') +\n\t\t\t(budget() ? '<span class=\"stitek\">budget ' + budget().toLocaleString('cs-CZ') + ' Kč</span>' : '') + '</dd>' +\n\t\t\t'<dt>Složka na SharePointu</dt><dd><span class=\"cesta\">' + (h.kratky ? esc(h.cesta) : '…') + '</span><br>' +\n\t\t\t(h.nazev && h.kratky ? esc(h.slozka) : '<span style=\"color:#aaa\">…</span>') +\n\t\t\t(S.podslozky.length ? '<br><span class=\"cesta\">└ ' + esc(S.podslozky.join(', ')) + '</span>' : '') + '</dd>';\n\t}\n\t['nazev', 'kratky'].forEach(function (i) { $(i).addEventListener('input', function () { if (i === 'kratky') S.volbaSlozky = null; prekresli(); }); });\n\t$('nazev').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); (S.klient ? $('budget') : $('hledat')).focus(); } });\n\t$('budget').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('zalozit').disabled) $('zalozit').click(); });\n\n\t/* ── složka klienta ── */\n\tvar slozky = [];\n\tfunction ukazVyberSlozky(info) {\n\t\tslozky = info.slozky || [];\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('slozkaKlienta').classList.remove('skryte');\n\t\t$('skTitulek').textContent = 'Složku klienta „' + info.navrh + '“ jsem v knihovně ' + info.knihovna + ' nenašel';\n\t\t$('skText').textContent = 'Pokud je klient nový, založ mu složku. Pokud má složku pod jiným názvem, vyber ji ze seznamu.';\n\t\t$('skNova').textContent = '＋ Založit novou složku „' + info.navrh + '“';\n\t\t$('skNova').onclick = function () { S.volbaSlozky = { nazev: info.navrh, nova: true }; zpetKFormulari(); spust(); };\n\t\t$('skHledat').value = ''; vykresliSlozky();\n\t\t$('skHledat').focus();\n\t}\n\tfunction vykresliSlozky() {\n\t\tvar q = norm($('skHledat').value);\n\t\tvar h = '';\n\t\tslozky.filter(function (s) { return !q || norm(s).indexOf(q) >= 0; }).slice(0, 200).forEach(function (s) {\n\t\t\th += '<div class=\"polozka\" data-s=\"' + esc(s) + '\"><span class=\"jm\">' + esc(s) + '</span></div>';\n\t\t});\n\t\t$('skSeznam').innerHTML = h || '<div class=\"prazdne\">Nic nenalezeno.</div>';\n\t}\n\t$('skHledat').addEventListener('input', vykresliSlozky);\n\t$('skSeznam').addEventListener('click', function (e) {\n\t\tvar p = e.target.closest('.polozka'); if (!p) return;\n\t\tS.volbaSlozky = { nazev: p.getAttribute('data-s'), nova: false };\n\t\tzpetKFormulari(); spust();\n\t});\n\tfunction zpetKFormulari() {\n\t\t$('slozkaKlienta').classList.add('skryte');\n\t\t$('formular').classList.remove('skryte'); $('lista').classList.remove('skryte');\n\t\tprekresli();\n\t}\n\t$('skZpet').addEventListener('click', zpetKFormulari);\n\n\t/* ── založení ── */\n\t$('zalozit').addEventListener('click', spust);\n\t$('zavrit').addEventListener('click', function () { hub('zavrit'); });\n\n\tfunction spust() {\n\t\tchyba('');\n\t\tvar h = hodnoty();\n\t\tif (!S.volbaSlozky) {\n\t\t\tvar b = $('zalozit'); b.disabled = true; b.textContent = 'Kontroluji SharePoint…';\n\t\t\thub('spKlient', { kratky: h.kratky }).then(function (info) {\n\t\t\t\tb.textContent = 'Založit projekt'; b.disabled = false;\n\t\t\t\tif (info.nalezeno) { S.volbaSlozky = { nazev: info.nazev, nova: false }; prekresli(); zalozit(); }\n\t\t\t\telse ukazVyberSlozky(info);\n\t\t\t}, function (e) { b.textContent = 'Založit projekt'; b.disabled = false; chyba('SharePoint: ' + e.chyba); });\n\t\t\treturn;\n\t\t}\n\t\tzalozit();\n\t}\n\n\tvar KROKY = [\n\t\t['excel', 'Číslo zakázky v tabulce'],\n\t\t['freelo', 'Projekt ve Freelu (klient, budget)'],\n\t\t['sharepoint', 'Složka na SharePointu'],\n\t\t['pin', 'Odkaz na složku připnutý ve Freelu']\n\t];\n\tfunction krok(id, stav, pozn) {\n\t\tvar li = $('k-' + id);\n\t\tli.querySelector('.znak').className = 'znak ' + stav;\n\t\tli.querySelector('.znak').textContent = stav === 'ok' ? '✓' : stav === 'ne' ? '!' : stav === 'preskoceno' ? '–' : '';\n\t\tif (pozn !== undefined) li.querySelector('.pozn').innerHTML = pozn;\n\t}\n\n\tfunction zalozit() {\n\t\tvar h = hodnoty(), k = S.klient;\n\t\t$('formular').classList.add('skryte'); $('lista').classList.add('skryte');\n\t\t$('prubeh').classList.remove('skryte');\n\t\t$('nadpis').textContent = 'Zakládám projekt';\n\t\t$('kroky').innerHTML = KROKY.map(function (x) {\n\t\t\treturn '<li id=\"k-' + x[0] + '\"><span class=\"znak\"></span><div><div>' + esc(x[1]) + '</div><div class=\"pozn\"></div></div></li>';\n\t\t}).join('');\n\t\tvar V = { cislo: S.cislo, projektId: null, url: null, chyby: 0 };\n\n\t\tkrok('excel', 'bezi');\n\t\thub('excel', { nazev: h.nazev, kratky: h.kratky, klicKratky: k.ico || k.name }).then(function (r) {\n\t\t\tV.cislo = r.cislo; S.cislo = r.cislo; $('cislo').textContent = r.cislo;\n\t\t\th = hodnoty();\n\t\t\tkrok('excel', 'ok', esc(r.cislo) + ' · list ' + esc(S.rok));\n\t\t\tkrok('freelo', 'bezi');\n\t\t\treturn hub('freelo', { nazev: h.nazev, kratky: h.kratky, cislo: V.cislo, klient: k, budget: budget() }).then(function (f) {\n\t\t\t\tV.projektId = f.projektId;\n\t\t\t\tV.chyby += f.chyby.length;\n\t\t\t\tkrok('freelo', f.chyby.length ? 'ne' : 'ok', esc(h.freelo) + '<br>' + f.kroky.map(esc).join(' · ') + (f.chyby.length ? '<br><b>' + f.chyby.map(esc).join('<br>') + '</b>' : ''));\n\t\t\t}, function (e) { V.chyby++; krok('freelo', 'ne', esc(e.chyba)); });\n\t\t}, function (e) {\n\t\t\tkrok('excel', 'ne', esc(e.chyba) + '<br>Projekt jsem proto nezakládal.');\n\t\t\t['freelo', 'sharepoint', 'pin'].forEach(function (x) { krok(x, 'preskoceno'); });\n\t\t\tthrow 'stop';\n\t\t}).then(function () {\n\t\t\tkrok('sharepoint', 'bezi');\n\t\t\treturn hub('sharepoint', { slozka: h.slozka, kratky: h.kratky, volba: S.volbaSlozky }).then(function (r) {\n\t\t\t\tV.url = r.url;\n\t\t\t\tkrok('sharepoint', 'ok', esc(h.cesta) + ' ' + esc(h.slozka));\n\t\t\t}, function (e) { V.chyby++; krok('sharepoint', 'ne', esc(e.chyba)); });\n\t\t}).then(function () {\n\t\t\tif (!V.url || !V.projektId) { krok('pin', 'preskoceno'); return; }\n\t\t\tkrok('pin', 'bezi');\n\t\t\treturn hub('pin', { projektId: V.projektId, url: V.url }).then(function () { krok('pin', 'ok'); },\n\t\t\t\tfunction (e) { V.chyby++; krok('pin', 'ne', esc(e.chyba)); });\n\t\t}).then(function () { hotovo(V); }, function (e) { if (e !== 'stop') chyba(String(e && e.chyba || e)); hotovo(V); });\n\t}\n\n\tfunction hotovo(V) {\n\t\t$('nadpis').textContent = V.chyby ? 'Hotovo, ale něco se nepovedlo' : 'Projekt ' + V.cislo + ' je založený';\n\t\tvar t = $('vysledekTlacitka'), h = '';\n\t\tif (V.projektId) h += '<button class=\"tlacitko\" id=\"otFreelo\">Otevřít ve Freelu</button>';\n\t\tif (V.url) h += '<button class=\"tlacitko\" id=\"otSlozka\">Otevřít složku</button>';\n\t\th += '<button class=\"tlacitko\" id=\"dalsi\">Založit další</button><button class=\"tlacitko hlavni\" id=\"konec\">Hotovo</button>';\n\t\tt.innerHTML = h;\n\t\tif (V.projektId) $('otFreelo').onclick = function () { hub('otevri', { url: 'https://app.freelo.io/project/' + V.projektId }); };\n\t\tif (V.url) $('otSlozka').onclick = function () { hub('otevri', { url: V.url }); };\n\t\t$('dalsi').onclick = function () { hub('znovu'); };\n\t\t$('konec').onclick = function () { hub('zavrit'); };\n\t}\n})();\n</script>\n</body>\n</html>\n";

	function obsluhaNovehoProjektu(akce, d, stav) {
		var rok4 = String(new Date().getFullYear()), rok2 = rok4.slice(2), predchozi = String(parseInt(rok4, 10) - 1);

		if (akce === 'init') {
			var data = excelCti([rok4, predchozi]);
			var dalsi = dalsiCislo(data[rok4], rok2);
			var vExcelu = {};
			Object.keys(data).forEach(function (r) {
				var sl = sloupce(data[r]);
				data[r].radky.slice(1).forEach(function (x) { var k = String(x[sl.klient] || '').trim(); if (k) vExcelu[k] = 1; });
			});
			return {
				verze: ctx.verze, rok: rok4, cislo: dalsi.cislo, klienti: klientiZFakturoidu(),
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
			var lide = (sablona.workers || []).map(function (w) { return w.id; });
			var tp = { name: d.kratky + ' / ' + d.nazev + ' / ' + d.cislo, currency_iso: 'CZK' };
			if (lide.length) tp.users_ids = lide;
			var p = freelo('POST', '/project/create-from-template/' + N.freeloSablona, tp);
			v.projektId = p.id;
			v.kroky.push('projekt ze šablony');
			try {
				var k = d.klient;
				var kid = freeloKlient({ name: k.name, registration_no: k.ico, vat_no: k.dic, street: k.street, city: k.city, zip: k.zip, email: k.email });
				if (kid) { freelo('PUT', '/project/' + p.id + '/client', { client_id: kid }); v.kroky.push('klient ' + k.name); }
			} catch (e) { v.chyby.push('Klient: ' + e.message); }
			if (d.budget) {
				try {
					freelo('POST', '/project/' + p.id + '/budget', { is_recurrent: false, budget: String(d.budget * 100) });
					v.kroky.push('budget ' + kc(d.budget));
				} catch (e) { v.chyby.push('Budget: ' + e.message); }
			}
			return v;
		}
		if (akce === 'sharepoint') return { url: zalozSlozkuProjektu(d.slozka, d.kratky, rok4, d.volba) };
		if (akce === 'pin') {
			freelo('POST', '/project/' + d.projektId + '/pinned-items', { link: d.url, title: 'Složka projektu na SharePointu' });
			return true;
		}
		if (akce === 'otevri') { app.openLocation(d.url); return true; }
		if (akce === 'znovu') { stav.web.loadHTMLStringBaseURL(stav.html, $.NSURL.URLWithString('eyeshub://app/')); return true; }
		if (akce === 'zavrit') { stav.zavreno = true; stav.win.close; return true; }
		throw new Error('Neznámá akce: ' + akce);
	}

	function novyProjekt() {
		if (!UI_NOVY_PROJEKT) throw new Error('Chybí rozhraní aplikace. Spusť Centrum aktualizací.');
		// přihlášení k Microsoftu ještě před otevřením okna (může potřebovat prohlížeč)
		microsoft();
		okno(UI_NOVY_PROJEKT, NAZEV + ' – Nový projekt', 760, 820, obsluhaNovehoProjektu);
	}

	/* ── Hlavní nabídka ── */

	if (!N.excel) N.excel = VYCHOZI_EXCEL;
	if (chybi().length) pruvodce();

	while (true) {
		var POLOZKY = ['Nový projekt', 'Nastavení', 'Centrum aktualizací  ·  verze ' + ctx.verze];
		var volba;
		try { volba = vyber(POLOZKY, 'Co chceš udělat?', POLOZKY[0]); } catch (e) { return; }
		try {
			if (volba === POLOZKY[0]) { novyProjekt(); return; }
			if (volba === POLOZKY[1]) nastaveni();
			if (volba === POLOZKY[2]) { if (ctx.centrum()) return 'restart'; }
		} catch (e) {
			if (e.errorNumber === -128) continue;
			oznam(String(e.message || e));
		}
	}
}
