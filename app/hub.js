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

	function zeptej(text, vychozi, skryte, tlacitka) {
		var b = tlacitka || ['Zrušit', 'Pokračovat'];
		var r = app.displayDialog(text, {
			defaultAnswer: vychozi || '', hiddenAnswer: !!skryte, withTitle: NAZEV,
			buttons: b, defaultButton: b[b.length - 1], cancelButton: 'Zrušit'
		});
		return { text: String(r.textReturned).trim(), tlacitko: r.buttonReturned };
	}
	function oznam(text, tlacitka, vychozi) {
		var b = tlacitka || ['OK'];
		var o = { withTitle: NAZEV, buttons: b, defaultButton: vychozi || b[b.length - 1] };
		if (b.indexOf('Zrušit') >= 0) o.cancelButton = 'Zrušit';
		return app.displayDialog(text, o).buttonReturned;
	}
	function vyber(polozky, vyzva, vychozi) {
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

	function slozkaKlienta(driveId, klient) {
		var nazev = slug(klient).toLowerCase();
		var it = polozka(driveId, null, nazev);
		if (it) return it;
		var vse = [];
		var url = '/drives/' + driveId + '/root/children?$select=id,name,folder&$top=999';
		while (url) {
			var r = graph('GET', url);
			if (r.kod !== 200) break;
			vse = vse.concat((r.data.value || []).filter(function (x) { return x.folder; }));
			url = r.data['@odata.nextLink'] || null;
		}
		var shoda = vse.filter(function (x) { return slug(x.name).toLowerCase() === nazev; })[0];
		if (shoda) return shoda;
		var nova = '➕ Založit novou složku „' + nazev + '“';
		vse.sort(function (a, b) { return a.name.localeCompare(b.name, 'cs'); });
		var v = vyber([nova].concat(vse.map(function (x) { return x.name; })),
			'Složku klienta „' + klient + '“ jsem v knihovně ' + skupina(klient) + ' nenašel. Vyber ji, nebo založ novou:');
		if (v === nova) {
			if (N.sp.klientVzorUrl) {
				if (!N.sp.klientVzor) { N.sp.klientVzor = najdiSlozku(N.sp.klientVzorUrl); ulozNastaveni(); }
				var root = graph('GET', '/drives/' + driveId + '/root');
				return kopiruj(N.sp.klientVzor, driveId, root.data.id, nazev);
			}
			return zajistiSlozku(driveId, null, nazev);
		}
		return vse.filter(function (x) { return x.name === v; })[0];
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

	function zalozSlozkuProjektu(nazev, klient, rok) {
		if (!N.sp.web) { N.sp.web = najdiWeb(N.sp.webUrl); ulozNastaveni(); }
		var driveId = N.sp.web.knihovny[skupina(klient)];
		var k = slozkaKlienta(driveId, klient);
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

	var HLEDAT_ZNOVU = '🔍 Hledat znovu';
	var NOVY_KLIENT = '➕ Založit nového klienta';

	function vyberKlienta() {
		var dotaz = '';
		while (true) {
			dotaz = zeptej('Pro jakého klienta je projekt?\n\nNapiš část názvu nebo IČO:', dotaz, false, ['Zrušit', 'Nový klient', 'Hledat']);
			if (dotaz.tlacitko === 'Nový klient') return novyKlient('');
			dotaz = dotaz.text;
			if (!dotaz) continue;
			prubeh('Hledám ve Fakturoidu…');
			var nalez = hledejKlienty(dotaz);
			if (nalez.length === 1 && String(nalez[0].registration_no || '') === dotaz.replace(/\s/g, '')) return nalez[0];
			var popisky = nalez.map(function (k) { return k.name + (k.registration_no ? '  ·  IČO ' + k.registration_no : ''); });
			var text = nalez.length ? 'Nalezení klienti pro „' + dotaz + '“:' : 'Pro „' + dotaz + '“ jsem ve Fakturoidu nikoho nenašel.';
			var v = vyber(popisky.concat([HLEDAT_ZNOVU, NOVY_KLIENT]), text, popisky[0] || HLEDAT_ZNOVU);
			if (v === HLEDAT_ZNOVU) continue;
			if (v === NOVY_KLIENT) return novyKlient(dotaz);
			return nalez[popisky.indexOf(v)];
		}
	}

	function hledejKlienty(dotaz) {
		var vysledky = fakturoid('/accounts/' + N.fakturoid.slug + '/subjects/search.json?query=' + encodeURIComponent(dotaz)) || [];
		// doplňkové hledání bez diakritiky (Fakturoid hledá přesně)
		if (!vysledky.length && bezDiakritiky(dotaz) !== dotaz) {
			vysledky = fakturoid('/accounts/' + N.fakturoid.slug + '/subjects/search.json?query=' + encodeURIComponent(bezDiakritiky(dotaz))) || [];
		}
		return vysledky.filter(function (k) { return k.type !== 'supplier'; }).slice(0, 30);
	}

	// Nový klient: podle IČO dotáhne údaje z ARES a založí ho ve Fakturoidu.
	function novyKlient(predvyplneno) {
		var ico = /^\d{6,8}$/.test(String(predvyplneno).replace(/\s/g, '')) ? String(predvyplneno).replace(/\s/g, '') : '';
		ico = zeptej('Nový klient – IČO.\n\nÚdaje o firmě dotáhnu z registru ARES. U soukromé osoby nech prázdné.', ico).text.replace(/\s/g, '');
		var k = { name: ico ? '' : predvyplneno };
		if (ico) {
			if (!/^\d{1,8}$/.test(ico)) throw new Error('IČO musí mít až 8 číslic.');
			ico = ('0000000' + ico).slice(-8);
			var existujici = hledejKlienty(ico).filter(function (x) { return String(x.registration_no || '') === ico; })[0];
			if (existujici) {
				oznam('Klient s IČO ' + ico + ' už ve Fakturoidu je: ' + existujici.name + '. Použiju ho.');
				return existujici;
			}
			prubeh('Načítám údaje z ARES…');
			var a = http('GET', 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/' + ico);
			if (a.kod === 200 && a.data) {
				var s = a.data.sidlo || {};
				var cislo = [s.cisloDomovni, s.cisloOrientacni].filter(Boolean).join('/');
				k = {
					name: a.data.obchodniJmeno || '',
					registration_no: ico,
					vat_no: a.data.dic || '',
					street: ((s.nazevUlice || s.nazevCastiObce || s.nazevObce || '') + ' ' + cislo).trim(),
					city: s.nazevObce || '',
					zip: s.psc ? String(s.psc) : '',
					country: 'CZ'
				};
			} else {
				oznam('V ARES jsem IČO ' + ico + ' nenašel. Doplň název ručně.');
				k = { name: '', registration_no: ico };
			}
		}
		k.name = zeptej('Oficiální název klienta:', k.name || '').text;
		if (!k.name) throw new Error('Název klienta nesmí být prázdný.');
		k.email = zeptej('E-mail pro faktury (nepovinné):', '').text;
		oznam('Založím klienta ve Fakturoidu:\n\n' + k.name +
			(k.registration_no ? '\nIČO ' + k.registration_no : '') + (k.vat_no ? ', DIČ ' + k.vat_no : '') +
			(k.street ? '\n' + k.street + ', ' + k.zip + ' ' + k.city : '') + (k.email ? '\n' + k.email : ''),
			['Zrušit', 'Založit klienta']);
		var telo = { name: k.name, type: 'customer' };
		['registration_no', 'vat_no', 'street', 'city', 'zip', 'country', 'email'].forEach(function (f) { if (k[f]) telo[f] = k[f]; });
		var r = fakturoidPost('/accounts/' + N.fakturoid.slug + '/subjects.json', telo);
		return r;
	}

	// Krátký název klienta pro tabulku, název projektu ve Freelu a SharePoint (IVAR CS spol. s r.o. → IVAR CS).
	var PRAVNI_FORMA = /[,\s]+(spol\.?\s*s\s*r\.?\s*o\.?|s\.?\s*r\.?\s*o\.?|a\.\s*s\.?|as|k\.\s*s\.?|v\.\s*o\.\s*s\.?|z\.\s*s\.?|z\.\s*ú\.?|o\.\s*p\.\s*s\.?|s\.\s*p\.?|se|gmbh|ltd\.?|inc\.?|llc)\s*$/i;
	function bezPravniFormy(n) {
		var t = String(n).trim();
		for (var i = 0; i < 3; i++) t = t.replace(PRAVNI_FORMA, '').trim();
		return t.replace(/[,\s]+$/, '') || String(n).trim();
	}

	function kratkyNazev(klient, data) {
		var ico = String(klient.registration_no || '').replace(/\s/g, '');
		N.kratkeNazvy = N.kratkeNazvy || {};
		var klic = ico || klient.name;
		if (N.kratkeNazvy[klic]) return N.kratkeNazvy[klic];
		var navrh = bezPravniFormy(klient.name);
		// když už klient v tabulce je, použij jeho zápis z tabulky
		Object.keys(data || {}).forEach(function (rok) {
			var list = data[rok], sl = sloupce(list);
			list.radky.slice(1).forEach(function (r) {
				var k = String(r[sl.klient] || '').trim();
				if (k && slug(k).toLowerCase() === slug(navrh).toLowerCase()) navrh = k;
			});
		});
		var t = zeptej('Jak má klient vystupovat v tabulce, v názvu projektu ve Freelu a na SharePointu?\n\n' +
			'Oficiální název: ' + klient.name + '\n\nZapamatuju si to, příště se u tohoto klienta už ptát nebudu.', navrh).text || navrh;
		N.kratkeNazvy[klic] = t;
		ulozNastaveni();
		return t;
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

	function novyProjekt() {
		var rok4 = String(new Date().getFullYear());
		var rok2 = rok4.slice(2);
		var predchozi = String(parseInt(rok4, 10) - 1);

		var nazev = zeptej('Název zakázky:', '').text;
		if (!nazev) throw new Error('Název zakázky nesmí být prázdný.');
		var klient = vyberKlienta();
		var b = zeptej('Budget projektu v Kč (bez DPH).\n\nNech prázdné, pokud budget není.', '').text.replace(/[\s.,]|Kč/gi, '');
		if (b && !/^\d+$/.test(b)) throw new Error('Budget musí být celé číslo v Kč, třeba 25000.');
		var budget = b ? parseInt(b, 10) : 0;

		prubeh('Zjišťuji další číslo projektu…');
		var data = excelCti([rok4, predchozi]);
		var dalsi = dalsiCislo(data[rok4], rok2);
		var kratky = kratkyNazev(klient, data);
		var freeloNazev = kratky + ' / ' + nazev + ' / ' + dalsi.cislo;
		var slozka = dalsi.cislo + '-' + slug(kratky).toUpperCase() + '-' + slug(nazev).toLowerCase();

		oznam('Zkontroluj prosím:\n\n' +
			'Číslo:  ' + dalsi.cislo + '\n' +
			'Klient:  ' + kratky + (kratky !== klient.name ? '  (' + klient.name + ')' : '') + (klient.registration_no ? ', IČO ' + klient.registration_no : '') + '\n' +
			'Budget:  ' + (budget ? kc(budget) : 'bez budgetu') + '\n\n' +
			'Freelo:  ' + freeloNazev + '\n' +
			'SharePoint:  ' + skupina(kratky) + ' / ' + slug(kratky).toLowerCase() + ' / podklady-maveb / ' + rok4 + ' /\n' + slozka + '  (' + podslozky().join(', ') + ')',
			['Zrušit', 'Založit projekt']);

		var hotovo = [], chyby = [];
		var projektId = null, slozkaUrl = null;

		// 1) Excel – rezervace čísla (číslo se těsně před zápisem ověří znovu)
		try {
			var cerstve = dalsiCislo(excelCti([rok4])[rok4], rok2);
			if (cerstve.cislo !== dalsi.cislo) {
				dalsi = cerstve;
				freeloNazev = kratky + ' / ' + nazev + ' / ' + dalsi.cislo;
				slozka = dalsi.cislo + '-' + slug(kratky).toUpperCase() + '-' + slug(nazev).toLowerCase();
			}
			excelZapis(rok4, dalsi.radek, nazev, dalsi.cislo, kratky);
			hotovo.push('Číslo ' + dalsi.cislo + ' zapsané v tabulce');
		} catch (e) {
			oznam('Do tabulky se nepodařilo zapsat, projekt proto nezakládám.\n\n' + e.message);
			return;
		}

		// 2) Freelo – projekt ze šablony, klient, budget
		try {
			prubeh('Zakládám projekt ve Freelu…');
			var sablona = freelo('GET', '/project/' + N.freeloSablona);
			var lide = ((sablona.workers) || []).map(function (w) { return w.id; });
			var telo = { name: freeloNazev, currency_iso: 'CZK' };
			if (lide.length) telo.users_ids = lide;
			var p = freelo('POST', '/project/create-from-template/' + N.freeloSablona, telo);
			projektId = p.id;
			hotovo.push('Projekt ve Freelu');
			try {
				var kid = freeloKlient(klient);
				if (kid) { freelo('PUT', '/project/' + projektId + '/client', { client_id: kid }); hotovo.push('Klient přiřazený k projektu'); }
			} catch (e) { chyby.push('Klient ve Freelu: ' + e.message); }
			if (budget) {
				try {
					freelo('POST', '/project/' + projektId + '/budget', { is_recurrent: false, budget: String(budget * 100) });
					hotovo.push('Budget ' + kc(budget));
				} catch (e) { chyby.push('Budget: ' + e.message); }
			}
		} catch (e) { chyby.push('Freelo: ' + e.message); }

		// 3) SharePoint – kopie vzorové složky
		try {
			prubeh('Vytvářím složku na SharePointu…');
			slozkaUrl = zalozSlozkuProjektu(slozka, kratky, rok4);
			hotovo.push('Složka na SharePointu');
			if (projektId) {
				try {
					freelo('POST', '/project/' + projektId + '/pinned-items', { link: slozkaUrl, title: 'Složka projektu na SharePointu' });
					hotovo.push('Odkaz na složku připnutý ve Freelu');
				} catch (e) { chyby.push('Připnutí odkazu: ' + e.message); }
			}
		} catch (e) { chyby.push('SharePoint: ' + e.message); }

		var text = 'Projekt ' + dalsi.cislo + ' je založený.\n\n✓ ' + hotovo.join('\n✓ ');
		if (chyby.length) text += '\n\nNepovedlo se:\n✗ ' + chyby.join('\n✗ ') + '\n\nTyhle kroky prosím dodělej ručně.';
		var tl = ['Hotovo'];
		if (slozkaUrl) tl.unshift('Otevřít složku');
		if (projektId) tl.unshift('Otevřít ve Freelu');
		var v = oznam(text, tl, projektId ? 'Otevřít ve Freelu' : 'Hotovo');
		if (v === 'Otevřít ve Freelu') app.openLocation('https://app.freelo.io/project/' + projektId);
		if (v === 'Otevřít složku') app.openLocation(slozkaUrl);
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
