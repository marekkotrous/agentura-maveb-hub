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
	var MS_SCOPE_POSTA = 'offline_access Mail.ReadWrite Mail.Send';
	var MS_SCOPE_PRIHLASENI = 'offline_access Files.ReadWrite.All Sites.ReadWrite.All Mail.ReadWrite Mail.Send';
	var VYCHOZI_EXCEL = $.NSHomeDirectory().js + '/Library/CloudStorage/OneDrive-maveb.medias.r.o/Agentura maveb/Čísla projektů.xlsx';
	var VYCHOZI_LOKAL_CIL = $.NSHomeDirectory().js + '/Zakázky';
	var VYCHOZI_LOKAL_VZOR = $.NSHomeDirectory().js + '/Zakázky/0000-26-NAZEV-KLIENTA-nazev-projektu';
	var VYCHOZI_NAS_CIL = '/Volumes/Grafika/Přesun projektů';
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

	// víc GET dotazů najednou jedním spuštěním curl (paralelně, až 8 současně) – výrazně rychlejší než jeden po druhém
	function httpVice(pozadavky) {
		var vysledky = httpViceJednou(pozadavky);
		for (var kolo = 0; kolo < 3; kolo++) {
			var znovu = [];
			vysledky.forEach(function (v, i) { if (v.kod === 429) znovu.push(i); });
			if (!znovu.length) break;
			pockejPo429(vysledky[znovu[0]]);
			var dalsi = httpViceJednou(znovu.map(function (i) { return pozadavky[i]; }));
			znovu.forEach(function (i, j) { vysledky[i] = dalsi[j]; });
		}
		return vysledky;
	}
	function httpViceJednou(pozadavky) {
		if (!pozadavky.length) return [];
		var tmp = $.NSTemporaryDirectory().js + 'mvbhubv-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);
		var esc = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); };
		var r = ['parallel', 'parallel-max = 8'];
		pozadavky.forEach(function (p, i) {
			if (i) r.push('next');
			r.push('url = "' + esc(p.url) + '"', 'silent', 'globoff', 'max-time = 90', 'header = "Accept: application/json"',
				'header = "User-Agent: maveb Eyes Hub/' + ctx.verze + '"');
			(p.headers || []).forEach(function (h) { r.push('header = "' + esc(h) + '"'); });
			if (p.user) r.push('user = "' + esc(p.user) + '"');
			r.push('dump-header = "' + esc(tmp + '.' + i + '.hdr') + '"', 'output = "' + esc(tmp + '.' + i + '.out') + '"');
		});
		zapis(tmp + '.cfg', r.join('\n') + '\n');
		try { sh('/usr/bin/curl -K ' + q(tmp + '.cfg') + ' || true'); } catch (e) { }
		var vysledky = pozadavky.map(function (p, i) {
			var hl = cti(tmp + '.' + i + '.hdr') || '', text = cti(tmp + '.' + i + '.out') || '';
			var kody = hl.match(/^HTTP\/[\d.]+ (\d+)/gm) || [];
			var kod = kody.length ? parseInt(kody[kody.length - 1].split(' ')[1], 10) : 0;
			var data = null;
			try { data = text ? JSON.parse(text) : null; } catch (e) { }
			return { kod: kod, data: data };
		});
		sh('rm -f ' + q(tmp) + '.*');
		return vysledky;
	}

	/* ── Freelo ── */

	// Freelo při přetížení vrací 429 „Retry after N seconds“ – počkáme a zkusíme znovu
	function pockejPo429(r) {
		var m = /Retry after (\d+)/i.exec(JSON.stringify(r.data || '') + ' ' + (r.text || ''));
		var s = Math.min(5, Math.max(1, m ? parseInt(m[1], 10) : 2));
		try { sh('/bin/sleep ' + s); } catch (e) { }
	}
	function freelo(metoda, cesta, telo) {
		var r;
		for (var pokus = 0; pokus < 4; pokus++) {
			r = http(metoda, FREELO + cesta, { user: N.freeloEmail + ':' + klicCti('freelo'), json: telo });
			if (r.kod !== 429) break;
			pockejPo429(r);
		}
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

	// přístupové tokeny Microsoftu platí zhruba hodinu – držíme je i s časem vypršení, zvlášť pro soubory a pro poštu
	var msToken = null, msTokeny = {};
	function microsoft(rozsah) {
		rozsah = rozsah || MS_SCOPE;
		var t = msTokeny[rozsah];
		if (t && t.do > Date.now()) return t.token;
		var tokenUrl = 'https://login.microsoftonline.com/' + N.ms.tenant + '/oauth2/v2.0';
		var rt = klicCti('microsoft');
		if (rt) {
			var r = http('POST', tokenUrl + '/token', { form: { client_id: N.ms.client, grant_type: 'refresh_token', refresh_token: rt, scope: rozsah } });
			if (r.kod === 200 && r.data && r.data.access_token) {
				if (r.data.refresh_token) klicUloz('microsoft', r.data.refresh_token);
				msTokeny[rozsah] = { token: r.data.access_token, do: Date.now() + ((r.data.expires_in || 3600) - 300) * 1000 };
				if (rozsah === MS_SCOPE) msToken = r.data.access_token;
				return r.data.access_token;
			}
			if (rozsah !== MS_SCOPE && r.data && /AADSTS65001|consent|invalid_grant/i.test(JSON.stringify(r.data))) {
				throw new Error('Aplikace zatím nemá přístup k poště. Po přidání oprávnění v Entra ID se v Nastavení znovu přihlas k Microsoftu 365.');
			}
		}
		throw new Error('Nejsi přihlášený k Microsoft 365. Přihlas se v Nastavení → Microsoft 365 a SharePoint.');
	}

	// Přihlášení k Microsoftu přímo v aplikaci (device code): začátek a dokončení
	function msZacit() {
		if (!N.ms || !N.ms.tenant || !N.ms.client) throw new Error('Nejdřív vyplň a ulož ID tenanta a ID aplikace.');
		var d = http('POST', 'https://login.microsoftonline.com/' + N.ms.tenant + '/oauth2/v2.0/devicecode', { form: { client_id: N.ms.client, scope: MS_SCOPE_PRIHLASENI } });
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
			msToken = t.data.access_token; msTokeny = {};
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
	function postaVice(cesty, hlavicky) {
		var tok = 'Authorization: Bearer ' + microsoft(MS_SCOPE_POSTA);
		return httpVice(cesty.map(function (c) { return { url: c.indexOf('http') === 0 ? c : GRAPH + c, headers: [tok].concat(hlavicky || []) }; }))
			.map(function (x) { return x.kod >= 200 && x.kod < 300 ? (x.data || {}) : { chyba: x.kod }; });
	}
	function posta(metoda, cesta, telo, hlavicky) {
		var r = http(metoda, cesta.indexOf('http') === 0 ? cesta : GRAPH + cesta, {
			headers: ['Authorization: Bearer ' + microsoft(MS_SCOPE_POSTA)].concat(hlavicky || []), json: telo
		});
		if (r.kod === 401 || r.kod === 403) throw new Error('Microsoft odmítl přístup k poště (' + r.kod + '). Zkontroluj oprávnění Mail.ReadWrite a Mail.Send v Entra ID a znovu se přihlas.');
		if (r.kod < 200 || r.kod >= 300) throw new Error('Pošta vrátila chybu ' + r.kod + '. ' + ((r.data && r.data.error && r.data.error.message) || ''));
		return r.data || {};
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

	/* ── Excel přes Microsoft 365 (Graph) – bez otevírání aplikace Excel ──
	   Tabulka leží na OneDrivu/SharePointu; čte a zapisuje se přímo v cloudu, formátování zůstane.
	   Když to nejde, použije se původní cesta přes aplikaci Microsoft Excel. */
	function grafExcelPolozka() {
		if (N.excelGraph && N.excelGraph.cesta === N.excel) return N.excelGraph;
		var m = String(N.excel || '').match(/\/Library\/CloudStorage\/[^\/]+\/(.+)$/);
		if (!m) throw new Error('tabulka neleží ve složce OneDrive/SharePoint (' + N.excel + ')');
		var rel = m[1].split('/'), enc = function (a) { return a.map(encodeURIComponent).join('/'); };
		var vysl = null;
		var it = graph('GET', '/me/drive/root:/' + enc(rel));
		if (it.kod === 200 && it.data) {
			var ri = it.data.remoteItem;
			vysl = ri ? { driveId: ri.parentReference.driveId, id: ri.id } : { driveId: it.data.parentReference.driveId, id: it.data.id };
		} else {
			// první složka bývá zástupce sdílené knihovny („Přidat do Mých souborů“)
			var zkr = graph('GET', '/me/drive/root:/' + enc([rel[0]]));
			var zr = zkr.kod === 200 && zkr.data && zkr.data.remoteItem;
			if (!zr) throw new Error('tabulku nejde na OneDrivu najít (' + it.kod + ')');
			var it2 = graph('GET', '/drives/' + zr.parentReference.driveId + '/items/' + zr.id + ':/' + enc(rel.slice(1)));
			if (it2.kod !== 200) throw new Error('tabulku nejde ve sdílené složce najít (' + it2.kod + ')');
			vysl = { driveId: it2.data.parentReference.driveId, id: it2.data.id };
		}
		vysl.cesta = N.excel;
		N.excelGraph = vysl; ulozNastaveni();
		log('tabulka čísel na Microsoft 365: ' + vysl.driveId + ' / ' + vysl.id);
		return vysl;
	}
	function grafExcel(metoda, cesta, telo) {
		var x = grafExcelPolozka();
		var r = graph(metoda, '/drives/' + x.driveId + '/items/' + x.id + '/workbook' + cesta, telo);
		if (r.kod === 404 && /^\/worksheets/.test(cesta)) return null;
		if (r.kod < 200 || r.kod >= 300) {
			if (r.kod === 404) N.excelGraph = null;
			throw new Error('Microsoft 365 – tabulka vrátila chybu ' + r.kod + '. ' + ((r.data && r.data.error && r.data.error.message) || ''));
		}
		return r.data || {};
	}
	function sloupecCislo(p) { var n = 0; for (var i = 0; i < p.length; i++) n = n * 26 + (p.charCodeAt(i) - 64); return n; }
	function grafExcelCti(listy) {
		var out = {};
		listy.forEach(function (sn) {
			var d = grafExcel('GET', '/worksheets/' + encodeURIComponent(sn) + '/usedRange(valuesOnly=true)?$select=address,text');
			if (!d) return;
			var m = String(d.address || '').match(/!\$?([A-Z]+)\$?(\d+)/);
			out[sn] = { r0: m ? parseInt(m[2], 10) : 1, c0: m ? sloupecCislo(m[1]) : 1, radky: (d.text || []).map(function (r) { return r.map(function (b) { return b == null ? '' : String(b); }); }) };
		});
		return out;
	}
	var ZAPIS_ZACAL = false;
	function grafExcelZapis(rok, radek, nazev, cislo, klient) {
		var aktualni = grafExcelCti([rok])[rok];
		var ws = '/worksheets/' + encodeURIComponent(rok);
		if (!aktualni) {
			grafExcel('POST', '/worksheets/add', { name: rok });
			grafExcel('PATCH', ws + "/range(address='A1:C1')", { values: [['Název zakázky', 'Číslo zakázky', 'Klient']] });
		}
		var s = sloupce(aktualni), c0 = aktualni ? aktualni.c0 : 1;
		var zapis = function (i, hodnota, text) {
			ZAPIS_ZACAL = true;
			var telo = { values: [[hodnota]] };
			if (text) telo.numberFormat = [['@']];
			grafExcel('PATCH', ws + "/range(address='" + pismeno(c0 + i) + radek + "')", telo);
		};
		zapis(s.nazev, nazev); zapis(s.cislo, cislo, true); zapis(s.klient, klient);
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
		msToken = null; msTokeny = {};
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
			else if (v === moznosti[6]) { try { sh('/usr/bin/security delete-generic-password -s ' + q(SLUZBA) + ' -a microsoft'); } catch (e) { } msToken = null; msTokeny = {}; oznam('Při příštím zakládání projektu se znovu přihlásíš.'); }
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

	function klientiZFakturoidu(rychle) {
		var cesta = DIR + '/klienti.json';
		var cache = null;
		try { cache = JSON.parse(cti(cesta) || 'null'); } catch (e) { }
		// pro přehledy stačí seznam starý do 10 minut – ušetří dotaz do Fakturoidu
		if (rychle && cache && cache.klienti && cache.sync && Date.now() - new Date(cache.sync).getTime() < 10 * 60 * 1000) return cache.klienti;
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

	function hlavniMenu(most) {
		var hlavni = $.NSMenu.alloc.init;
		var aplikace = $.NSMenuItem.alloc.init;
		hlavni.addItem(aplikace);
		var am = $.NSMenu.alloc.init;
		// Ukončit míří přímo na aplikaci (ne na okno), takže funguje i bez viditelného okna
		var konec = am.addItemWithTitleActionKeyEquivalent('Ukončit ' + NAZEV, most ? 'ukoncitAplikaci:' : 'performClose:', 'q');
		if (most) konec.target = most;
		aplikace.submenu = am;
		var upravy = $.NSMenuItem.alloc.init;
		hlavni.addItem(upravy);
		var um = $.NSMenu.alloc.initWithTitle('Úpravy');
		[['Zpět', 'undo:', 'z'], ['Vyjmout', 'cut:', 'x'], ['Kopírovat', 'copy:', 'c'], ['Vložit', 'paste:', 'v'], ['Vybrat vše', 'selectAll:', 'a']]
			.forEach(function (i) { um.addItemWithTitleActionKeyEquivalent(i[0], i[1], i[2]); });
		upravy.submenu = um;
		if (most) {
			var okna = $.NSMenuItem.alloc.init;
			hlavni.addItem(okna);
			var om = $.NSMenu.alloc.initWithTitle('Okno');
			var zobraz = om.addItemWithTitleActionKeyEquivalent('Zobrazit ' + NAZEV, 'zobrazOkno:', '0');
			zobraz.target = most;
			om.addItemWithTitleActionKeyEquivalent('Minimalizovat', 'performMiniaturize:', 'm');
			okna.submenu = om;
			$.NSApp.windowsMenu = om;
		}
		$.NSApp.mainMenu = hlavni;
	}

	// Otevře okno s HTML a čeká, dokud se nezavře. obsluha(akce, data, stav) vyřizuje zprávy ze stránky.
	function log(t) {
		try { sh('/bin/echo ' + q(new Date().toISOString() + '  ' + t) + ' >> ' + q(DIR + '/log.txt')); } catch (e) { }
	}

	// Otevře okno s HTML a čeká, dokud se nezavře.
	// Stránka posílá zprávy přes window.webkit.messageHandlers.hub, odpověď jde zpět přes evaluateJavaScript
	// (completion handler musí být skutečná JS funkce – null/nil shodí aplikaci).
	// akce, které trvají (síť) – běží v samostatném procesu, aby okno zůstalo svižné
	var AKCE_NA_POZADI = {
		prehled: 1, poptavky: 1, poptavkaDetail: 1, klienti: 1, klientDetail: 1, palubovka: 1, prehledPoptavky: 1, prehledTym: 1,
		vykazyKlienti: 1, vykazyProjekty: 1, pripominky: 1, forecast: 1, tymMesic: 1, stitekNahled: 1, podpisZPosty: 1
	};
	var PRACOVNIK_JS = [
		"ObjC.import('Foundation');",
		"function run(argv) {",
		"  var cti = function (p) { var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null); return s.isNil() ? null : s.js; };",
		"  var dir = argv[0], vstup = cti(argv[2]) || '{}';",
		"  var kod = cti(dir + '/hub.js');",
		"  var hub = eval('(function(){\\n' + kod + '\\nreturn mavebHub;\\n})()');",
		"  var app = Application.currentApplication(); app.includeStandardAdditions = true;",
		"  hub({ app: app, verze: argv[4], dir: dir, worker: { akce: argv[1], data: JSON.parse(vstup), vystup: argv[3] } });",
		"}"
	].join('\n');
	/* ── trvalá mezipaměť sekcí: poslední úspěšná data se ukládají na disk a po spuštění se hned zobrazí ── */
	var PAMET_AKCE = { prehled: 1, prehledPoptavky: 1, prehledTym: 1, poptavky: 1, klienti: 1, klientDetail: 1, palubovka: 1, tymMesic: 1, forecast: 1, pripominky: 1 };
	var PAMET_SLOZKA_OK = false;
	function souborPameti(akce, d) {
		var c = {}; Object.keys(d || {}).sort().forEach(function (k) { if (k !== 'obnovit') c[k] = d[k]; });
		var t = JSON.stringify(c), h = 5381;
		for (var i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
		return DIR + '/pamet/' + akce + '-' + h.toString(36) + '.json';
	}
	function ulozPamet(akce, d, data) {
		if (!PAMET_AKCE[akce] || data === undefined || data === null) return;
		try {
			if (!PAMET_SLOZKA_OK) { sh('mkdir -p ' + q(DIR + '/pamet')); PAMET_SLOZKA_OK = true; }
			zapis(souborPameti(akce, d), JSON.stringify({ cas: Date.now(), data: data }));
		} catch (e) { log('mezipaměť se neuložila (' + akce + '): ' + e); }
	}
	function ctiPamet(akce, d) {
		if (!PAMET_AKCE[akce]) return null;
		try { return JSON.parse(cti(souborPameti(akce, d)) || 'null'); } catch (e) { return null; }
	}
	var POZADI_VYPNUTO = false;
	function spustNaPozadi(z, stav) {
		if (POZADI_VYPNUTO) return false;
		// stejná akce se stejnými daty už běží (např. několik kontrol po probuzení Macu) – počká se na její výsledek
		var podpis = z.akce + JSON.stringify(z.data || {});
		var bezici = (stav.prace || []).filter(function (p) { return p.podpis === podpis; })[0];
		if (bezici) { bezici.dalsi.push(z.id); return true; }
		try {
			var zaklad = $.NSTemporaryDirectory().js + 'eyeshub-' + Date.now() + '-' + z.id;
			zapis(zaklad + '.vstup.json', JSON.stringify(z.data || {}));
			var task = $.NSTask.alloc.init;
			task.launchPath = '/usr/bin/osascript';
			task.arguments = $(['-l', 'JavaScript', DIR + '/pracovnik.js', DIR, z.akce, zaklad + '.vstup.json', zaklad + '.vystup.json', String(ctx.verze)]);
			task.standardOutput = $.NSFileHandle.fileHandleWithNullDevice;
			task.standardError = $.NSFileHandle.fileHandleWithNullDevice;
			task.launch;
			stav.prace = stav.prace || [];
			stav.prace.push({ id: z.id, podpis: podpis, dalsi: [], akce: z.akce, data: z.data || {}, task: task, vstup: zaklad + '.vstup.json', vystup: zaklad + '.vystup.json' });
			if (!stav.casovac) {
				stav.casovac = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(0.15, stav.most, 'tik:', $(), true);
				$.NSRunLoop.currentRunLoop.addTimerForMode(stav.casovac, $.NSRunLoopCommonModes);
			}
			return true;
		} catch (e) {
			log('pozadí nešlo spustit (' + z.akce + '): ' + e + ' – běží v popředí');
			return false;
		}
	}
	// Vlastní smyčka událostí místo modálního okna: v modálním režimu macOS nedoručí požadavky z Docku (Zavřít),
	// tady se zpracují hned. Když by smyčka selhala, použije se původní modální okno.
	function smyckaOkna(stav) {
		var maska = $.NSEventMaskAny;
		if (typeof maska !== 'number') maska = $.NSAnyEventMask;
		if (typeof maska !== 'number') maska = 9007199254740991;
		try {
			while (!stav.zavreno) {
				var ev = $.NSApp.nextEventMatchingMaskUntilDateInModeDequeue(maska, $.NSDate.dateWithTimeIntervalSinceNow(0.25), $.NSDefaultRunLoopMode, true);
				if (ev && !ev.isNil()) $.NSApp.sendEvent(ev);
			}
		} catch (e) {
			log('smyčka okna selhala (' + e + ') – přepínám na modální okno');
			if (!stav.zavreno) $.NSApp.runModalForWindow(stav.win);
		}
	}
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
			protocols: ['WKScriptMessageHandler', 'NSWindowDelegate', 'WKNavigationDelegate'],
			methods: {
				'userContentController:didReceiveScriptMessage:': {
					types: ['void', ['id', 'id']],
					implementation: function (ucc, zprava) {
						var z = null, odpoved;
						try {
							z = JSON.parse(ObjC.unwrap(zprava.body));
							log('akce ' + z.akce);
							if (obsluha === obsluhaAplikace && AKCE_NA_POZADI[z.akce] && spustNaPozadi(z, stav)) return;
							odpoved = { id: z.id, ok: true, data: obsluha(z.akce, z.data || {}, stav) };
							if (obsluha === obsluhaAplikace) ulozPamet(z.akce, z.data || {}, odpoved.data);
						} catch (e) {
							log('chyba ' + (z && z.akce) + ': ' + ((e && e.message) || e));
							odpoved = { id: z && z.id, ok: false, chyba: String((e && e.message) || e) };
						}
						if (stav.zavreno) return;
						try {
							stav.web.evaluateJavaScriptCompletionHandler('window.__odpoved(' + JSON.stringify(odpoved === undefined ? null : odpoved) + ');1', hotovo);
						} catch (e) { log('odpověď selhala: ' + e); }
					}
				},
				// kontrola procesů na pozadí – hotové výsledky se pošlou do okna
				'tik:': {
					types: ['void', ['id']],
					implementation: function () {
						stav.prace = (stav.prace || []).filter(function (p) {
							if (p.task.isRunning) return true;
							var odpoved;
							try { odpoved = JSON.parse(cti(p.vystup) || 'null'); } catch (e) { }
							if (!odpoved) {
								// proces na pozadí selhal (např. nečekaná chyba při spuštění) – akce se vyřídí v popředí a pozadí se pro tuto relaci vypne
								log('pozadí bez výsledku (' + p.akce + '), přepínám na popředí');
								POZADI_VYPNUTO = true;
								try { odpoved = { ok: true, data: obsluhaAplikace(p.akce, p.data, stav) }; }
								catch (e) { odpoved = { ok: false, chyba: String((e && e.message) || e) }; }
							}
							odpoved.id = p.id;
							if (odpoved.ok) ulozPamet(p.akce, p.data, odpoved.data);
							try { sh('rm -f ' + q(p.vstup) + ' ' + q(p.vystup)); } catch (e) { }
							if (!stav.zavreno) {
								[p.id].concat(p.dalsi || []).forEach(function (id) {
									odpoved.id = id;
									try { stav.web.evaluateJavaScriptCompletionHandler('window.__odpoved(' + JSON.stringify(odpoved) + ');1', hotovo); } catch (e) { log('odpověď z pozadí selhala: ' + e); }
								});
							}
							return false;
						});
						if (!stav.prace.length && stav.casovac) { stav.casovac.invalidate; stav.casovac = null; }
					}
				},
				// klik na ikonu v Docku nebo přepnutí do aplikace: okno vždy dopředu
				'handleReopen:withReply:': {
					types: ['void', ['id', 'id']],
					implementation: function () { zobrazOkno(); }
				},
				'zobrazOkno:': {
					types: ['void', ['id']],
					implementation: function () { zobrazOkno(); }
				},
				'ukoncitAplikaci:': {
					types: ['void', ['id']],
					implementation: function () { log('ukončení z menu'); ukoncit(); }
				},
				'tvrdeUkonceni:': {
					types: ['void', ['id']],
					implementation: function () { log('aplikace se sama neukončila – ukončuji natvrdo'); ObjC.import('stdlib'); $.exit(0); }
				},
				// systém ukončil proces, který vykresluje obsah okna (paměť, dlouhý spánek) – okno se načte znovu
				'webViewWebContentProcessDidTerminate:': {
					types: ['void', ['id']],
					implementation: function () {
						log('obsah okna spadl – načítám znovu');
						try { stav.web.loadHTMLStringBaseURL(stav.html, $()); } catch (e) { log('znovunačtení okna: ' + e); }
					}
				},
				'aplikaceAktivni:': {
					types: ['void', ['id']],
					implementation: function () { if (!stav.zavreno && stav.win && !stav.win.isMiniaturized) stav.win.orderFrontRegardless; }
				},
				'handleQuit:withReply:': {
					types: ['void', ['id', 'id']],
					implementation: function () {
						log('ukončení z Docku / ⌘Q');
						ukoncit();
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
					implementation: function () { stav.zavreno = true; $.NSApp.stopModal; if (stav.neblokuje) naplanujDokonceni(); }
				},
				'dokonceni:': {
					types: ['void', ['id']],
					implementation: function () { dokonci(); }
				}
			}
		});
		function ukoncit() {
			if (!stav.pojistka) {
				// pojistka: kdyby se aplikace do 5 s neukončila (např. visí v dialogu), skončí natvrdo
				stav.pojistka = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(5, stav.most, 'tvrdeUkonceni:', $(), false);
				$.NSRunLoop.currentRunLoop.addTimerForMode(stav.pojistka, $.NSRunLoopCommonModes);
			}
			stav.zavreno = true;
			$.NSApp.stopModal;
			try { stav.win.orderOut(null); } catch (e) { }
			if (stav.neblokuje) naplanujDokonceni();
		}
		// úklid po zavření okna; u nového spouštěče (stále běžící applet) pak aplikaci ukončí, nebo po aktualizaci otevře znovu
		function naplanujDokonceni() {
			if (stav.dokonceniNaplanovano) return;
			stav.dokonceniNaplanovano = true;
			var t = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(0.05, stav.most, 'dokonceni:', $(), false);
			$.NSRunLoop.currentRunLoop.addTimerForMode(t, $.NSRunLoopCommonModes);
		}
		function dokonci() {
			if (stav.hotovo) return;
			stav.hotovo = true;
			log('okno zavřeno');
			try { stav.win.orderOut(null); } catch (e) { }
			// procesy na pozadí po zavření nenecháváme běžet
			(stav.prace || []).forEach(function (p) { try { if (p.task.isRunning) p.task.terminate; } catch (e) { } try { sh('rm -f ' + q(p.vstup) + ' ' + q(p.vystup)); } catch (e) { } });
			stav.prace = [];
			if (stav.casovac) { try { stav.casovac.invalidate; } catch (e) { } stav.casovac = null; }
			if (!stav.neblokuje) return;
			try { $.NSNotificationCenter.defaultCenter.removeObserver(stav.most); } catch (e) { }
			if (stav.restart && ctx.restart) { if (stav.pojistka) { try { stav.pojistka.invalidate; } catch (e) { } } ctx.restart(); }
			else if (ctx.konec) ctx.konec();
		}
		stav.zobraz = function () { zobrazOkno(); };
		function zobrazOkno() {
			if (stav.zavreno || !stav.win) return;
			try {
				var w = stav.win;
				if (w.isMiniaturized) w.deminiaturize(null);
				// okno mimo všechny obrazovky (odpojený monitor apod.) → zpět na střed
				var f = w.frame, vidi = false, obr = $.NSScreen.screens;
				for (var i = 0; i < obr.count; i++) {
					var v = obr.objectAtIndex(i).visibleFrame;
					if (f.origin.x < v.origin.x + v.size.width - 60 && f.origin.x + f.size.width > v.origin.x + 60 &&
						f.origin.y < v.origin.y + v.size.height - 30 && f.origin.y + f.size.height > v.origin.y + 30) { vidi = true; break; }
				}
				if (!vidi) w.center;
				$.NSApp.activateIgnoringOtherApps(true);
				w.makeKeyAndOrderFront(null);
			} catch (e) { log('zobrazení okna: ' + e); }
		}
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
		win.collectionBehavior = 128 | 2; // celá obrazovka + okno přejde na aktuální plochu
		win.setFrameAutosaveName('EyesHubOkno');
		win.releasedWhenClosed = false;
		win.minSize = $.NSMakeSize(980, 660);
		win.delegate = most;
		var web = $.WKWebView.alloc.initWithFrameConfiguration(ramec, cfg);
		web.autoresizingMask = 2 | 16;
		web.navigationDelegate = most;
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
		stav.most = most;
		OKNO = stav;
		hlavniMenu(most);
		try {
			$.NSAppleEventManager.sharedAppleEventManager.setEventHandlerAndSelectorForEventClassAndEventID(most, 'handleQuit:withReply:', 0x61657674, 0x71756974);
			$.NSAppleEventManager.sharedAppleEventManager.setEventHandlerAndSelectorForEventClassAndEventID(most, 'handleReopen:withReply:', 0x61657674, 0x72617070);
			$.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(most, 'aplikaceAktivni:', 'NSApplicationDidBecomeActiveNotification', $());
		} catch (e) { log('quit handler: ' + e); }
		$.NSApp.setActivationPolicy(0);
		if (!$.NSUserDefaults.standardUserDefaults.objectForKey('NSWindow Frame EyesHubOkno')) win.center;
		$.NSApp.activateIgnoringOtherApps(true);
		win.makeKeyAndOrderFront(null);
		rozmistiTlacitka();
		log('okno otevřeno: ' + titulek + ' (verze ' + verze() + (ctx.stayOpen ? ', spouštěč ' + ctx.spoustec : '') + ')');
		// nový spouštěč: okno běží v běžné smyčce aplikace, funkce se hned vrátí
		if (ctx.stayOpen) { stav.neblokuje = true; return stav; }
		// Aplikace běží uvnitř vyřizování úvodní systémové zprávy „otevři se“ a do jejího dokončení macOS další zprávy
		// (Ukončit z Docku, klik na ikonu) jen řadí do fronty. Odložením úvodní zprávy se fronta uvolní.
		try {
			var odlozeno = $.NSAppleEventManager.sharedAppleEventManager.suspendCurrentAppleEvent;
			var prazdne = !odlozeno; try { if (odlozeno && typeof odlozeno.isNil === 'function') prazdne = odlozeno.isNil(); } catch (e) { }
			log(prazdne ? 'systémové zprávy: není co uvolňovat' : 'systémové zprávy uvolněny (Dock)');
		} catch (e) { log('uvolnění systémových zpráv selhalo: ' + e); }
		smyckaOkna(stav);
		dokonci();
		return stav;
	}

	/* ── Nový projekt ── */

	var UI_APLIKACE = /*UI:aplikace.html*/ null;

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
				kratke: N.kratkeNazvy || {}, excelKlienti: Object.keys(vExcelu), podslozky: podslozky(), historie: historieProjektu()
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
			var cerstve; ZAPIS_ZACAL = false;
			try {
				cerstve = dalsiCislo(grafExcelCti([rok4])[rok4], rok2);
				grafExcelZapis(rok4, cerstve.radek, d.nazev, cerstve.cislo, d.kratky);
				log('číslo ' + cerstve.cislo + ' zapsáno přes Microsoft 365');
			} catch (eg) {
				// když se už začalo zapisovat, záloha přes Excel by mohla vytvořit druhý řádek s jiným číslem
				if (ZAPIS_ZACAL) { ZAPIS_ZACAL = false; throw new Error('Zápis čísla do tabulky se nedokončil (' + eg.message + '). Zkontroluj prosím tabulku Čísla projektů a zkus to znovu.'); }
				log('zápis čísla přes Microsoft 365 selhal (' + eg.message + ') – používám aplikaci Excel');
				cerstve = dalsiCislo(excelCti([rok4])[rok4], rok2);
				excelZapis(rok4, cerstve.radek, d.nazev, cerstve.cislo, d.kratky);
			}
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
			// Freelo při zakládání přes API zobrazení šablony nepřebírá – výchozí zobrazení (tabulka) se posílá výslovně
			tp.layout = 'table';
			try {
				try {
					p = freelo('POST', '/project/create-from-template/' + N.freeloSablona, tp);
				} catch (e1) {
					if (e1.kod !== 400 && e1.kod !== 422) throw e1;
					log('zobrazení tabulka odmítnuto (' + e1.kod + ': ' + JSON.stringify(e1.data) + ') – zakládám bez něj');
					delete tp.layout;
					p = freelo('POST', '/project/create-from-template/' + N.freeloSablona, tp);
				}
				try {
					var kontrola = freelo('GET', '/project/' + p.id), pole = [];
					Object.keys(kontrola || {}).forEach(function (k) { if (/layout|view/i.test(k)) pole.push(k + '=' + JSON.stringify(kontrola[k])); });
					log('nový projekt ' + p.id + ': zobrazení ' + (tp.layout ? 'posláno (table)' : 'neposláno') + (pole.length ? ', Freelo hlásí ' + pole.join(', ') : ''));
				} catch (e2) { }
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
			// odkaz na poznámku „Zadání a informace k projektu“ do úkolu se „Zadání projektu:“ v Plánu projektu
			try { v.kroky.push(odkazNaZadani(p.id)); }
			catch (e) { log('odkaz na zadání: ' + e.message); v.chyby.push('Odkaz na zadání do úkolu: ' + e.message); }
			return v;
		}
		if (akce === 'nasStav') return { dostupny: nasDostupny(), cesta: N.nasCil || VYCHOZI_NAS_CIL, kam: N.lokalKam || 'mac' };
		if (akce === 'lokalni') {
			var kam = d.kam === 'nas' ? 'nas' : 'mac';
			if (N.lokalKam !== kam) { N.lokalKam = kam; ulozNastaveni(); }
			var zalozVe = function (cil, vzor, misto) {
				cil = cil.replace(/\/+$/, '');
				var nova = cil + '/' + d.slozka;
				try { sh('test -d ' + q(cil)); } catch (e) { throw new Error('Složka ' + cil + ' ' + misto + ' není dostupná.'); }
				try { sh('test -e ' + q(nova)); throw new Error('Složka „' + d.slozka + '“ už ' + misto + ' existuje.'); } catch (e) { if (/existuje/.test(e.message)) throw e; }
				var maVzor = true;
				try { sh('test -d ' + q(vzor)); } catch (e) { maVzor = false; }
				if (maVzor) sh('/usr/bin/ditto ' + q(vzor) + ' ' + q(nova));
				else sh('mkdir -p ' + q(nova));
				sh('test -d ' + q(nova));
				return { cesta: nova, vzor: maVzor };
			};
			var macCil = N.lokalCil || VYCHOZI_LOKAL_CIL, macVzor = N.lokalVzor || VYCHOZI_LOKAL_VZOR;
			if (kam === 'nas') {
				var nasCil = nasCesta() || N.nasCil || VYCHOZI_NAS_CIL;
				var nasVzor = N.nasVzor || (najdiMistniSlozku(nasCil + '/' + String(macVzor).split('/').pop()) || (nasCil + '/' + String(macVzor).split('/').pop()));
				try {
					if (!nasDostupny()) throw new Error('NAS není připojený (' + nasCil + ').');
					var r1 = zalozVe(nasCil, nasVzor, 'na NASu'); r1.kam = 'nas'; return r1;
				} catch (e) {
					if (/už .* existuje/.test(e.message)) throw e;
					// na NAS to nešlo – složka se založí na Macu
					var r2 = zalozVe(macCil, macVzor, 'na Macu'); r2.kam = 'mac'; r2.nahradni = e.message; return r2;
				}
			}
			var r3 = zalozVe(macCil, macVzor, 'na Macu'); r3.kam = 'mac'; return r3;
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
	// NAS je dostupný, když je připojený svazek a cílová složka existuje a jde do ní zapisovat
	// cesta k existující složce bez ohledu na zápis diakritiky (síťové disky ukládají „ř“ jako r + háček, Finder ji kopíruje jinak)
	function najdiMistniSlozku(c) {
		c = String(c || '').replace(/\/+$/, '');
		var varianty = [c, c.normalize('NFD'), c.normalize('NFC')];
		for (var i = 0; i < varianty.length; i++) { try { sh('test -d ' + q(varianty[i])); return varianty[i]; } catch (e) { } }
		var akt = '';
		var casti = c.split('/').filter(Boolean);
		for (var j = 0; j < casti.length; j++) {
			var obsah;
			try { obsah = sh('/bin/ls -1a ' + q(akt || '/')).split(/[\r\n]+/); } catch (e) { return null; }
			var hledam = casti[j].normalize('NFC');
			var shoda = obsah.filter(function (n) { return n.normalize('NFC') === hledam; })[0];
			if (!shoda) return null;
			akt += '/' + shoda;
		}
		try { sh('test -d ' + q(akt)); return akt; } catch (e) { return null; }
	}
	function nasCesta() { return najdiMistniSlozku(N.nasCil || VYCHOZI_NAS_CIL); }
	// NAS je dostupný, když existuje cílová složka a jde do ní zapsat
	function nasDostupny() {
		var c = nasCesta();
		if (!c) return false;
		var t = c + '/.eyeshub-test-' + Date.now();
		try { sh('/usr/bin/touch ' + q(t) + ' && /bin/rm -f ' + q(t)); return true; } catch (e) { log('NAS zápis: ' + e.message); return false; }
	}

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

	function ukolDokonceny(u) {
		var st = u.state && (u.state.state || u.state);
		return st === 'finished' || !!u.date_finished;
	}
	function poptavky(strana) {
		var d = freelo('GET', '/all-tasks?projects_ids[]=' + (N.poptavkyProjekt || POPTAVKY_PROJEKT) + '&order_by=date_add&order=desc&p=' + (strana || 0));
		var ulohy = (d.data && d.data.tasks) || [];
		var naStranu = d.per_page || 100;
		return {
			stavy: poptavkyListy(),
			dalsi: ulohy.length >= naStranu || (d.total && ((strana || 0) + 1) * naStranu < d.total),
			// platné jsou jen aktivní (nedokončené) poptávky
			ulohy: ulohy.filter(function (u) { return !u.parent_task_id && !ukolDokonceny(u); }).map(function (u) {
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
		// úkol bez popisu vrací Freelo jako 404 – to není chyba, jen prázdný popis
		var d;
		try { d = freelo('GET', '/task/' + id + '/description'); }
		catch (e) { if (/404/.test(String((e && e.message) || e))) return { html: '' }; throw e; }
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
		if (!obnovit && c && c.cas && c.v === 4 && Date.now() - c.cas < 3600 * 1000) return c.projekty;
		var projekty = projektyFreelo().map(function (p) {
			var st = p.state && (p.state.state || p.state);
			return { id: p.id, name: p.name, date_add: p.date_add, aktivni: !st || st === 'active', min: p.real_minutes_spent || 0, naklad: castka(p.real_cost) || 0, budget: castka(p.budget) };
		});
		zapis(cesta, JSON.stringify({ v: 4, cas: Date.now(), projekty: projekty }));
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
		if (!obnovit && KLIENTI_DATA && Date.now() - KLIENTI_DATA.cas < 3 * 60 * 1000) return KLIENTI_DATA;
		var subjekty = klientiZFakturoidu(!obnovit);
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
		var aktivni = 0, minuty = 0, minutyOd = 0, naklad = 0, nakladOd = 0, fakturovanoOd = 0, bBudget = 0, bNaklad = 0, bMin = 0, bPocet = 0;
		var od = (ted.getFullYear() - 3) + '-01-01';
		e.fak.forEach(function (f) { if (platnaFaktura(f) && f.d >= od) fakturovanoOd += f.z; });
		e.proj.forEach(function (p) {
			minuty += p.min || 0; naklad += p.naklad || 0;
			if (p.budget > 0) { bBudget += p.budget; bNaklad += p.naklad || 0; bMin += p.min || 0; bPocet++; }
			if (String(p.date_add || '') >= od) { nakladOd += p.naklad || 0; minutyOd += p.min || 0; }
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
			aktivniProjekty: aktivni, projektu: e.proj.length, faktur: e.fak.length, aktivita: akt,
			minuty: minuty, minutyOd: minutyOd, naklad: Math.round(naklad), nakladOd: Math.round(nakladOd), fakturovanoOd: Math.round(fakturovanoOd), od: od,
			// efektivita jen z projektů s budgetem: budget ÷ hodnota natrackované práce (nad 100 % = vešli jsme se do budgetu)
			efektivita: bNaklad ? Math.round(bBudget / bNaklad * 100) : null, bBudget: Math.round(bBudget), bNaklad: Math.round(bNaklad), bMin: bMin, bPocet: bPocet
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
			return { id: p.id, nazev: c.length > 1 ? c[1] : p.name, cislo: c.length > 2 ? c[c.length - 1] : '', datum: String(p.date_add || '').slice(0, 10), aktivni: !!p.aktivni,
				min: p.min || 0, naklad: Math.round(p.naklad || 0), budget: p.budget || null, cerpani: p.budget ? Math.round((p.naklad || 0) / p.budget * 100) : null };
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
	function palubovka(archiv) {
		var projekty = freeloStrankovane('/all-projects?tags[]=' + encodeURIComponent(STITEK_PROJEKTU), 'projects').filter(function (p) {
			var st = p.state && (p.state.state || p.state);
			return archiv ? st === 'archived' : st === 'active';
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
			if (archiv || p.procento === null) return;
			var dosazeno = PRAHY.filter(function (h) { return p.procento >= h; });
			if (!dosazeno.length) return;
			var h = dosazeno[dosazeno.length - 1], klic = p.id + ':' + h;
			if (n.odeslano[klic]) return;
			dosazeno.forEach(function (x) { n.odeslano[p.id + ':' + x] = ted; });
			n.polozky.unshift({ id: klic + ':' + Date.now(), projekt: p.id, nazev: p.name, prah: h, procento: p.procento, budget: p.budget, naklad: p.naklad, cas: ted, precteno: false });
			nove++;
		});
		if (!archiv) {
			var predtim = n.poptavkyInit;
			try { nove += kontrolaPoptavek(n); } catch (e) { log('kontrola poptávek: ' + e.message); }
			try { nove += kontrolaPripominek(n); } catch (e) { log('kontrola připomínek: ' + e.message); }
			var trackDen = n.trackDen;
			try { nove += kontrolaTrackovani(n); } catch (e) { log('kontrola trackování: ' + e.message); }
			if (n.trackDen !== trackDen) notifikaceZapis(n);
			if (nove || !predtim) notifikaceZapis(n);
		} else if (nove) notifikaceZapis(n);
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
		var aktivni = e.proj.filter(function (p) { return p.aktivni; });
		// první stránky záznamů všech projektů najednou, další stránky jen u projektů, které jich mají víc
		var prihlaseni = N.freeloEmail + ':' + klicCti('freelo');
		var prvni = httpVice(aktivni.map(function (p) { return { url: FREELO + '/work-reports?projects_ids[]=' + p.id + '&p=0', user: prihlaseni }; }));
		var pole = function (d) {
			var x = [];
			if (d && d.data) { if (Array.isArray(d.data)) x = d.data; else Object.keys(d.data).forEach(function (k) { if (Array.isArray(d.data[k]) && !x.length) x = d.data[k]; }); }
			return x;
		};
		var projekty = aktivni.map(function (p, pi) {
			var c = String(p.name).split(' / ');
			var d0 = prvni[pi].data, vse = pole(d0);
			if (prvni[pi].kod !== 200) vse = zaznamyProjektu(p.id);
			else for (var st = 1; d0 && d0.total && vse.length < d0.total && st < 40; st++) { var dn = freelo('GET', '/work-reports?projects_ids[]=' + p.id + '&p=' + st), pn = pole(dn); if (!pn.length) break; vse = vse.concat(pn); }
			var zaznamy = vse.map(function (z) {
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
		var k = e.k || {};
		return { klient: { kratky: e.kratky, name: e.name, ico: e.ico || '', dic: e.dic || '', ulice: k.street || '', mesto: [k.zip, k.city].filter(Boolean).join(' ') }, projekty: projekty };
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


	/* ── Dashboard: poptávky tento měsíc a natrackovaný čas týmu ── */
	var TYM_DASHBOARD = [37848, 222635, 248368]; // Vašek Blažek, Lukáš Ráček, Ondřej Zikeš (+ přihlášený uživatel)
	var JMENA_TYMU = { 37848: 'Vašek Blažek', 222635: 'Lukáš Ráček', 248368: 'Ondřej Zikeš' };
	function mojeId() {
		if (!MOJE_ID) { var ja = freelo('GET', '/users/me'); MOJE_ID = ja && ja.user && ja.user.id; }
		return MOJE_ID;
	}
	function isoDen(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
	function poptavkyStatistika() {
		var ted = new Date(), y = ted.getFullYear(), m = ted.getMonth();
		var odTento = isoDen(new Date(y, m, 1)), odMinuly = isoDen(new Date(y, m - 1, 1));
		var minulyDoDne = isoDen(new Date(y, m - 1, Math.min(ted.getDate(), new Date(y, m, 0).getDate())));
		var ulohy = [];
		for (var p = 0; p < 6; p++) {
			var d = freelo('GET', '/all-tasks?projects_ids[]=' + (N.poptavkyProjekt || POPTAVKY_PROJEKT) + '&order_by=date_add&order=desc&p=' + p);
			var pole = ((d.data && d.data.tasks) || []).filter(function (u) { return !u.parent_task_id; });
			ulohy = ulohy.concat(pole);
			if (!pole.length || String(pole[pole.length - 1].date_add).slice(0, 10) < odMinuly) break;
		}
		var tento = 0, minuly = 0, minulyKDni = 0, web = 0, stavy = {};
		ulohy.forEach(function (u) {
			var den = String(u.date_add || '').slice(0, 10);
			if (den >= odTento) {
				tento++;
				if (/^(SMART c[ií]l|Zpr[aá]va z webu|Popt[aá]vka:)/i.test(String(u.name || ''))) web++;
				var st = (u.tasklist && u.tasklist.name) || 'Ostatní';
				stavy[st] = (stavy[st] || 0) + 1;
			} else if (den >= odMinuly) { minuly++; if (den <= minulyDoDne) minulyKDni++; }
		});
		var poradi = poptavkyListy().map(function (l) { return l.nazev; });
		return { tento: tento, minuly: minuly, minulyKDni: minulyKDni, web: web,
			stavy: poradi.filter(function (n) { return stavy[n]; }).map(function (n) { return { nazev: n, pocet: stavy[n] }; }) };
	}
	function zaznamyTymu(ids, od, doD) {
		var q = ids.map(function (i) { return 'users_ids[]=' + i; }).join('&') + '&date_reported_range[date_from]=' + od + '&date_reported_range[date_to]=' + doD;
		var vse = [];
		for (var p = 0; p < 25; p++) {
			var d = freelo('GET', '/work-reports?' + q + '&p=' + p);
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
	function tymCas() {
		var ted = new Date(), y = ted.getFullYear(), m = ted.getMonth();
		var dnes = isoDen(ted), odMesic = isoDen(new Date(y, m, 1));
		var odTyden = isoDen(new Date(y, m, ted.getDate() - (ted.getDay() + 6) % 7));
		var od = odTyden < odMesic ? odTyden : odMesic;
		var ja = mojeId(), ids = [ja].concat(TYM_DASHBOARD.filter(function (i) { return i !== ja; }));
		var lide = {};
		ids.forEach(function (i) { lide[i] = { id: i, jmeno: '', dnes: 0, tyden: 0, mesic: 0 }; });
		zaznamyTymu(ids, od, dnes).forEach(function (z) {
			var w = z.worker || z.author || {}, c = lide[w.id];
			if (!c) return;
			if (!c.jmeno) c.jmeno = w.fullname || '';
			var den = isoDen(new Date(z.date_reported));
			if (den > dnes || den < od) return;
			var min = z.minutes || 0;
			if (den === dnes) c.dnes += min;
			if (den >= odTyden) c.tyden += min;
			if (den >= odMesic) c.mesic += min;
		});
		if (TYM_CACHE) TYM_CACHE.forEach(function (t) { if (lide[t.id] && !lide[t.id].jmeno) lide[t.id].jmeno = t.jmeno; });
		Object.keys(JMENA_TYMU).forEach(function (i) { if (lide[i] && !lide[i].jmeno) lide[i].jmeno = JMENA_TYMU[i]; });
		if (lide[ja] && !lide[ja].jmeno) lide[ja].jmeno = N.jmeno || 'Já';
		return { lide: ids.map(function (i) { var c = lide[i]; c.ja = i === ja; c.avatar = avatarUrl(c.jmeno); return c; }), odTyden: odTyden };
	}

	// notifikace: nová poptávka přiřazená přihlášenému uživateli (kontroluje se spolu s čerpáním budgetů)
	function kontrolaPoptavek(n) {
		var ja = mojeId(); if (!ja) return 0;
		var d = freelo('GET', '/all-tasks?projects_ids[]=' + (N.poptavkyProjekt || POPTAVKY_PROJEKT) + '&order_by=date_add&order=desc&p=0');
		var ulohy = ((d.data && d.data.tasks) || []).filter(function (u) { return !u.parent_task_id && !ukolDokonceny(u) && u.worker && u.worker.id === ja; });
		n.poptavky = n.poptavky || {};
		var prvni = !n.poptavkyInit, nove = 0, cas = new Date().toISOString();
		ulohy.forEach(function (u) {
			if (n.poptavky[u.id]) return;
			n.poptavky[u.id] = cas;
			if (prvni) return;
			n.polozky.unshift({ id: 'p:' + u.id + ':' + Date.now(), typ: 'poptavka', uloha: u.id, nazev: u.name, termin: u.due_date ? String(u.due_date).slice(0, 10) : '', cas: cas, precteno: false });
			nove++;
		});
		n.poptavkyInit = true;
		return nove;
	}


	/* ── Připomínky náhledů: e-maily s náhledem (odkaz na SharePoint, číslo zakázky v předmětu), na které klient neodpověděl ── */
	var PRIPOMINKY_MAX = 2, PRIPOMINKY_DNY = 7, ZAVER_PRIPOMINKY = 'Přeji prima den z mavebu 👋';
	// odkaz na SharePoint se v e-mailu ukáže jako název složky či souboru (jako když ho vložíš v Outlooku)
	function nazevOdkazu(url) {
		try {
			var id = (String(url).match(/[?&]id=([^&]+)/) || [])[1];
			if (id) { var cesta = decodeURIComponent(id).split('/').filter(Boolean); if (cesta.length) return cesta[cesta.length - 1]; }
		} catch (e) { }
		return /:f:/.test(url) ? 'složka s náhledy' : 'náhled';
	}
	function pripominkyUloziste() { try { return JSON.parse(cti(DIR + '/pripominky.json') || 'null') || { ztlumeno: {}, notifikovano: {} }; } catch (e) { return { ztlumeno: {}, notifikovano: {} }; } }
	function pripominkyUloz(u) { zapis(DIR + '/pripominky.json', JSON.stringify(u)); }
	function radkyTextu(t) { return String(t || '').replace(/\r/g, '').split('\n').map(function (x) { return x.trim(); }); }
	function rozborZpravy(text) {
		var radky = radkyTextu(text);
		// jen vlastní text zprávy, bez citace předchozí komunikace
		var konec = radky.findIndex(function (x) { return /^(Od:|From:|-----|________________|Dne .* napsal|On .* wrote)/.test(x); });
		if (konec > 0) radky = radky.slice(0, konec);
		var plne = radky.filter(Boolean);
		var pozdrav = '';
		if (plne.length && plne[0].length < 60 && /^(ahoj|čau|čus|nazdar|zdravím|zdravim|dobrý den|dobry den|dobré ráno|dobrý večer|milá|milý|vážen|hezký den)/i.test(plne[0])) pozdrav = plne[0];
		var cele = plne.join(' ');
		var tykani = /^(ahoj|čau|čus|nazdar)/i.test(pozdrav) ||
			(/\b(ti|tě|tebe|tvůj|tvoje|tvého|dej|pošli|mrkni|máš|můžeš|napiš)\b/i.test(cele) && !/\b(Vám|Vás|Váš|Vaše|dejte|pošlete|můžete|máte|napište)\b/.test(cele));
		var podpis = '', i = -1;
		for (var j = plne.length - 1; j >= Math.max(1, plne.length - 10); j--) {
			if (/^(s pozdravem|s přáním|přeji|přeju|děkuji|díky|dík|hezký den|pěkný den|krásný den|prima den|měj se|mějte se|zdraví|zdravím|ať se daří)/i.test(plne[j])) { i = j; break; }
		}
		if (i > 0) podpis = plne.slice(i, i + 8).join('\n');
		return { pozdrav: pozdrav, tykani: tykani, podpis: podpis };
	}
	function dalsiUtCt(od) {
		var d = new Date(od.getFullYear(), od.getMonth(), od.getDate());
		while (d.getDay() !== 2 && d.getDay() !== 4) d.setDate(d.getDate() + 1);
		return d;
	}
	function textPripominky(o) {
		var pozdrav = o.pozdrav || (o.tykani ? 'Ahoj,' : 'Dobrý den,');
		// zakončení před grafickým podpisem: pozdrav a případně krátký podpis pod ním (např. „Přeji prima den z mavebu 👋“ / „M.“)
		// zakončení je vždy „Přeji prima den z mavebu 👋“, pod ním případně krátký podpis z tvého e-mailu (např. „M.“)
		var radkyZ = o.podpis ? o.podpis.split('\n') : [];
		var kratky = radkyZ.filter(function (x) { return x.length <= 12 && /^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][\wÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž.]*\.?$/.test(x); })[0];
		var zaver = ZAVER_PRIPOMINKY + (kratky ? '\n' + kratky : '');
		// s grafickým podpisem končí text jen pozdravem (Díky / S pozdravem), jméno a kontakty jsou v podpisu
		var podpis = N.podpisHtml ? zaver : ZAVER_PRIPOMINKY + '\n' + (kratky || String(N.jmeno || 'Marek').split(' ')[0]);
		var kolo = o.kolo ? ' ' + o.kolo : '';
		var kdy = o.dni < 14 ? 'minulý týden' : 'před ' + Math.round(o.dni / 7) + ' týdny';
		var t;
		if (o.tykani) t = o.pocet ? 'Ještě jednou se ozývám kvůli náhledu' + kolo + ' k projektu „' + o.nazev + '“. Stačí krátká odpověď – jestli je to v pořádku, nebo co máme upravit, ať to nezůstane ležet.'
			: 'Jen se připomínám s náhledem' + kolo + ' k projektu „' + o.nazev + '“, který jsem posílal ' + kdy + '. Dej mi prosím vědět, jestli je to takhle v pořádku, nebo co upravit, ať se můžeme posunout dál.';
		else t = o.pocet ? 'Ještě jednou se připomínám s náhledem' + kolo + ' k projektu „' + o.nazev + '“. Postačí krátká odpověď, zda je vše v pořádku, nebo co máme upravit.'
			: 'Dovoluji si připomenout náhled' + kolo + ' k projektu „' + o.nazev + '“, který jsem Vám zasílal ' + kdy + '. Budu rád za zpětnou vazbu – zda je vše v pořádku, případně co upravit, ať můžeme pokračovat.';
		if (o.odkazNahled) t += '\n\n' + (o.tykani ? 'Náhled najdeš tady: ' : 'Náhled najdete zde: ') + o.odkazText;
		// po oslovení zakončeném čárkou pokračuje věta malým písmenem (Dobrý den, pane Véle, / dovoluji si…)
		if (/,\s*$/.test(pozdrav)) t = t.charAt(0).toLowerCase() + t.slice(1);
		return pozdrav + '\n\n' + t + '\n\n' + podpis;
	}
	var PRIPOMINKY_CACHE = null;
	function pripominky(obnovit) {
		if (!obnovit && PRIPOMINKY_CACHE && Date.now() - PRIPOMINKY_CACHE.cas < 30 * 60 * 1000) return pripominkyVystup(PRIPOMINKY_CACHE.vlakna);
		var projekty = {}, podleId = {};
		projektyFreeloCache(false).forEach(function (p) {
			if (!p.aktivni) return;
			var c = String(p.name).split(' / '), m = String(p.name).match(/(\d{4}-\d{2})\s*$/);
			var info = { id: p.id, cislo: m ? m[1] : '', klient: c[0].trim(), nazev: c.length > 1 ? c[1].trim() : p.name };
			podleId[p.id] = info;
			if (m) projekty[m[1]] = info;
		});
		// 1) úkoly se štítkem „U klienta“ v aktivních projektech Grafiky
		var ukZ = {}, idsP = Object.keys(podleId), davky = [];
		for (var i = 0; i < idsP.length; i += 20) davky.push(idsP.slice(i, i + 20).map(function (x) { return 'projects_ids[]=' + x; }).join('&'));
		var prihlaseni = N.freeloEmail + ':' + klicCti('freelo');
		var zpracuj = function (dt) {
			((dt && dt.data && dt.data.tasks) || []).forEach(function (t) {
				if (!(t.labels || []).some(function (l) { return /u klienta/i.test(l.name || ''); })) return;
				// dokončený (odškrtnutý) úkol je s klientem vyřešený, i když má štítek
				var stav = t.state && (t.state.state || t.state);
				if (stav === 'finished' || t.date_finished || t.finished) return;
				var pid = (t.project && t.project.id) || t.project_id;
				if (podleId[pid]) ukZ[t.id] = { id: t.id, nazev: t.name, projektId: pid };
			});
		};
		// první stránky všech dávek najednou, případné další stránky dotáhnout
		httpVice(davky.map(function (q) { return { url: FREELO + '/all-tasks?' + q + '&p=0', user: prihlaseni }; })).forEach(function (x, di) {
			zpracuj(x.data);
			var dt = x.data || {}, na = dt.per_page || 100, celkem = dt.total || 0;
			for (var st = 1; st * na < celkem && st < 10; st++) zpracuj(freelo('GET', '/all-tasks?' + davky[di] + '&p=' + st));
		});
		// 2) odeslaná pošta za posledních 180 dní – z mezipaměti, ze serveru se dotahuje jen to, co přibylo od poslední kontroly
		var text = ['Prefer: outlook.body-content-type="text"'];
		var pc = null;
		try { pc = JSON.parse(cti(DIR + '/posta.json') || 'null'); } catch (e) { }
		if (!pc || pc.v !== 1) pc = { v: 1, sync: null, odeslane: [], vlakna: {} };
		var zacatek = new Date().toISOString(), hranice = new Date(Date.now() - 180 * 86400000).toISOString();
		var od = pc.sync ? new Date(new Date(pc.sync).getTime() - 3600 * 1000).toISOString() : hranice;
		var VYBER = '&$select=id,subject,conversationId,sentDateTime,from,toRecipients,ccRecipients,body';
		var znamo = {};
		pc.odeslane.forEach(function (m) { znamo[m.id] = 1; });
		var pridej = function (m) {
			if (!m || !m.id || znamo[m.id] || m.sentDateTime < hranice) return;
			var obsah = (m.body && m.body.content) || '';
			znamo[m.id] = 1;
			pc.odeslane.push({
				id: m.id, subject: m.subject, conversationId: m.conversationId, sentDateTime: m.sentDateTime, from: m.from,
				toRecipients: m.toRecipients, ccRecipients: m.ccRecipients, maOdkaz: /sharepoint\.com/i.test(obsah),
				odkaz: (obsah.match(/https:\/\/[^\s<>"\]\)]*sharepoint\.com[^\s<>"\]\)]*/i) || [])[0] || '',
				rozbor: rozborZpravy(obsah)
			});
		};
		var hledej = function (vyrazy) {
			postaVice(vyrazy.map(function (v) { return '/me/mailFolders/sentitems/messages?$search=' + encodeURIComponent('"subject:' + v.replace(/"/g, '') + '"') + VYBER + '&$top=25'; }), text)
				.forEach(function (d) { (d.value || []).forEach(pridej); });
		};
		if (!pc.sync) {
			// první naplnění: místo procházení celé odeslané pošty se najednou vyhledají jen e-maily s čísly aktivních zakázek v předmětu
			hledej(Object.keys(projekty));
		} else {
			var url = '/me/mailFolders/sentitems/messages?$filter=' + encodeURIComponent('sentDateTime ge ' + od) +
				'&$orderby=' + encodeURIComponent('sentDateTime desc') + VYBER + '&$top=50';
			for (var s2 = 0; s2 < 20 && url; s2++) {
				var d = posta('GET', url, undefined, text);
				(d.value || []).forEach(pridej);
				url = d['@odata.nextLink'] || null;
			}
		}
		// úkoly U klienta, k jejichž projektu zatím nemám e-mail: dohledat podle čísla zakázky (u nových projektů) a podle názvu projektu
		var chybi = {};
		Object.keys(ukZ).forEach(function (tid) {
			var info = podleId[ukZ[tid].projektId];
			if (pc.hledano && pc.hledano[info.id]) return;
			var ma = pc.odeslane.some(function (m) { return info.cislo && String(m.subject || '').indexOf(info.cislo) >= 0; });
			if (!ma) chybi[info.id] = info;
		});
		var vyrazy = [];
		Object.keys(chybi).forEach(function (id) { if (chybi[id].cislo) vyrazy.push(chybi[id].cislo); if (chybi[id].nazev.length > 4) vyrazy.push(chybi[id].nazev); });
		if (vyrazy.length) hledej(vyrazy);
		pc.hledano = pc.hledano || {};
		Object.keys(chybi).forEach(function (id) { pc.hledano[id] = Date.now(); });
		// nové zprávy ve sledovaných vláknech (odpovědi klientů i moje připomínky) od poslední kontroly
		if (pc.sync) {
			var url2 = '/me/messages?$filter=' + encodeURIComponent('receivedDateTime ge ' + od) + '&$select=id,conversationId,from,sentDateTime,receivedDateTime,isDraft,webLink&$top=100';
			for (var s3 = 0; s3 < 10 && url2; s3++) {
				var d2 = posta('GET', url2);
				(d2.value || []).forEach(function (m) {
					var v = pc.vlakna[m.conversationId];
					if (!v || m.isDraft || v.some(function (x) { return x.id === m.id; })) return;
					v.push({ id: m.id, from: m.from, d: m.sentDateTime || m.receivedDateTime, webLink: m.webLink });
				});
				url2 = d2['@odata.nextLink'] || null;
			}
		}
		pc.odeslane = pc.odeslane.filter(function (m) { return m.sentDateTime >= hranice; })
			.sort(function (a, b) { return a.sentDateTime < b.sentDateTime ? 1 : -1; });
		var odeslane = pc.odeslane;
		var klic = function (t) { return bezDiakritiky(String(t || '')).toLowerCase(); };
		var maOdkaz = function (m) { return !!m.maOdkaz; };
		// e-mail k projektu: nejnovější odeslaný s číslem zakázky v předmětu (přednost má ten s odkazem na SharePoint), jinak podle názvu projektu
		function emailProjektu(info) {
			var k = odeslane.filter(function (m) { return info.cislo && String(m.subject || '').indexOf(info.cislo) >= 0; });
			if (!k.length && info.nazev.length > 4) { var n = klic(info.nazev); k = odeslane.filter(function (m) { return klic(m.subject).indexOf(n) >= 0; }); }
			return k.filter(maOdkaz)[0] || k[0] || null;
		}
		var nahledy = {}; // conversationId → { m, info, ukoly[] }
		var bezEmailu = [];
		Object.keys(ukZ).forEach(function (tid) {
			var u = ukZ[tid], info = podleId[u.projektId], m = emailProjektu(info);
			if (!m) { bezEmailu.push({ u: u, info: info }); return; }
			var n = nahledy[m.conversationId] || (nahledy[m.conversationId] = { m: m, info: info, ukoly: [] });
			n.ukoly.push({ id: u.id, nazev: u.nazev });
		});
		// náhledy s číslem zakázky a odkazem na SharePoint, i když úkol štítek nemá
		odeslane.forEach(function (m) {
			var c = (String(m.subject || '').match(/\b(\d{4}-\d{2})\b/) || [])[1];
			if (!c || !projekty[c] || !maOdkaz(m) || nahledy[m.conversationId]) return;
			if (Object.keys(nahledy).some(function (x) { return nahledy[x].info.cislo === c; })) return;
			nahledy[m.conversationId] = { m: m, info: projekty[c], ukoly: [] };
		});
		var adr = function (m) { return String((m.from && m.from.emailAddress && m.from.emailAddress.address) || '').toLowerCase(); };
		// vlákna, která ještě nemám v mezipaměti, se načtou všechna najednou
		var nova = Object.keys(nahledy).filter(function (c) { return !pc.vlakna[c]; });
		postaVice(nova.map(function (conv) {
			return '/me/messages?$filter=' + encodeURIComponent("conversationId eq '" + conv.replace(/'/g, "''") + "'") + '&$select=id,from,sentDateTime,receivedDateTime,isDraft,webLink&$top=50';
		})).forEach(function (d, i) {
			if (d.chyba) return;
			pc.vlakna[nova[i]] = (d.value || []).filter(function (m) { return !m.isDraft; })
				.map(function (m) { return { id: m.id, from: m.from, d: m.sentDateTime || m.receivedDateTime, webLink: m.webLink }; });
		});
		var vlakna = [];
		Object.keys(nahledy).forEach(function (conv) {
			var n = nahledy[conv], ja = adr(n.m), info = n.info;
			if (!pc.vlakna[conv]) {
				// vlákno, které ještě nemám v mezipaměti, se načte celé jen jednou
				pc.vlakna[conv] = (posta('GET', '/me/messages?$filter=' + encodeURIComponent("conversationId eq '" + conv.replace(/'/g, "''") + "'") +
					'&$select=id,from,sentDateTime,receivedDateTime,isDraft,webLink&$top=50').value || [])
					.filter(function (m) { return !m.isDraft; })
					.map(function (m) { return { id: m.id, from: m.from, d: m.sentDateTime || m.receivedDateTime, webLink: m.webLink }; });
			}
			var zpravy = pc.vlakna[conv].slice().sort(function (a, b) { return a.d < b.d ? -1 : 1; });
			if (!zpravy.length) return;
			var posledni = zpravy[zpravy.length - 1];
			var odpovedel = adr(posledni) !== ja;
			if (odpovedel && !n.ukoly.length) return; // klient odpověděl a úkol už u klienta není
			var iNahled = zpravy.findIndex(function (m) { return m.id === n.m.id; });
			var posledniCizi = -1;
			zpravy.forEach(function (m, i) { if (adr(m) !== ja) posledniCizi = i; });
			var zaklad = Math.max(iNahled, posledniCizi + 1);
			var pocet = odpovedel ? 0 : (zaklad >= 0 ? Math.max(0, zpravy.length - 1 - zaklad) : 0);
			var rozbor = n.m.rozbor || { pozdrav: '', tykani: false, podpis: '' };
			// odpovídá se na moji poslední zprávu ve vlákně
			var mojePosledni = zpravy.filter(function (m) { return adr(m) === ja; }).pop() || posledni;
			vlakna.push({
				conv: conv, zpravaId: mojePosledni.id, nahledId: n.m.id, predmet: n.m.subject, cislo: info.cislo, projektId: info.id,
				klient: info.klient, nazev: info.nazev, kolo: (String(n.m.subject).match(/\bN\s?(\d+)\b/) || [])[0] || '',
				odeslano: n.m.sentDateTime, posledni: posledni.d, pocet: pocet, odpovedel: odpovedel,
				komu: (n.m.toRecipients || []).map(function (x) { return x.emailAddress; }), kopie: (n.m.ccRecipients || []).map(function (x) { return x.emailAddress; }),
				pozdrav: rozbor.pozdrav, tykani: rozbor.tykani, podpis: rozbor.podpis, odkaz: posledni.webLink || '', ja: ja,
				ukol: n.ukoly[0] || null, ukoly: n.ukoly,
				// odkaz na složku s náhledy z původního e-mailu (klient k němu už má přístup)
				odkazNahled: n.m.odkaz || ''
			});
			vlakna[vlakna.length - 1].odkazText = vlakna[vlakna.length - 1].odkazNahled ? nazevOdkazu(vlakna[vlakna.length - 1].odkazNahled) : '';
		});
		bezEmailu.forEach(function (b) {
			vlakna.push({ conv: 'ukol-' + b.u.id, bezEmailu: true, cislo: b.info.cislo, projektId: b.info.id, klient: b.info.klient, nazev: b.info.nazev,
				ukol: { id: b.u.id, nazev: b.u.nazev }, ukoly: [{ id: b.u.id, nazev: b.u.nazev }], posledni: new Date().toISOString(), pocet: 0, komu: [] });
		});
		// sledovaná vlákna, která už nepotřebuji, z mezipaměti vyhodím
		var potreba = {}; vlakna.forEach(function (v) { potreba[v.conv] = 1; });
		Object.keys(pc.vlakna).forEach(function (c) { if (!potreba[c]) delete pc.vlakna[c]; });
		pc.sync = zacatek;
		zapis(DIR + '/posta.json', JSON.stringify(pc));
		PRIPOMINKY_CACHE = { cas: Date.now(), vlakna: vlakna };
		return pripominkyVystup(vlakna);
	}
	function stavVlakna(v, dni, u, jeDen) {
		return v.bezEmailu ? 'bezemailu' : u.ztlumeno[v.conv] ? 'ztlumeno' : v.odpovedel ? 'odpovedel' : v.pocet >= PRIPOMINKY_MAX ? 'mlci' : (dni >= PRIPOMINKY_DNY && jeDen) ? 'dnes' : 'ceka';
	}
	function pripominkyVystup(vlakna) {
		var u = pripominkyUloziste(), dnes = new Date(), dnesIso = isoDen(dnes);
		var jeDen = dnes.getDay() === 2 || dnes.getDay() === 4;
		return vlakna.map(function (v) {
			var dni = Math.floor((dnes - new Date(v.posledni)) / 86400000);
			var mozno = new Date(new Date(v.posledni).getTime() + PRIPOMINKY_DNY * 86400000);
			var termin = dalsiUtCt(mozno < dnes ? dnes : mozno);
			var stav = stavVlakna(v, dni, u, jeDen);
			var o = JSON.parse(JSON.stringify(v));
			o.dni = dni; o.stav = stav; o.termin = isoDen(termin); o.dnesJe = dnesIso;
			o.text = v.bezEmailu ? '' : textPripominky(o);
			return o;
		}).sort(function (a, b) { return a.posledni < b.posledni ? -1 : 1; });
	}
	function escHtml(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
	function textNaHtml(t, odkaz, odkazText) {
		var hotovo = false;
		return String(t).split('\n').map(function (r) {
			var h = escHtml(r);
			if (odkaz && odkazText && !hotovo && h.indexOf(escHtml(odkazText)) >= 0) {
				hotovo = true;
				return h.replace(escHtml(odkazText), '<a href="' + escHtml(odkaz) + '">' + escHtml(odkazText) + '</a>');
			}
			return h.replace(/(https?:\/\/[^\s<>"]+)/g, '<a href="$1">$1</a>');
		}).join('<br>');
	}
	var STYL_OUTLOOK = 'font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11pt;color:#000000';
	// podpis z Nastavení: obrázky uložené jako data: se posílají jako vložené přílohy (cid:), aby se zobrazily ve všech poštovních programech
	function podpisDoZpravy() {
		var prilohy = [], i = 0;
		var html = String(N.podpisHtml || '').replace(/src=(["'])data:([^;]+);base64,([^"']+)\1/g, function (m, uv, typ, data) {
			i++; var cid = 'eyeshub-podpis-' + i;
			prilohy.push({ '@odata.type': '#microsoft.graph.fileAttachment', name: cid + '.' + (typ.split('/')[1] || 'png').replace('jpeg', 'jpg'), contentType: typ, contentBytes: data, isInline: true, contentId: cid });
			return 'src=' + uv + 'cid:' + cid + uv;
		});
		return { html: html, prilohy: prilohy };
	}
	function pripominkaOdeslat(zpravaId, text, komu, kopie, rovnou, odkaz, odkazText) {
		var draft = posta('POST', '/me/messages/' + zpravaId + '/createReplyAll', {});
		var podpis = N.podpisHtml ? podpisDoZpravy() : { html: '', prilohy: [] };
		var obsah = '<div style="' + STYL_OUTLOOK + '">' + textNaHtml(text, odkaz, odkazText) + '</div>' + (podpis.html ? '<div style="' + STYL_OUTLOOK + '"><br></div><div style="' + STYL_OUTLOOK + '">' + podpis.html + '</div>' : '') +
			'<div style="' + STYL_OUTLOOK + '"><br></div>' + ((draft.body && draft.body.content) || '');
		posta('PATCH', '/me/messages/' + draft.id, {
			toRecipients: (komu || []).map(function (a) { return { emailAddress: a }; }),
			ccRecipients: (kopie || []).map(function (a) { return { emailAddress: a }; }),
			body: { contentType: 'HTML', content: obsah }
		});
		podpis.prilohy.forEach(function (a) { posta('POST', '/me/messages/' + draft.id + '/attachments', a); });
		if (rovnou) posta('POST', '/me/messages/' + draft.id + '/send', {});
		PRIPOMINKY_CACHE = null;
		return { odeslano: !!rovnou, odkaz: draft.webLink || '' };
	}
	// zkušební připomínka: stejná zpráva (text + podpis) jako nový e-mail jen na moji adresu
	function pripominkaTest(text, predmet, adresa, odkaz, odkazText) {
		if (!adresa) throw new Error('Nevím, na jakou adresu zkoušku poslat.');
		var podpis = N.podpisHtml ? podpisDoZpravy() : { html: '', prilohy: [] };
		var obsah = '<div style="' + STYL_OUTLOOK + '">' + textNaHtml(text, odkaz, odkazText) + '</div>' + (podpis.html ? '<div style="' + STYL_OUTLOOK + '"><br></div><div style="' + STYL_OUTLOOK + '">' + podpis.html + '</div>' : '');
		posta('POST', '/me/sendMail', {
			message: {
				subject: 'Zkouška připomínky – Re: ' + predmet,
				body: { contentType: 'HTML', content: obsah },
				toRecipients: [{ emailAddress: { address: adresa } }],
				attachments: podpis.prilohy
			},
			saveToSentItems: false
		});
		return { adresa: adresa };
	}
	// podpis: načtení z posledního odeslaného e-mailu (HTML + vložené obrázky jako data:), uložení do nastavení
	function podpisZPosty() {
		var d = posta('GET', '/me/mailFolders/sentitems/messages?$top=10&$orderby=' + encodeURIComponent('sentDateTime desc') + '&$select=id,subject,body,hasAttachments');
		var zpravy = (d.value || []).filter(function (m) { return m.body && /signature/i.test(m.body.content || ''); });
		var m = zpravy[0] || (d.value || [])[0];
		if (!m) throw new Error('V odeslané poště jsem nenašel žádný e-mail.');
		var obrazky = {};
		if (m.hasAttachments || /cid:/i.test(m.body.content)) {
			try {
				(posta('GET', '/me/messages/' + m.id + '/attachments').value || []).forEach(function (a) {
					if (a.isInline && a.contentId && a.contentBytes) obrazky[a.contentId] = 'data:' + (a.contentType || 'image/png') + ';base64,' + a.contentBytes;
				});
			} catch (e) { log('podpis přílohy: ' + e.message); }
		}
		return { html: m.body.content, obrazky: obrazky, predmet: m.subject };
	}
	function pripominkaZtlumit(conv, ano) {
		var u = pripominkyUloziste(); u.ztlumeno = u.ztlumeno || {}; u.notifikovano = u.notifikovano || {};
		if (ano) u.ztlumeno[conv] = new Date().toISOString(); else delete u.ztlumeno[conv];
		pripominkyUloz(u);
		// nový stav vlákna se spočítá hned (bez procházení pošty) a opraví se i uložená mezipaměť sekce
		var dnes = new Date(), jeDen = dnes.getDay() === 2 || dnes.getDay() === 4, novy = null;
		var c = ctiPamet('pripominky', {});
		if (c && c.data && c.data.forEach) {
			c.data.forEach(function (v) {
				if (v.conv !== conv) return;
				v.stav = stavVlakna(v, Math.floor((dnes - new Date(v.posledni)) / 86400000), u, jeDen);
				novy = v.stav;
			});
			if (novy) ulozPamet('pripominky', {}, c.data);
		}
		if (!novy) novy = ano ? 'ztlumeno' : null;
		return { stav: novy };
	}
	// notifikace: v úterý a ve čtvrtek upozorní na náhledy, kterým je čas připomenout (každé vlákno jednou za den)
	function kontrolaPripominek(n) {
		if (!N.ms || !N.ms.client || !klicCti('microsoft')) return 0;
		var seznam = pripominky(false), u = pripominkyUloziste(), nove = 0, dnes = isoDen(new Date());
		seznam.forEach(function (v) {
			if (v.stav !== 'dnes' || u.notifikovano[v.conv] === dnes) return;
			u.notifikovano[v.conv] = dnes;
			n.polozky.unshift({ id: 'r:' + v.conv.slice(-12) + ':' + Date.now(), typ: 'pripominka', nazev: v.klient + ' – ' + v.nazev, dni: v.dni, pocet: v.pocet, cas: new Date().toISOString(), precteno: false });
			nove++;
		});
		if (nove) pripominkyUloz(u);
		return nove;
	}


	// dokončené projekty Grafiky s natrackovanou prací – podklad pro návrh budgetu u nového projektu
	function historieProjektu() {
		try {
			return projektyFreeloCache(false).filter(function (p) { return !p.aktivni && p.naklad > 0; }).map(function (p) {
				var c = String(p.name).split(' / ');
				return { n: c.length > 1 ? c[1].trim() : p.name, k: c.length > 1 ? c[0].trim() : '', min: p.min || 0, kc: Math.round(p.naklad), b: p.budget || null, d: String(p.date_add || '').slice(0, 10) };
			});
		} catch (e) { log('historie projektů: ' + e.message); return []; }
	}


	// náklady (přijaté faktury) z Fakturoidu – mezipaměť naklady.json, poprvé za poslední 2 roky, pak jen změny
	function nakladyCache() {
		var cesta = DIR + '/naklady.json', c = null;
		try { c = JSON.parse(cti(cesta) || 'null'); } catch (e) { }
		var od = (new Date().getFullYear() - 1) + '-01-01';
		if (c && c.cas && c.od === od && Date.now() - c.cas < 15 * 60 * 1000) return c.naklady;
		var mapa = {}, dotaz;
		if (c && c.sync && c.od === od) { c.naklady.forEach(function (f) { mapa[f.id] = f; }); dotaz = 'updated_since=' + encodeURIComponent(c.sync); }
		else dotaz = 'since=' + encodeURIComponent(od + 'T00:00:00+01:00');
		var sync = new Date().toISOString();
		for (var p = 1; p <= 100; p++) {
			var d = fakturoid('/accounts/' + N.fakturoid.slug + '/expenses.json?' + dotaz + '&page=' + p) || [];
			d.forEach(function (f) {
				var cislo = function (x) { var n = parseFloat(x); return isNaN(n) ? 0 : n; };
				mapa[f.id] = {
					id: f.id, c: f.original_number || f.number || '', dod: f.supplier_name || '', s: f.subject_id,
					d: f.issued_on, duzp: f.taxable_fulfillment_due || '', st: f.status,
					z: cislo(f.native_subtotal != null ? f.native_subtotal : f.subtotal), t: cislo(f.native_total != null ? f.native_total : f.total)
				};
			});
			if (d.length < 40) break;
		}
		var naklady = Object.keys(mapa).map(function (i) { return mapa[i]; });
		zapis(cesta, JSON.stringify({ cas: Date.now(), sync: sync, od: od, naklady: naklady }));
		return naklady;
	}
	// k jakému měsíci faktura za práci patří: podle DUZP, jinak podle data vystavení – faktura vystavená do 10. dne patří k předchozímu měsíci
	function mesicNakladu(f) {
		if (f.duzp) return f.duzp.slice(0, 7);
		var d = new Date(f.d + 'T00:00:00');
		if (d.getDate() <= 10) d = new Date(d.getFullYear(), d.getMonth() - 1, 1);
		return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
	}

	/* ── Tým: měsíční karta člověka ── */
	function pracovniDny(od, doD) {
		var n = 0, d = new Date(od + 'T00:00:00'), k = new Date(doD + 'T00:00:00');
		for (; d <= k; d.setDate(d.getDate() + 1)) if (d.getDay() > 0 && d.getDay() < 6) n++;
		return n;
	}
	// u projektů s budgetem, které jsou přes budget: podíl každého záznamu, který se ještě vešel do budgetu (0–1).
	// Záznamy projektu se seřadí od nejstaršího a sčítá se jejich cena; výsledek se drží v mezipaměti, dokud se
	// u projektu nezmění natrackovaná částka nebo budget.
	function podilyNadBudgetem(zaznamy, projektyInfo) {
		var cesta = DIR + '/budget-hranice.json', mp = {};
		try { mp = JSON.parse(cti(cesta) || '{}') || {}; } catch (e) { mp = {}; }
		var vysl = {}, zmena = false, videno = {};
		zaznamy.forEach(function (z) {
			var pid = z.project && z.project.id, info = projektyInfo[pid];
			if (!pid || videno[pid] || !info || !info.budget || !(info.naklad > info.budget)) return;
			videno[pid] = 1;
			var klic = Math.round(info.naklad) + '/' + Math.round(info.budget);
			if (!mp[pid] || mp[pid].k !== klic) {
				try {
					var vse = zaznamyProjektu(pid).sort(function (a, b) { var x = String(a.date_reported), y = String(b.date_reported); return x < y ? -1 : x > y ? 1 : (a.id || 0) - (b.id || 0); });
					var suma = 0, mapa = {};
					vse.forEach(function (x) {
						var c = castka(x.cost) || 0;
						if (c <= 0) return;
						if (suma >= info.budget) mapa[x.id] = 0;
						else if (suma + c > info.budget) mapa[x.id] = Math.round((info.budget - suma) / c * 1000) / 1000;
						suma += c;
					});
					mp[pid] = { k: klic, m: mapa }; zmena = true;
				} catch (e) { log('budget projektu ' + pid + ': ' + e.message); return; }
			}
			var m = mp[pid].m; Object.keys(m).forEach(function (id) { vysl[id] = m[id]; });
		});
		if (zmena) zapis(cesta, JSON.stringify(mp));
		return vysl;
	}
	var NAZEV_POZNAMKY_ZADANI = 'Zadání a informace k projektu';
	// číslo poznámky v projektu podle názvu – Freelo ji při založení ze šablony zkopíruje s novým číslem
	function poznamkaProjektu(pid, nazev) {
		var cesty = ['/project/' + pid + '/notes', '/all-docs-and-files?projects_ids[]=' + pid, '/project/' + pid + '/docs-and-files'];
		var stejne = function (x) { return String(x || '').trim().toLowerCase() === nazev.toLowerCase(); };
		for (var i = 0; i < cesty.length; i++) {
			var data;
			try { data = freelo('GET', cesty[i]); } catch (e) { log('poznámky ' + cesty[i] + ': ' + e.message); continue; }
			var nalez = null;
			(function hledej(o, hloubka) {
				if (nalez || !o || typeof o !== 'object' || hloubka > 6) return;
				if (!Array.isArray(o) && stejne(o.name || o.title) && (o.id || o.uuid)) { nalez = o; return; }
				Object.keys(o).forEach(function (k) { hledej(o[k], hloubka + 1); });
			})(data, 0);
			if (!nalez) continue;
			var id = nalez.id && /^\d+$/.test(String(nalez.id)) ? nalez.id : null;
			if (!id && nalez.uuid) { try { var n = freelo('GET', '/note/' + nalez.uuid); id = n && n.id; } catch (e) { log('poznámka ' + nalez.uuid + ': ' + e.message); } }
			if (id) return id;
		}
		return null;
	}
	function odkazNaZadani(pid) {
		var idPozn = poznamkaProjektu(pid, NAZEV_POZNAMKY_ZADANI);
		if (!idPozn) throw new Error('v projektu jsem nenašel poznámku „' + NAZEV_POZNAMKY_ZADANI + '“');
		var url = 'https://app.freelo.io/note/' + idPozn;
		var detail = freelo('GET', '/project/' + pid);
		var plan = (detail.tasklists || []).filter(function (t) { return /^pl[aá]n projektu/i.test(String(t.name).trim()); })[0];
		if (!plan) throw new Error('to-do list „Plán projektu“ v projektu není');
		var ukoly = freelo('GET', '/all-tasks?projects_ids[]=' + pid + '&tasklists_ids[]=' + plan.id + '&p=0');
		ukoly = (ukoly && ukoly.data && ukoly.data.tasks) || (ukoly && ukoly.tasks) || [];
		ukoly = ukoly.filter(function (u) { var tl = u.tasklist && u.tasklist.id; return !u.parent_task_id && (!tl || tl === plan.id); });
		for (var i = 0; i < ukoly.length; i++) {
			var popis;
			try { popis = freelo('GET', '/task/' + ukoly[i].id + '/description'); } catch (e) { continue; }
			var obsah = String((popis && popis.content) || '');
			var m = /Zadání projektu:/i.exec(obsah);
			if (!m) continue;
			if (obsah.indexOf(url) >= 0) return 'odkaz na zadání už v úkolu je';
			var odkaz = ' <a href="' + url + '">' + NAZEV_POZNAMKY_ZADANI + '</a>';
			var novy = obsah.slice(0, m.index + m[0].length) + odkaz + obsah.slice(m.index + m[0].length);
			try { freelo('POST', '/task/' + ukoly[i].id + '/description', { content: novy }); }
			catch (e) {
				if (!popis.id) throw e;
				freelo('POST', '/comment/' + popis.id, { content: novy });
			}
			log('odkaz na zadání (poznámka ' + idPozn + ') vložen do úkolu ' + ukoly[i].id);
			return 'odkaz na zadání v úkolu „' + (ukoly[i].name || 'Úkol') + '“';
		}
		throw new Error('v „' + plan.name + '“ jsem nenašel úkol s textem „Zadání projektu:“');
	}
	function tymMesic(rok, mesic) {
		var ted = new Date();
		rok = rok || ted.getFullYear(); mesic = mesic === undefined || mesic === null ? ted.getMonth() : mesic;
		var od = isoDen(new Date(rok, mesic, 1)), konec = isoDen(new Date(rok, mesic + 1, 0)), dnes = isoDen(ted);
		var doD = konec < dnes ? konec : dnes;
		var ja = mojeId(), ids = [ja].concat(TYM_DASHBOARD.filter(function (i) { return i !== ja; }));
		var projektyInfo = {};
		try { projektyFreeloCache(false).forEach(function (p) { projektyInfo[p.id] = p; }); } catch (e) { }
		var lide = {};
		ids.forEach(function (i) { lide[i] = { id: i, jmeno: '', celkem: 0, fakt: 0, pres: 0, nefakt: 0, hodnota: 0, hodnotaPres: 0, bezPoznamky: 0, bezPozn: [], dny: {}, dnyKat: {}, projekty: {} }; });
		var zaznamy = od <= dnes ? zaznamyTymu(ids, od, doD) : [];
		// fakturovatelné = záznam s cenou (člověk má v projektu hodinovku) v rámci budgetu projektu;
		// u projektů přes budget se podle pořadí všech záznamů projektu určí, co už je nad budgetem
		var podil = podilyNadBudgetem(zaznamy, projektyInfo);
		zaznamy.forEach(function (z) {
			var w = z.worker || z.author || {}, c = lide[w.id];
			if (!c) return;
			var den = isoDen(new Date(z.date_reported));
			if (den < od || den > doD) return;
			if (!c.jmeno) c.jmeno = w.fullname || '';
			var min = z.minutes || 0, p = z.project || {}, stitky = (p.labels || []).map(function (l) { return typeof l === 'string' ? l : l.name; });
			var cena = castka(z.cost) || 0, f = cena > 0 ? (podil[z.id] !== undefined ? podil[z.id] : 1) : 0;
			var mF = cena > 0 ? min * f : 0, mP = cena > 0 ? min - mF : 0, mN = cena > 0 ? 0 : min;
			c.celkem += min; c.dny[den] = (c.dny[den] || 0) + min;
			c.fakt += mF; c.pres += mP; c.nefakt += mN; c.hodnota += cena * f; c.hodnotaPres += cena * (1 - f);
			var dk = c.dnyKat[den] || (c.dnyKat[den] = { f: 0, p: 0, n: 0 });
			dk.f += mF; dk.p += mP; dk.n += mN;
			if (!String(z.note || '').trim()) {
				c.bezPoznamky++;
				var cp = String(p.name || '').split(' / ');
				c.bezPozn.push({ id: z.id, od: z.date_reported, min: min, ukol: (z.task && z.task.name) || '', ukolId: (z.task && z.task.id) || 0,
					projekt: cp.length > 1 ? cp[1] : (p.name || ''), klient: cp.length > 1 ? cp[0] : '', projektId: p.id || 0 });
			}
			var pr = c.projekty[p.id] || (c.projekty[p.id] = { id: p.id, name: p.name || '', min: 0, fakt: 0, pres: 0, nefakt: 0, grafika: stitky.indexOf(STITEK_PROJEKTU) >= 0 });
			pr.min += min; pr.fakt += mF; pr.pres += mP; pr.nefakt += mN;
		});
		var prac = pracovniDny(od, doD), seznamDnu = [];
		for (var d = new Date(od + 'T00:00:00'); isoDen(d) <= doD; d.setDate(d.getDate() + 1)) if (d.getDay() > 0 && d.getDay() < 6) seznamDnu.push(isoDen(d));
		if (TYM_CACHE) TYM_CACHE.forEach(function (t) { if (lide[t.id] && !lide[t.id].jmeno) lide[t.id].jmeno = t.jmeno; });
		Object.keys(JMENA_TYMU).forEach(function (i) { if (lide[i] && !lide[i].jmeno) lide[i].jmeno = JMENA_TYMU[i]; });
		if (lide[ja] && !lide[ja].jmeno) lide[ja].jmeno = N.jmeno || 'Já';
		// náklady na lidi z Fakturoidu (přijaté faktury, dodavatel = jméno člověka) a sazba pro hodnotu fakturovatelné práce
		var naklady = [], chybaNakladu = '', klicMesice = od.slice(0, 7);
		if (N.fakturoid && N.fakturoid.slug) { try { naklady = nakladyCache(); } catch (e) { chybaNakladu = e.message; } }
		var sazbaMin = 0;
		try {
			var sumM = 0, sumK = 0;
			projektyFreeloCache(false).forEach(function (p) { if (p.min > 0 && p.naklad > 0) { sumM += p.min; sumK += p.naklad; } });
			sazbaMin = sumM ? sumK / sumM : 0;
		} catch (e) { }
		var jmenoKlic = function (t) { return bezDiakritiky(String(t || '')).toLowerCase().replace(/[^a-z]+/g, ' ').trim(); };
		// stejný člověk může být ve Freelu a ve Fakturoidu pod jinou podobou jména (Vašek × Václav, Ondra × Ondřej…)
		var PREZDIVKY = { vasek: 'vaclav', vasa: 'vaclav', ondra: 'ondrej', luky: 'lukas', lukasek: 'lukas', marek: 'marek', honza: 'jan', pepa: 'josef', tom: 'tomas', kuba: 'jakub' };
		var stejnyClovek = function (a, b) {
			var x = jmenoKlic(a).split(' '), y = jmenoKlic(b).split(' ');
			if (!x[0] || !y[0] || x.length < 2 || y.length < 2) return jmenoKlic(a) === jmenoKlic(b);
			if (x[x.length - 1] !== y[y.length - 1]) return false;
			var k = function (j) { return PREZDIVKY[j] || j; };
			return k(x[0]) === k(y[0]);
		};
		return {
			rok: rok, mesic: mesic, od: od, do: doD, pracovnichDnu: prac, sazba: Math.round(sazbaMin * 60), chybaNakladu: chybaNakladu, pracovniDny: seznamDnu,
			dodavatele: naklady.map(function (f) { return f.dod; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 40),
			lide: ids.map(function (i) {
				var c = lide[i];
				var projekty = Object.keys(c.projekty).map(function (k) {
					var p = c.projekty[k], info = projektyInfo[k] || {}, cast = String(p.name).split(' / ');
					return { id: p.id, nazev: cast.length > 1 ? cast[1] : p.name, klient: cast.length > 1 ? cast[0] : '', min: p.min, grafika: p.grafika,
						fakt: Math.round(p.fakt), pres: Math.round(p.pres), nefakt: Math.round(p.nefakt),
						aktivni: info.aktivni !== false, budget: info.budget || null, cerpani: info.budget ? Math.round((info.naklad || 0) / info.budget * 100) : null };
				}).sort(function (a, b) { return b.min - a.min; });
				var jk = jmenoKlic(c.jmeno);
				var jehoFaktury = jk ? naklady.filter(function (f) { return f.st !== 'cancelled' && stejnyClovek(f.dod, c.jmeno); }) : [];
				var faktury = jehoFaktury.filter(function (f) { return mesicNakladu(f) === klicMesice; });
				var posledni = jehoFaktury.slice().sort(function (a, b) { return a.d < b.d ? 1 : -1; })[0];
				var vyplata = faktury.reduce(function (a, f) { return a + f.z; }, 0);
				return {
					vyplata: Math.round(vyplata), faktury: faktury.map(function (f) { return { c: f.c, d: f.d, z: Math.round(f.z) }; }),
					maFaktury: jehoFaktury.length > 0, posledniFaktura: posledni ? { c: posledni.c, d: posledni.d, z: Math.round(posledni.z), mesic: mesicNakladu(posledni) } : null,
					dny: c.dny, dnyKat: c.dnyKat,
					hodnotaFakt: Math.round(c.hodnota), hodnotaPres: Math.round(c.hodnotaPres),
					id: i, jmeno: c.jmeno, ja: i === ja, avatar: avatarUrl(c.jmeno), celkem: c.celkem, fakt: Math.round(c.fakt), pres: Math.round(c.pres), nefakt: Math.round(c.nefakt),
					bezPoznamky: c.bezPoznamky, bezPozn: c.bezPozn.sort(function (a, b) { return a.od < b.od ? -1 : 1; }), dnySTrackem: Object.keys(c.dny).length,
					dnyBez: seznamDnu.filter(function (den) { return !c.dny[den]; }),
					projekty: projekty,
					pretazene: projekty.filter(function (p) { return p.grafika && p.cerpani !== null && p.cerpani > 100; }),
					dokoncene: projekty.filter(function (p) { return p.grafika && !p.aktivni; }).length
				};
			})
		};
	}

	/* ── Fakturace: forecast z aktivních projektů Grafiky ── */
	function forecast() {
		var projekty = freeloStrankovane('/all-projects?tags[]=' + encodeURIComponent(STITEK_PROJEKTU), 'projects').filter(function (p) {
			var st = p.state && (p.state.state || p.state);
			return st === 'active';
		});
		// otevřené úkoly (mimo checklist a fakturaci) – projekt bez nich je připravený k fakturaci
		var otevrene = {}, ids = projekty.map(function (p) { return p.id; }), davky = [];
		for (var i = 0; i < ids.length; i += 20) davky.push(ids.slice(i, i + 20).map(function (x) { return 'projects_ids[]=' + x; }).join('&'));
		var prihlaseni = N.freeloEmail + ':' + klicCti('freelo');
		var zpracuj = function (dt) {
			((dt && dt.data && dt.data.tasks) || []).forEach(function (t) {
				if (ukolDokonceny(t) || t.parent_task_id) return;
				if (/checklist|fakturac/i.test((t.tasklist && t.tasklist.name) || '')) return;
				var pid = (t.project && t.project.id) || t.project_id;
				otevrene[pid] = (otevrene[pid] || 0) + 1;
			});
		};
		httpVice(davky.map(function (q) { return { url: FREELO + '/all-tasks?' + q + '&p=0', user: prihlaseni }; })).forEach(function (x, di) {
			zpracuj(x.data);
			var dt = x.data || {}, na = dt.per_page || 100, celkem = dt.total || 0;
			for (var st = 1; st * na < celkem && st < 10; st++) zpracuj(freelo('GET', '/all-tasks?' + davky[di] + '&p=' + st));
		});
		var seznam = projekty.map(function (p) {
			var c = String(p.name || '').split(' / '), budget = castka(p.budget), naklad = castka(p.real_cost) || 0;
			var maB = budget !== null && budget > 0;
			return {
				id: p.id, nazev: c.length > 1 ? c[1].trim() : p.name, klient: c.length > 1 ? c[0].trim() : '', cislo: c.length > 2 ? c[c.length - 1].trim() : '',
				naklad: Math.round(naklad), budget: maB ? budget : null, min: p.real_minutes_spent || 0,
				ocekavano: Math.round(maB ? Math.max(budget, naklad) : naklad),
				otevrene: otevrene[p.id] || 0, pripraveno: !otevrene[p.id] && naklad > 0, zmena: p.date_edited_at || p.date_add
			};
		});
		return { projekty: seznam };
	}

	// hlídání trackování: jednou denně (všední den po 9:00) upozorní, kdo včera nic nenatrackoval a kdo má záznamy bez poznámky
	function kontrolaTrackovani(n) {
		var ted = new Date(), dnes = isoDen(ted);
		if (ted.getDay() === 0 || ted.getDay() === 6 || ted.getHours() < 9 || n.trackDen === dnes) return 0;
		var vcera = new Date(ted); do { vcera.setDate(vcera.getDate() - 1); } while (vcera.getDay() === 0 || vcera.getDay() === 6);
		var den = isoDen(vcera), od = isoDen(new Date(ted.getFullYear(), ted.getMonth(), ted.getDate() - 7));
		var ja = mojeId(), ids = [ja].concat(TYM_DASHBOARD.filter(function (i) { return i !== ja; }));
		var lide = {};
		ids.forEach(function (i) { lide[i] = { jmeno: '', vcera: 0, bez: 0 }; });
		zaznamyTymu(ids, od, den).forEach(function (z) {
			var w = z.worker || z.author || {}, c = lide[w.id]; if (!c) return;
			if (!c.jmeno) c.jmeno = w.fullname || '';
			var d = isoDen(new Date(z.date_reported));
			if (d === den) c.vcera += z.minutes || 0;
			if (d >= od && d <= den && !String(z.note || '').trim()) c.bez++;
		});
		if (TYM_CACHE) TYM_CACHE.forEach(function (t) { if (lide[t.id] && !lide[t.id].jmeno) lide[t.id].jmeno = t.jmeno; });
		Object.keys(JMENA_TYMU).forEach(function (i) { if (lide[i] && !lide[i].jmeno) lide[i].jmeno = JMENA_TYMU[i]; });
		var nove = 0, cas = ted.toISOString();
		ids.forEach(function (i) {
			var c = lide[i], jm = i === ja ? 'Ty' : String(c.jmeno || '?').split(' ')[0];
			if (!c.vcera) { n.polozky.unshift({ id: 't0:' + i + ':' + Date.now(), typ: 'track', nazev: jm + (i === ja ? ' jsi ' : ' ') + (/^[sč]/.test(DNY_CZ[vcera.getDay()]) ? 've ' : 'v ') + DNY_CZ[vcera.getDay()] + ' ' + vcera.getDate() + '. ' + (vcera.getMonth() + 1) + '. nic nenatrackoval', cas: cas, precteno: false }); nove++; }
			if (c.bez) { n.polozky.unshift({ id: 't1:' + i + ':' + Date.now(), typ: 'track', nazev: jm + (i === ja ? ' máš ' : ' má ') + c.bez + ' ' + (c.bez === 1 ? 'záznam' : c.bez < 5 ? 'záznamy' : 'záznamů') + ' bez poznámky za poslední týden', cas: cas, precteno: false }); nove++; }
		});
		n.trackDen = dnes;
		return nove;
	}
	var DNY_CZ = ['neděli', 'pondělí', 'úterý', 'středu', 'čtvrtek', 'pátek', 'sobotu'];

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
			lokalCil: N.lokalCil || VYCHOZI_LOKAL_CIL, lokalVzor: N.lokalVzor || VYCHOZI_LOKAL_VZOR, nasCil: N.nasCil || VYCHOZI_NAS_CIL,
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
			if (tenant !== N.ms.tenant || client !== N.ms.client) { msToken = null; msTokeny = {}; }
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
			var n2 = String(d.nas || '').trim().replace(/\/+$/, '');
			try { sh('test -d ' + q(c2)); } catch (e) { throw new Error('Složka neexistuje: ' + c2); }
			if (v2) { try { sh('test -d ' + q(v2)); } catch (e) { throw new Error('Vzorová složka neexistuje: ' + v2); } }
			N.lokalCil = c2; N.lokalVzor = v2; N.nasCil = n2 || VYCHOZI_NAS_CIL; ulozNastaveni();
			return 'Uloženo. Projekty se budou zakládat v ' + c2 + (v2 ? ' podle vzoru' : ' jako prázdné složky') + '; NAS: ' + N.nasCil + (nasDostupny() ? ' (připojený).' : ' (teď nepřipojený).');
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
	// Veřejný klíč pro ověření podpisu aktualizací (ECDSA P-256). Soukromý klíč je jen na Markově Macu.
	var PODPIS_KLIC = "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdhXzb3qoqB7l3q6Mfdb6qE71cDkY\ne8KzbxDOVsKN3atpjDP9BtqpcwQAeqBb8Xx4waIT6IrP4kTmEXzu4ZkcNg==\n-----END PUBLIC KEY-----\n";
	function overPodpis(m) {
		if (!m.podpis) throw new Error('Aktualizace není podepsaná – z bezpečnostních důvodů ji neinstaluji.');
		var t = DIR + '/podpis-' + Date.now();
		try {
			zapis(t + '.pub', PODPIS_KLIC);
			zapis(t + '.txt', 'eyes-hub\n' + m.verze + '\n' + m.sha256 + '\n');
			sh('/usr/bin/printf %s ' + q(m.podpis) + ' | /usr/bin/base64 -D > ' + q(t + '.sig'));
			var v = sh('/usr/bin/openssl dgst -sha256 -verify ' + q(t + '.pub') + ' -signature ' + q(t + '.sig') + ' ' + q(t + '.txt') + ' 2>&1 || true');
			if (v.indexOf('Verified OK') < 0) throw new Error('Podpis aktualizace nesouhlasí – z bezpečnostních důvodů ji neinstaluji.');
		} finally { try { sh('rm -f ' + q(t) + '.*'); } catch (e) { } }
	}
	function aktualizovat() {
		var m = JSON.parse(cti(DIR + '/manifest.novy.json'));
		if (!m.sha256) throw new Error('Aktualizace nemá kontrolní součet – neinstaluji ji.');
		if (PODPIS_KLIC) overPodpis(m);
		ghStahni(m.soubor, DIR + '/hub.novy.js');
		var h = sh('/usr/bin/shasum -a 256 ' + q(DIR + '/hub.novy.js')).split(' ')[0];
		if (h !== m.sha256) throw new Error('Stažená aktualizace nesouhlasí s kontrolním součtem. Zkus to za chvíli znovu.');
		sh('mv -f ' + q(DIR + '/hub.novy.js') + ' ' + q(DIR + '/hub.js') + ' && cp -f ' + q(DIR + '/manifest.novy.json') + ' ' + q(DIR + '/manifest.json'));
		return m.verze;
	}

	function obsluhaAplikace(akce, d, stav) {
		if (akce === 'pamet') return ctiPamet(String(d.akce || ''), d.data || {});
		if (akce === 'prehled') return prehled(!!d.obnovit);
		if (akce === 'poptavky') return poptavky(d.strana || 0);
		if (akce === 'klienti') return klienti(!!d.obnovit);
		if (akce === 'palubovka') return palubovka(!!d.archiv);
		if (akce === 'prehledPoptavky') return poptavkyStatistika();
		if (akce === 'pripominky') return pripominky(!!d.obnovit);
		if (akce === 'pripominkaOdeslat') return pripominkaOdeslat(d.zpravaId, String(d.text || ''), d.komu, d.kopie, !!d.rovnou, d.odkaz, d.odkazText);
		if (akce === 'pripominkaZtlumit') return pripominkaZtlumit(d.conv, !!d.ano);
		if (akce === 'podpisZPosty') return podpisZPosty();
		if (akce === 'pripominkaTest') return pripominkaTest(String(d.text || ''), String(d.predmet || ''), d.adresa, d.odkaz, d.odkazText);
		if (akce === 'podpisNacti') return { html: N.podpisHtml || '' };
		if (akce === 'podpisUloz') { N.podpisHtml = String(d.html || ''); ulozNastaveni(); PRIPOMINKY_CACHE = null; return true; }
		if (akce === 'prehledTym') return tymCas();
		if (akce === 'tymMesic') return tymMesic(d.rok, d.mesic);
		if (akce === 'forecast') return forecast();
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
			return { verze: verze(), email: N.freeloEmail || '', jmeno: jmeno, avatar: avatarUrl(jmeno), chybi: chybi(), msPrihlasen: msPrihlasen(), tema: N.tema || 'auto', menuSbalene: !!N.menuSbalene, spoustecPrestaven: SPOUSTEC_PRESTAVEN };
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
			msToken = null; msTokeny = {}; return true;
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

	var IKONA_PNG = /*B64:ikona-512.png*/ null;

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

	/* ── Přestavba spouštěče ──
	   Starý spouštěč (applet, který čeká, dokud okno běží) drží systémové požadavky ve frontě – Ukončit z Docku
	   a klik na ikonu nefungují. Nový spouštěč je „stále běžící“ applet; aplikace si ho sama přeloží a vymění
	   (starý se zálohuje do DIR/zaloha-spoustece.app, při chybě se vrátí). Projeví se po dalším spuštění. */
	var SPOUSTEC_JS = /*TXT:launcher.js*/ null;
	var SPOUSTEC_PRESTAVEN = false;
	function prestavSpoustec() {
		if (ctx.stayOpen || ctx.worker || !SPOUSTEC_JS) return false;
		var appCesta = $.NSBundle.mainBundle.bundlePath.js;
		if (!/\.app$/.test(appCesta)) return false;
		try { sh('test -f ' + q(appCesta + '/Contents/Resources/Scripts/main.scpt')); } catch (e) { log('spouštěč: není applet (' + appCesta + ')'); return false; }
		var znacka = DIR + '/spoustec-pokusy.txt', pokusy = parseInt(cti(znacka) || '0', 10) || 0;
		if (pokusy >= 3) return false;
		zapis(znacka, String(pokusy + 1));
		var tmp = String(sh('/usr/bin/mktemp -d')).trim(), nova = tmp + '/' + appCesta.split('/').pop(), zaloha = DIR + '/zaloha-spoustece.app';
		try {
			zapis(tmp + '/launcher.js', SPOUSTEC_JS);
			sh('/usr/bin/osacompile -l JavaScript -s -o ' + q(nova) + ' ' + q(tmp + '/launcher.js'));
			try { sh('cp -f ' + q(appCesta + '/Contents/Resources/applet.icns') + ' ' + q(nova + '/Contents/Resources/applet.icns')); } catch (e) { }
			sh('rm -rf ' + q(zaloha) + ' && mv ' + q(appCesta) + ' ' + q(zaloha));
			try { sh('mv ' + q(nova) + ' ' + q(appCesta) + ' && touch ' + q(appCesta)); }
			catch (e) { sh('rm -rf ' + q(appCesta) + '; mv ' + q(zaloha) + ' ' + q(appCesta)); throw e; }
			N.ikonaVerze = 0; ulozNastaveni(); nastavIkonu();
			sh('rm -f ' + q(znacka));
			log('spouštěč přestavěn na stále běžící applet – projeví se po dalším spuštění');
			SPOUSTEC_PRESTAVEN = true;
			return true;
		} catch (e) {
			log('přestavba spouštěče selhala: ' + ((e && e.message) || e));
			return false;
		} finally { try { sh('rm -rf ' + q(tmp)); } catch (e) { } }
	}

	/* ── Spuštění ── */

	if (!N.excel) N.excel = VYCHOZI_EXCEL;
	if (!N.freeloSablona) N.freeloSablona = VYCHOZI_SABLONA;
	// režim pracovníka: samostatný proces, který na pozadí vyřídí jednu pomalou akci a výsledek zapíše do souboru
	if (ctx.worker) {
		var vysl;
		try { vysl = { ok: true, data: obsluhaAplikace(ctx.worker.akce, ctx.worker.data || {}, null) }; }
		catch (e) { log('chyba na pozadí ' + ctx.worker.akce + ': ' + ((e && e.message) || e)); vysl = { ok: false, chyba: String((e && e.message) || e) }; }
		zapis(ctx.worker.vystup, JSON.stringify(vysl === undefined ? null : vysl));
		return 'hotovo';
	}
	zapis(DIR + '/pracovnik.js', PRACOVNIK_JS);
	ObjC.import('AppKit');
	nastavIkonu();
	if (!UI_APLIKACE) throw new Error('Chybí rozhraní aplikace. Spusť aplikaci znovu, stáhne se aktualizace.');
	prestavSpoustec();
	var vysledek = okno(UI_APLIKACE, NAZEV, 1240, 840, obsluhaAplikace);
	if (ctx.stayOpen) return vysledek;
	return vysledek && vysledek.restart ? 'restart' : undefined;
}
