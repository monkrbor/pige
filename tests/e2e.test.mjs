// Parcours complets dans un vrai navigateur, avec un faux Claude. Lancer : node tests/e2e.test.mjs (Playwright requis).
import assert from 'node:assert/strict';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; import { createHash } from 'node:crypto';
import { EXEMPLE } from '../exemple.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const dir = new URL('..', import.meta.url).pathname, T = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = u.replace(/^\/pige\/(?=.)/, '').replace(/^\/pige\/$/, 'index.html'); fs.readFile(dir + f, // servi sous /pige/, comme sur GitHub Pages
  (e, b) => (r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream'}), r.end(b))); }).listen(0);
const nav = await chromium.launch(), erreurs = [], VUES = process.env.VUES;
const faux = ({ rep, reps = [], panne, lent }) => {
  const docs = (window.docs = JSON.parse(localStorage.getItem('faux') ?? '{}')), ab = [], noter = () => localStorage.setItem('faux', JSON.stringify(docs)); window.appels = [];
  const envoyer = () => ab.forEach((f) => f({ metadata: { fromCache: false }, docs: Object.entries(docs).map(([k, v]) => ({ id: k, data: () => v })) }));
  window.envoyer = envoyer;
  const ia = async (prompt, o) => {
    window.appels.push({ prompt, images: o.images?.length ?? 0 });
    let t = ''; for (const l of (reps.find(([mot]) => prompt.includes(mot))?.[1] ?? rep).split('\n')) { if (o.signal.aborted) throw { code: 'cancelled' }; t += l + '\n'; o.onText({ text: t, delta: l + '\n' }); await new Promise((r) => setTimeout(r, lent)); }
    if (panne) throw { code: panne, text: t }; return { text: t, truncated: false };
  };
  ia.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 4, maxInputBytes: 2e7, mediaTypes: ['image/jpeg'] } });
  window.claude = { use: async (n) => ({ sample: ia, user: { id: async () => 'moi' }, db: { collection: () => ({ onSnapshot: (f) => { ab.push(f); setTimeout(envoyer, 50); } }), doc: (p) => { const k = p.split('/')[3]; return { set: async (v) => { docs[k] = v; noter(); }, delete: async () => { delete docs[k]; noter(); } }; } } })[n] ?? null };
};
const autres = [], seul = async () => { const n = await chromium.launch(); autres.push(n); return n; }; // les pages d'un navigateur ont le même presse-papiers : un test qui copie prend le sien
async function page({ nav: chez = nav, ...o } = {}, taille = [390, 844], sombre) {
  const c = await chez.newContext({ viewport: { width: taille[0], height: taille[1] }, timezoneId: 'Europe/Paris', ignoreHTTPSErrors: true, serviceWorkers: o.horsLigne ? 'allow' : 'block', colorScheme: sombre ? 'dark' : 'light', hasTouch: taille[0] < 600, deviceScaleFactor: taille[0] < 600 ? 2 : 1 }), p = await c.newPage();
  p.setDefaultTimeout(5000); p.on('pageerror', (e) => erreurs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load/.test(m.text()) && erreurs.push(m.text()));
  await p.clock.install({ time: new Date('2027-01-04T18:00:00+01:00') });
  if (!o.sans) await p.addInitScript(faux, { rep: EXEMPLE, lent: 5, ...o });
  await p.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ status: 200, headers: LIBRE, body: JSON.stringify({ data: [['g/gemma:free', 'Google: Gemma (free)', ['text', 'image'], ['text']], ['x/texte:free', 'X: Texte (free)', ['text'], ['text']], ['g/chant:free', 'Google: Chant (free)', ['text', 'image'], ['text', 'audio']], ['x/payant', 'X: Payant', ['text', 'image'], ['text']]].map(([id, name, a, b]) => ({ id, name, architecture: { input_modalities: a, output_modalities: b } })) }) }));
  if (o.route) await o.route(p);
  await p.goto(`http://localhost:${srv.address().port}/pige/`); await p.waitForSelector('h1'); await p.evaluate(() => document.fonts.ready); return p;
}
const lire = (p, q) => p.locator(q).first().innerText();
const vue = async (p, nom) => { if (VUES) { await p.waitForTimeout(700); await p.screenshot({ path: `${VUES}/${nom}.png` }); } const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(x <= 0, `${nom} déborde de ${x} px`); };
const LIBRE = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
const sse = (t) => t.map((o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`).join('');
const parts = (t) => t.match(/[^]{1,97}/g); // des morceaux qui coupent les lignes et les mots
const fluxClaude = (t, coupe) => sse([{ type: 'message_start' }, ...parts(coupe ? t.slice(0, 1500) : t).map((x) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: x } })), ...(coupe ? [{ type: 'error', error: { type: 'overloaded_error' } }] : [{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }])]);
const fluxCompatible = (t) => sse([...parts(t).map((x) => ({ choices: [{ delta: { content: x } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]']);
const photo = (n = 1) => Array(n).fill(dir + 'tests/notes.jpg');
async function repondre(p, juste) { // renvoie false quand le quiz est fini
  if (await p.locator('.score').count()) return false;
  if (await p.locator('#b-voir').count()) { await p.click('#b-voir'); await p.click(juste ? '#b-oui' : '#b-non'); }
  else {
    const q = await lire(p, '#q'), r = JSON.parse(EXEMPLE.split('\n').find((l) => l.includes(q))).r;
    for (const b of await p.locator('.choix button').all()) if (((await b.locator('span').innerText()) === r) === juste) { await b.click(); break; }
  }
  await p.locator('.verdict').waitFor(); const v = await lire(p, '.verdict'); assert.equal(v, juste ? 'Pigé !' : 'Pas encore'); return true;
}
const continuer = (p) => p.click('#b-suite');

const pas = {
  async 'photo, fiches, quiz, bilan, retour demain'() {
    const p = await page({ lent: 200 }); await vue(p, '1-vide');
    await p.click('#b-photo'); await vue(p, '2-ajout'); assert.ok(await p.locator('#b-faire').isDisabled());
    await p.setInputFiles('#photos', photo(2)); await p.locator('.vues img').nth(1).waitFor(); await vue(p, '3-pages');
    await p.click('#b-faire'); await p.locator('.lecture .bristol').nth(3).waitFor(); if (VUES) { await p.waitForTimeout(700); await p.screenshot({ path: `${VUES}/4-lecture.png` }); }
    await p.locator('.fiche').first().waitFor(); await vue(p, '5-cours');
    assert.equal(await p.locator('.fiche').count(), 4);
    const a = await p.evaluate(() => window.appels); assert.equal(a.length, 1); assert.equal(a[0].images, 4); assert.match(a[0].prompt, /coupée en deux/);
    await p.click('#b-cache'); if (VUES) await p.screenshot({ path: `${VUES}/6-cache.png` }); await p.click('.cache mark'); assert.equal(await p.locator('mark.vu').count(), 1);
    assert.equal(await lire(p, '#b-go'), "M'interroger, 10 questions"); await p.click('#b-go'); await vue(p, '7-question');
    await repondre(p, false); await vue(p, '8-rate'); assert.match(await lire(p, '.quiz'), /Elle va revenir/); await continuer(p);
    let n = 1; while (await repondre(p, true)) { if (n === 1) await vue(p, '9-pige'); n++; await continuer(p); }
    assert.equal(n, 11); // dix questions, dont une posée deux fois
    assert.match(await lire(p, '.score'), /^9 sur 10$/); assert.match(await lire(p, '.quiz'), /Prochaines questions demain/); await vue(p, '10-bilan');
    await p.click('#b-fin'); await p.locator('#titre').waitFor(); assert.match(await lire(p, 'header'), /40 % su/); await p.goBack(); await p.evaluate(() => { location.hash = ''; });
    assert.equal(await lire(p, 'h1'), 'Tout est à jour'); await vue(p, '11-accueil-fini');
    await p.clock.runFor(1500); await p.clock.fastForward(24 * 3600000); await p.reload(); await p.waitForSelector('h1');
    assert.equal(await lire(p, 'h1'), '10 questions à revoir'); await vue(p, '12-accueil');
  },
  async 'corriger, retirer, annuler, supprimer'() {
    const p = await page({ sans: true }); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor();
    await p.locator('[data-f=editer]').first().click(); await p.fill('#ed-t', '<img src=x>'); await p.fill('#ed-p', '- **Un** point\n\nDeux'); await vue(p, '13-edition'); await p.click('#b-ok');
    assert.equal(await lire(p, '.fiche h2'), '<img src=x>'); assert.equal(await p.locator('.fiche').first().locator('li').count(), 2); assert.equal(await p.locator('.fiche img').count(), 0);
    await p.click('summary'); await p.locator('[data-f=oterQuestion]').first().click(); assert.match(await lire(p, 'summary'), /9 questions/); assert.equal(await p.locator('details[open]').count(), 1);
    await p.click('#mot button'); assert.match(await lire(p, 'summary'), /10 questions/);
    await p.fill('#titre', 'SVT chapitre 3'); await p.press('#titre', 'Enter'); await p.reload(); await p.locator('.fiche').first().waitFor(); assert.equal(await p.inputValue('#titre'), 'SVT chapitre 3');
    await p.click('[data-f=supprimer]'); assert.match(await lire(p, 'h1'), /Prends tes notes/); await p.click('#mot button'); assert.match(await lire(p, '.cours'), /SVT chapitre 3/);
  },
  async 'pannes : refus, coupure, photo vide, arrêt'() {
    const p = await page({ panne: 'not_granted', rep: '' }); await p.click('#b-photo'); await p.fill('#colle', 'Mon cours'); await p.click('#b-faire');
    assert.match(await lire(p, '[role=alert]'), /accord/); assert.equal(await p.inputValue('#colle'), 'Mon cours');
    const q = await page({ panne: 'upstream_error', rep: EXEMPLE.split('\n').slice(0, 8).join('\n') }); await q.click('#b-photo'); await q.fill('#colle', 'x'); await q.click('#b-faire');
    await q.locator('.fiche').first().waitFor(); assert.match(await lire(q, '.note'), /avant la fin/); await vue(q, '14-doute'); await q.click('[data-f=vuDoutes]'); assert.equal(await q.locator('.note').count(), 0);
    const r = await page({ rep: '{"doute":"Ce n’est pas un cours, c’est un chat."}' }); await r.click('#b-photo'); await r.setInputFiles('#photos', photo()); await r.locator('.vues img').waitFor(); await r.click('#b-faire');
    assert.match(await lire(r, '[role=alert]'), /un chat/); assert.equal(await r.locator('.vues img').count(), 1);
    const t = await page({ lent: 400 }); await t.click('#b-photo'); await t.fill('#colle', 'x'); await t.click('#b-faire'); await t.click('#b-stop'); await t.locator('#colle').waitFor(); assert.equal(await t.inputValue('#colle'), 'x');
    const u = await page({ sans: true }); await u.click('#b-photo'); assert.match(await lire(u, '[role=alert]'), /Connecte-toi pour que l’IA/); assert.equal(await u.locator('#b-faire').count(), 0, 'pas de bouton gris sans explication'); assert.ok(await u.locator('.pied #b-gratuit').isEnabled());
  },
  async 'site : clés, IA préférée, relais automatique'() {
    const recus = [], etat = { claude: 402, mistral: 200, coupe: false };
    const p = await page({ sans: true, route: async (p) => {
      await p.route('https://api.anthropic.com/**', async (r) => { const q = r.request(), liste = q.url().includes('/models');
        if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: LIBRE });
        if (liste) return r.fulfill({ status: q.headers()['x-api-key'] === 'sk-ant-bonne' ? 200 : 401, headers: LIBRE, body: JSON.stringify({ data: [{ id: 'claude-haiku-9' }, { id: 'claude-opus-9' }, { id: 'claude-opus-8' }] }) });
        recus.push(['claude', q.headers(), q.postDataJSON()]);
        if (etat.claude !== 200) return r.fulfill({ status: etat.claude, headers: LIBRE, body: '{"type":"error","error":{"type":"billing_error"}}' });
        return r.fulfill({ status: 200, headers: { ...LIBRE, 'content-type': 'text/event-stream' }, body: fluxClaude(EXEMPLE, etat.coupe) }); });
      await p.route('https://api.mistral.ai/**', async (r) => { const q = r.request();
        if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: LIBRE });
        if (q.url().endsWith('/models')) return r.fulfill({ status: 200, headers: LIBRE, body: '{}' });
        recus.push(['mistral', q.headers(), q.postDataJSON()]);
        return r.fulfill(etat.mistral === 200 ? { status: 200, headers: { ...LIBRE, 'content-type': 'text/event-stream' }, body: fluxCompatible(EXEMPLE) } : { status: etat.mistral, headers: LIBRE, body: '{}' }); });
    } });
    const lireCours = async () => { await p.evaluate(() => { location.hash = 'ajout'; }); await p.setInputFiles('#photos', photo()); await p.locator('.vues img').waitFor(); await p.click('#b-faire'); };
    const deplier = (id) => p.locator(`.ia:has(#cle-${id}) summary`).click();
    await vue(p, '50-site-vide'); await p.click('#b-photo'); await p.click('#b-acces'); await p.locator('.ia').first().waitFor(); await vue(p, '51-parametres'); assert.equal(await p.locator('.ia').count(), 3); assert.ok(await p.locator('.puce').count() > 3 * 3, 'bien plus de gratuites que de payantes');
    await deplier('claude'); await vue(p, '52-cle'); await p.fill('#cle-claude', 'sk-ant-fausse'); await p.press('#cle-claude', 'Enter');
    assert.match(await lire(p, '[role=alert]'), /Claude refuse cette clé/); assert.equal(await p.inputValue('#cle-claude'), 'sk-ant-fausse'); assert.equal(await p.evaluate(() => localStorage.getItem('pige-ia')), null);
    await p.fill('#cle-claude', ' sk-ant-bonne '); await p.click('.ia[open] form button'); await p.locator('#pref-claude').waitFor(); assert.ok(await p.locator('#pref-claude').isChecked()); assert.equal(await p.locator('.ia').count(), 2);
    await deplier('mistral'); await p.fill('#cle-mistral', 'cle-mistral-1'); await p.click('.ia[open] form button'); await p.locator('#pref-mistral').waitFor(); await vue(p, '53-deux-ia');
    await p.reload(); await p.locator('#pref-mistral').waitFor(); assert.equal(await p.locator('.choisie').count(), 2, 'les accès survivent au rechargement');

    await lireCours(); await p.locator('.fiche').first().waitFor(); assert.equal(await p.locator('.fiche').count(), 4); assert.equal(await p.locator('.note').count(), 0); // Claude sans crédit, Mistral finit
    assert.match(await lire(p, '#mot'), /Claude n’a plus de crédit.*Mistral a pris le relais/); await vue(p, '54-relais');
    assert.deepEqual(recus.map((x) => x[0]), ['claude', 'mistral']);
    const [, hc, c] = recus[0], [, hm, m] = recus[1];
    assert.equal(c.model, 'claude-opus-9'); assert.equal(hc['x-api-key'], 'sk-ant-bonne'); assert.equal(hc.authorization, undefined); assert.equal(hm.authorization, 'Bearer cle-mistral-1'); assert.ok(!JSON.stringify([hm, m]).includes('sk-ant'), 'une clé ne part que chez son IA');
    assert.equal(c.messages[0].content.length, 3); assert.equal(c.messages[0].content[0].source.media_type, 'image/jpeg'); assert.match(c.messages[0].content[0].source.data, /^\/9j\//); assert.match(m.messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,\/9j\//); assert.match(m.messages[0].content[2].text, /coupée en deux/);

    await p.evaluate(() => { location.hash = 'reglages'; }); await p.locator('#pref-mistral').check(); assert.match(await lire(p, '.choisie'), /Mistral/); recus.length = 0; // la préférée passe en premier
    await lireCours(); await p.locator('.fiche').first().waitFor(); assert.deepEqual(recus.map((x) => x[0]), ['mistral']);

    recus.length = 0; etat.mistral = 503; etat.claude = 200; etat.coupe = true; // coupure en plein milieu chez la dernière : on garde ce qui est arrivé, et on le dit
    await lireCours(); await p.locator('.note').waitFor(); assert.match(await lire(p, '.note'), /avant la fin/); assert.deepEqual(recus.map((x) => x[0]), ['mistral', 'claude']);

    etat.claude = 429; await lireCours(); await p.locator('[role=alert]').waitFor(); assert.match(await lire(p, '[role=alert]'), /Mistral ne répond pas\. Claude n’a plus de crédit/); assert.equal(await p.locator('.vues img').count(), 1, 'les photos restent'); await vue(p, '55-toutes-en-panne');
    await p.click('#b-acces'); await p.locator('[data-f=debrancher]').first().click(); assert.equal(await p.locator('.choisie').count(), 1); await p.click('#mot button'); assert.equal(await p.locator('.choisie').count(), 2);
    assert.ok(!(await p.evaluate(() => localStorage.getItem('pige'))).includes('sk-ant'), 'les clés ne sont pas dans les cours');
  },
  async 'site : connexion par compte'() {
    let depart, echange;
    const p = await page({ sans: true, route: async (p) => {
      await p.route('https://openrouter.ai/auth?**', (r) => { depart = new URL(r.request().url()); return r.fulfill({ status: 302, headers: { location: `${depart.searchParams.get('callback_url')}?code=abc` } }); });
      await p.route('https://openrouter.ai/api/v1/auth/keys', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: LIBRE }); echange = r.request().postDataJSON(); return r.fulfill({ status: 200, headers: LIBRE, body: '{"key":"sk-or-1"}' }); });
    } });
    await p.click('#b-reglages'); await p.locator('.puce', { hasText: 'Gemma' }).nth(1).waitFor(); assert.equal(await p.locator('[data-id=openrouter]').count(), 2, 'ni les payantes, ni celles qui ne lisent pas les images'); await p.click('[data-choix="g/gemma:free"]'); await p.locator('#pref-openrouter').waitFor(); assert.match(await lire(p, '.choisie'), /Gemma \(OpenRouter\)/); await vue(p, '56-compte');
    assert.equal(depart.searchParams.get('code_challenge'), createHash('sha256').update(echange.code_verifier).digest('base64url')); assert.equal(echange.code, 'abc'); assert.equal(new URL(p.url()).search, '');
    await p.goto(p.url().replace('#reglages', '?code=pirate')); await p.waitForSelector('h1'); assert.match(await p.evaluate(() => localStorage.getItem('pige-ia')), /sk-or-1/); // un code sans départ d'ici est ignoré
    const q = await page({ sans: true }, [340, 640], true); await q.click('#b-reglages'); await q.locator('.ia summary').last().click(); await vue(q, '57-parametres-nuit');
  },
  async 'site : compte Puter, plusieurs IA sans clé'() {
    const recus = [], etat = { code: 200, fermer: false }; let venu;
    const modele = (id, date, prix, entree = ['text', 'image'], provider = 'claude') => ({ id, provider, release_date: date, modalities: { input: entree, output: ['text'] }, output_cost_key: 's', costs: { tokens: 1e6, s: prix } });
    const p = await page({ sans: true, route: async (p) => {
      await p.context().route('https://puter.com/action/sign-in?**', (r) => { venu = r.request().headers().referer; return r.fulfill({ contentType: 'text/html', body: etat.fermer ? '<script>close()</script>' : `<script>const n = new URLSearchParams(location.search).get('msg_id'), dire = (token, msg_id) => opener.postMessage({ msg: 'puter.token', success: true, token, msg_id }, '*'); dire('pirate', 'autre'); setTimeout(() => { dire('jeton-1', n); close(); }, 100)</script>` }); });
      await p.route('https://api.puter.com/**', (r) => { const q = r.request(), u = new URL(q.url());
        if (u.pathname.endsWith('/details')) return r.fulfill({ status: 200, headers: LIBRE, body: JSON.stringify({ models: u.searchParams.get('provider') === 'claude' ? [modele('claude-petit-ancien', '2025-01-01', 50), modele('claude-cher', '2026-12-01', 2000), modele('claude-petit', '2026-10-01', 50), modele('claude-sans-image', '2026-11-01', 5, ['text'])] : u.searchParams.get('provider') === 'gemini' ? [modele('gemini-petit', '2026-09-01', 50, undefined, 'gemini'), { ...modele('gemma-libre', '2026-04-01', 0, undefined, 'gemini'), max_tokens: 8192 }] : [modele('gpt-petit', '2026-09-01', 50, undefined, 'openai-completion')] }) });
        recus.push(q.postDataJSON()); if (etat.code !== 200 && (etat.tout || q.postDataJSON().args.model !== 'gemma-libre')) return r.fulfill({ status: etat.code, headers: LIBRE, body: '{"code":"insufficient_funds"}' });
        return r.fulfill({ status: 200, headers: { ...LIBRE, 'content-type': 'application/x-ndjson' }, body: [...parts(EXEMPLE).map((text) => ({ type: 'text', text })), { type: 'usage', finish_reason: 'stop' }].map((o) => JSON.stringify(o)).join('\n') }); }); // sans retour à la ligne final
    } });
    const invite = await p.context().newPage(); await invite.goto(p.url()); await invite.locator('#b-gratuit').waitFor(); await vue(invite, '61-accueil-sans-ia'); assert.match(await lire(invite, '.actions'), /Pour commencer, connecte-toi/);
    await invite.click('#b-gratuit'); await invite.waitForURL(/#ajout/); assert.ok(await invite.locator('#b-faire').isVisible(), 'connecté depuis l’accueil : prêt à ajouter un cours');
    await invite.goto(p.url().split('#')[0]); await invite.locator('#b-photo.b').waitFor(); assert.equal(await invite.locator('#b-gratuit').count(), 0); await invite.evaluate(() => localStorage.clear()); await invite.close();
    await p.click('#b-photo'); await vue(p, '58-sans-ia'); await p.fill('#colle', 'le marketing'); await p.setInputFiles('#photos', photo()); await p.locator('.vues img').waitFor();
    etat.fermer = true; await p.click('#b-gratuit'); await p.waitForTimeout(1500); assert.equal(await p.evaluate(() => localStorage.getItem('pige-ia')), null); assert.ok(await p.locator('#b-gratuit').isVisible(), 'fenêtre fermée : rien ne change');
    etat.fermer = false; await p.click('#b-gratuit'); await p.locator('#b-gratuit').waitFor({ state: 'detached' }); assert.equal(await p.locator('.vues img').count(), 1, 'les photos restent'); assert.equal(await p.inputValue('#colle'), 'le marketing', 'le texte reste'); assert.ok(await p.locator('#b-faire').isEnabled()); assert.equal(venu, new URL('/', p.url()).href, 'Puter doit voir le nom du site, et rien de plus');
    assert.match(await p.evaluate(() => localStorage.getItem('pige-ia')), /jeton-1/); await vue(p, '59-connecte'); assert.match(await lire(p, '.pied'), /Claude \(Puter\)/);
    await p.click('#b-faire'); await p.locator('.fiche').first().waitFor(); assert.equal(await p.locator('.fiche').count(), 4); assert.equal(await p.locator('.note').count(), 0);
    assert.equal(recus[0].auth_token, 'jeton-1'); assert.equal(recus[0].args.model, 'claude-petit', 'la plus récente qui lit les images et coûte peu'); assert.equal(recus[0].args.messages[0].content.length, 3); assert.match(recus[0].args.messages[0].content[0].image_url.url, /^data:image\/jpeg/);
    await p.evaluate(() => { location.hash = 'reglages'; }); await p.click('[data-choix=openai-completion]'); assert.match(await lire(p, '.choisie'), /ChatGPT \(Puter\)/); await vue(p, '60-reglages-puter');
    await p.locator('.choisie + .lien').click(); assert.equal(await p.locator('.choisie').count(), 0); await p.click('#mot button'); assert.match(await lire(p, '.choisie'), /ChatGPT/, 'annuler rend le compte');
    await p.evaluate(() => { const a = JSON.parse(localStorage.getItem('pige-ia')); a.cles.openrouter = 'or'; a.cles.claude = 'cle'; localStorage.setItem('pige-ia', JSON.stringify(a)); location.hash = ''; }); await p.reload(); await vue(p, '62-accueil-connecte');
    await p.click('#b-sortir'); assert.match(await lire(p, '#mot'), /C’est déconnecté/); assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('pige-ia')).cles), { claude: 'cle' }, 'tous les comptes partent, la clé reste'); assert.equal(await p.locator('#b-sortir').count(), 0); assert.ok(await p.locator('.cours').count(), 'les cours restent');
    await p.evaluate(() => localStorage.setItem('pige-ia', '{"cles":{}}')); await p.reload(); await p.setViewportSize({ width: 340, height: 640 }); await vue(p, '63-accueil-deconnecte'); await p.click('#b-entrer'); await p.waitForURL(/#ajout/); await p.click('header .rond'); await p.locator('#b-sortir').waitFor(); await vue(p, '64-accueil-etroit');
    await p.evaluate(() => { location.hash = 'reglages'; }); await p.click('[data-choix=openai-completion]'); await p.reload(); assert.equal(await p.locator('[data-choix=openai-completion]').getAttribute('aria-pressed'), 'true'); etat.code = 402;
    await p.evaluate(() => { location.hash = 'ajout'; }); recus.length = 0; await p.fill('#colle', 'TCP/IP'); await p.click('#b-faire'); await p.locator('.fiche').first().waitFor(); assert.match(await lire(p, '#mot'), /ChatGPT \(Puter\) n’a plus de crédit.*Gemma \(Puter\) a pris le relais/); assert.deepEqual(recus.map((x) => [x.args.model, x.args.max_tokens]), [['gpt-petit', 16000], ['gemma-libre', 8192]]);
    etat.tout = true; await p.evaluate(() => { location.hash = 'ajout'; }); await p.fill('#colle', 'TCP/IP'); await p.click('#b-faire'); await p.locator('[role=alert]').waitFor(); assert.match(await lire(p, '[role=alert]'), /ChatGPT \(Puter\) n’a plus de crédit.*Gemma \(Puter\) n’a plus de crédit/); assert.ok(await p.locator('#b-acces').isVisible());
  },
  async 'PDF glissé ou choisi : pages en images, texte si trop long'() {
    const b = await nav.newPage(), ecran = `data:image/jpeg;base64,${fs.readFileSync(dir + 'tests/notes.jpg', 'base64')}`;
    const pdf = async (corps) => { await b.setContent(corps); return (await b.pdf({ format: 'A4' })).toString('base64'); }, feuille = (x) => `<section style="break-after:page;font:22px serif">${x}</section>`;
    const court = await pdf(`${feuille('<h1 style="color:#d00">La Bastille</h1>')}<img src="${ecran}" style="width:100%">`), long = await pdf(Array.from({ length: 12 }, (_, i) => feuille(`Chapitre ${i + 1}. Le CO₂ entre par les stomates de la feuille.`)).join('')), scan = await pdf(Array(6).fill(`<img src="${ecran}" style="width:60%;break-after:page;display:block">`).join('')); await b.close();
    const fichier = (name, b64) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') });
    const glisser = async (p, name, b64) => { const d = await p.evaluateHandle(([n, x]) => { const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], n, { type: 'application/pdf' })); return t; }, [name, b64]); await p.dispatchEvent('body', 'dragover', { dataTransfer: d }); await p.dispatchEvent('body', 'drop', { dataTransfer: d }); };
    const p = await page({}, [1280, 800]); await glisser(p, 'cours.pdf', court); await p.locator('.vues img').nth(1).waitFor(); await vue(p, '60-pdf-glisse'); assert.equal(await p.locator('.vues img').count(), 2); // glissé depuis l'accueil
    const t = await p.evaluate(async () => { const i = document.querySelector('.vues img'); await i.decode(); const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = i.naturalWidth; c.height = i.naturalHeight; x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let rouge = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 180 && d[k + 1] < 60) rouge++; return { h: c.height, rouge, fond: d[0] }; });
    assert.equal(t.h, 2200); assert.ok(t.rouge > 2000, 'le titre rouge est dessiné'); assert.equal(t.fond, 255);
    await p.click('#b-faire'); await p.locator('.fiche').first().waitFor(); assert.equal((await p.evaluate(() => window.appels))[0].images, 4); // deux pages, coupées en deux
    const q = await page(); await q.click('#b-photo'); await vue(q, '61-ajout'); await q.setInputFiles('#pdf', fichier('long.pdf', long)); await q.locator('#mot').waitFor(); assert.match(await lire(q, '#mot'), /12 pages : Pigé prend son texte/); await vue(q, '62-pdf-long');
    assert.match(await q.inputValue('#colle'), /Chapitre 1\.[^]*stomates[^]*Chapitre 12\./); assert.equal(await q.locator('.vues img').count(), 0); await q.click('#b-faire'); await q.locator('.fiche').first().waitFor(); assert.match((await q.evaluate(() => window.appels))[0].prompt, /Chapitre 12\./);
    const r = await page(); await r.click('#b-photo'); await r.setInputFiles('#photos', photo()); await r.locator('.vues img').waitFor(); await r.evaluate(() => { window.requestAnimationFrame = () => 0; }); /* comme un onglet en arrière-plan */ await r.setInputFiles('#pdf', fichier('scan.pdf', scan)); await r.locator('.vues img').nth(3).waitFor(); assert.match(await lire(r, '#mot'), /3 pages sur 6/); assert.equal(await r.locator('.vues img').count(), 4);
    await r.setInputFiles('#pdf', fichier('faux.pdf', btoa('bonjour'))); await r.locator('#mot', { hasText: 'Impossible' }).waitFor(); assert.ok(await r.locator('#b-faire').isEnabled());
  },
  async 'quelques mots suffisent : l’IA écrit le cours'() {
    const p = await page({ lent: 100 }); await p.click('#b-photo'); await vue(p, '70-sujet'); await p.fill('#colle', 'TCP/IP, adressage IP'); await p.click('#b-faire'); assert.match(await lire(p, '#lit'), /J’écris ton cours/); await p.locator('.fiche').first().waitFor(); await vue(p, '71-sujet-fiches');
    const a = (await p.evaluate(() => window.appels))[0].prompt; assert.match(a, /Écris toi-même le cours/); assert.match(a, /TCP\/IP, adressage IP/); assert.doesNotMatch(a, /Utilise seulement/); assert.match(await lire(p, '.note'), /pas de tes notes/);
    const long = 'La photosynthèse a lieu dans les chloroplastes. '.repeat(10), q = await page(); await q.click('#b-photo'); await q.fill('#colle', long); await q.click('#b-faire'); await q.locator('.fiche').first().waitFor();
    const b = (await q.evaluate(() => window.appels))[0].prompt; assert.match(b, /Utilise seulement ce qui est dans les notes/); assert.doesNotMatch(b, /connaissances/); assert.equal(await q.locator('.note').count(), 0); // un vrai cours reste fidèle aux notes
    const r = await page(); await r.click('#b-photo'); await r.setInputFiles('#photos', photo()); await r.locator('.vues img').waitFor(); await r.fill('#colle', 'chapitre 3'); await r.click('#b-faire'); await r.locator('.fiche').first().waitFor(); assert.match((await r.evaluate(() => window.appels))[0].prompt, /Utilise seulement/); // photo et quelques mots : ce sont des notes
  },
  async 'date du contrôle : tout revient la veille'() {
    const p = await page(); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); assert.match(await lire(p, '#echeance'), /Donne la date/);
    await p.click('#b-go'); while (await repondre(p, true)) await continuer(p); await p.click('#b-fin'); await p.locator('#controle').waitFor(); assert.equal(await lire(p, '#b-go'), "M'entraîner");
    await p.fill('#controle', '2027-01-05'); assert.match(await lire(p, '#echeance'), /C’est demain/); await p.fill('#controle', '2027-01-08'); assert.match(await lire(p, '#echeance'), /C’est vendredi. Toutes tes questions/); await vue(p, '80-controle');
    await p.click('[data-f=accueil]'); await p.locator('.cours').waitFor(); assert.match(await lire(p, '.accueil'), /La photosynthèse : contrôle vendredi/); assert.match(await lire(p, '.cours'), /Contrôle vendredi/); await vue(p, '81-accueil-controle');
    for (const [jour, attendu] of [[1, '10 questions à revoir'], [1, 'Tout est à jour'], [1, '10 questions à revoir'], [2, 'Tout est à jour']]) { // mardi, mercredi, jeudi (la veille), samedi
      await p.clock.runFor(1500); await p.clock.fastForward(jour * 24 * 3600000); await p.reload(); await p.waitForSelector('h1'); assert.equal(await lire(p, 'h1'), attendu);
      if (attendu[0] === '1') { await p.click('#b-go'); while (await repondre(p, true)) await continuer(p); await p.click('#b-fin'); await p.locator('.cours').waitFor(); }
    }
    assert.doesNotMatch(await lire(p, '#app'), /contrôle/i); // passé : plus un mot
  },
  async 'contrôle blanc : copie, note, correction'() {
    const p = await page(); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); await p.click('#b-blanc'); await p.locator('#copie').waitFor(); await vue(p, '82-copie');
    const corrige = EXEMPLE.split('\n').map((l) => JSON.parse(l)).filter((o) => o.q); let ecrites = 0;
    for (const li of await p.locator('.copie li').all()) {
      const q = await li.locator('legend').innerText(), { r, faux } = corrige.find((o) => o.q === q);
      if (faux.length) { if (q !== corrige[0].q) await li.locator('label', { has: p.locator(`text="${r}"`) }).click(); } // une question oubliée
      else { await li.locator('input').fill(ecrites++ ? 'à ma façon' : r.toUpperCase()); await li.locator('input').press('Enter'); }
    }
    assert.ok(ecrites >= 2); assert.equal(await p.locator('.note20').count(), 0); // Entrée n'a pas rendu la copie
    await p.click('#b-rendre'); assert.match(await lire(p, '#mot'), /1 question sans réponse/); assert.equal(await p.locator('.note20').count(), 0); await p.click('#b-rendre'); await p.locator('.note20').waitFor(); await vue(p, '83-note');
    const n = 10 - ecrites; assert.equal(await p.locator('.copie li.bon').count(), n); assert.equal((await lire(p, '.note20')).replace(/\s/g, ''), `${2 * n}/20`);
    const progres = () => p.evaluate(() => JSON.parse(localStorage.getItem('pige')).cours[0]); const avant = await progres(); assert.equal(avant.questions.filter((q) => q.n === 1).length, n);
    for (const attendu of [n + 1, n, n + 1]) { await p.locator('[data-f=juste]').first().click(); assert.equal((await lire(p, '.note20')).replace(/\s/g, ''), `${2 * attendu}/20`); }
    const apres = await progres(); assert.equal(apres.questions.filter((q) => q.n === 1).length, n + 1); assert.equal(Math.max(...apres.questions.map((q) => q.n)), 1); assert.equal(apres.blanc.note, 2 * (n + 1)); // changer d'avis ne compte pas deux fois
    await p.click('#b-erreurs'); await p.locator('.quiz #q').waitFor(); assert.match(await lire(p, 'header'), new RegExp(`0/${10 - n - 1}`)); await p.click('[data-f=quitter]'); await p.locator('#echeance').waitFor(); assert.match(await lire(p, '#echeance'), new RegExp(`Dernier contrôle blanc : ${2 * (n + 1)}/20`));
    const m = await page({}, [340, 640]); await m.click('#b-ex'); await m.locator('.fiche').first().waitFor(); await vue(m, '88-petit-cours'); await m.click('#b-blanc'); await m.locator('#copie').waitFor(); await m.click('#b-rendre'); await m.click('#b-rendre'); await m.locator('.note20').waitFor(); await vue(m, '89-petit-copie');
    const q = await page({}, [1280, 800], true); await q.click('#b-ex'); await q.locator('.fiche').first().waitFor(); await vue(q, '84-cours-large'); await q.click('#b-blanc'); await q.locator('#copie').waitFor(); await q.click('#b-rendre'); await q.click('#b-rendre'); await q.locator('.note20').waitFor(); assert.equal((await lire(q, '.note20')).replace(/\s/g, ''), '0/20'); await vue(q, '85-copie-sombre');
  },
  async 'explique-moi, plus de questions'() {
    const neuves = ['{"q":"Pourquoi une plante à l’ombre pousse-t-elle moins ?","r":"Elle reçoit moins de lumière","faux":["Elle a trop d’eau","Elle a trop chaud"],"pourquoi":"x","de":1}', EXEMPLE.split('\n').find((l) => l.startsWith('{"q"'))].join('\n');
    const p = await page({ reps: [['Explique-le-lui', 'Pense à une **cuisine**.\n\nLa plante <b>cuisine</b> avec la lumière.'], ['Écris-en 10 nouvelles', neuves]] }); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor();
    await p.locator('.fiche [data-f=expliquer]').first().click(); await p.locator('#expl', { hasText: 'avec la lumière' }).waitFor(); assert.equal(await p.locator('#expl b').count(), 0); assert.equal(await p.locator('#expl mark').count(), 1); await vue(p, '86-explique-fiche');
    await p.click('#b-plus'); await p.locator('#mot', { hasText: '1 question ajoutée' }).waitFor(); assert.match(await lire(p, 'summary'), /11 questions/); // la question déjà posée n'est pas reprise
    await p.click('#b-go'); await repondre(p, false).catch(() => {}); await p.locator('.verdict').waitFor(); assert.equal(await p.locator('#expl').count(), 0); await p.click('[data-f=expliquer]'); await p.locator('#expl', { hasText: 'avec la lumière' }).waitFor(); await vue(p, '87-explique-quiz');
    const a = (await p.evaluate(() => window.appels)).map((x) => x.prompt); assert.equal(a.length, 3); assert.match(a[0], /chlorophylle/); assert.match(a[1], /questions_deja_posees/); assert.match(a[2], /Bonne réponse : /);
    await p.click('#b-suite'); assert.equal(await p.locator('#expl').count(), 0);
    const q = await page({ sans: true }); await q.click('#b-ex'); await q.locator('.fiche').first().waitFor(); assert.equal(await q.locator('[data-f=expliquer], #b-plus').count(), 0); // pas d'IA : pas de bouton mort
    const r = await page({ panne: 'rate_limited', rep: '' }); await r.click('#b-ex'); await r.locator('#b-plus').click(); await r.locator('#mot', { hasText: 'Limite d’utilisation' }).waitFor(); await r.locator('.fiche [data-f=expliquer]').first().click(); await r.locator('#expl', { hasText: 'Limite' }).waitFor();
  },
  async 'envoyer un cours à un ami, sans IA chez lui'() {
    const p = await page({ nav: await seul() }); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); await p.click('#b-ami'); await p.locator('#mot', { hasText: 'Copié' }).waitFor();
    const message = await p.evaluate(() => navigator.clipboard.readText()); assert.match(message, /^https:\/\/monkrbor\.github\.io\/pige\/#recu-PIGE1\.\S+\.fin$/);
    const q = await page({ sans: true }); await q.click('#b-photo'); await q.fill('#colle', message.slice(0, -400)); await q.locator('#mot', { hasText: 'incomplet' }).waitFor(); await q.fill('#colle', message); await q.locator('.fiche').first().waitFor();
    assert.equal(await q.locator('.fiche').count(), 4); assert.match(await lire(q, 'summary'), /10 questions/); assert.match(await lire(q, 'header'), /0 % su/); await q.click('#b-go'); await repondre(q, true);

    const cadeau = message.slice(message.indexOf('#')), r = await page({ sans: true }), ouvrir = (h) => r.evaluate((x) => { location.hash = x; }, h); // le lien, d'un toucher
    await ouvrir(cadeau.slice(0, 300)); await r.locator('#mot', { hasText: 'incomplet' }).waitFor(); assert.equal(await r.locator('.cours').count(), 0);
    await ouvrir(cadeau); await r.locator('#b-cartes').waitFor(); assert.match(r.url(), /#cours-/); assert.equal(await r.locator('.fiche').count(), 4);
    await r.goBack(); await ouvrir(cadeau); await r.locator('#b-cartes').waitFor(); assert.equal(await r.evaluate(() => JSON.parse(localStorage.getItem('pige')).cours.length), 1, 'rouvrir le lien ne double pas le cours');
    const t = await page({ sans: true }); await t.evaluate((h) => { history.replaceState(null, '', h); location.reload(); }, cadeau); await t.locator('#b-cartes').waitFor(); // page ouverte directement sur le lien
    await r.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new Error('non')); }); const [d] = await Promise.all([r.waitForEvent('dialog'), r.click('#b-partager', { noWaitAfter: true })]); assert.match(d.defaultValue(), /#recu-PIGE1\.\S+\.fin$/, 'copie bloquée : le lien se montre'); await d.dismiss();
  },
  async 'lien court avec Puter, lien long sinon'() {
    const fichiers = new Map(), etat = {}, appels = [], uid = 'ab12cd34-0000-4fff-8000-ffeeddccbbaa', signature = 'f0e1d2c3'.repeat(8), expires = '10001798814694';
    const puter = (p) => p.route('https://api.puter.com/**', async (r) => { const q = r.request(), u = new URL(q.url()), dire = (o, status = 200) => r.fulfill({ status, headers: LIBRE, body: typeof o === 'string' ? o : JSON.stringify(o) });
      if (q.method() === 'OPTIONS') return dire(''); appels.push(u.pathname); if (etat.muet) return;
      if (u.pathname === '/file') return etat.coupe ? r.abort() : etat.panne ? dire('{}', 503) : u.searchParams.get('uid') === uid && u.searchParams.get('signature') === signature && u.searchParams.get('expires') === expires ? dire(etat.abime ?? fichiers.get(uid)) : dire('{}', 403);
      if (q.headers().authorization !== 'Bearer jeton') return dire('{}', 401);
      if (u.pathname === '/whoami') return dire({ username: 'eleve', app_name: 'app-1' });
      if (u.pathname === '/batch') { const corps = q.postData(); assert.match(corps, /"path":"\/eleve\/AppData\/app-1"/); fichiers.set(uid, corps.match(/PIGE1\.[\w!/-]+/)[0]); return dire({ results: [{ uid }] }); }
      if (u.pathname === '/sign') return dire({ signatures: [{ uid, signature, expires: +expires }] }); });
    const chez = await seul(), ouvrir = async (branche) => { const p = await page({ nav: chez, sans: true, route: puter }); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); if (branche) { await p.evaluate(() => localStorage.setItem('pige-ia', JSON.stringify({ prefere: 'puter', cles: { puter: 'jeton' } }))); await p.reload(); } await p.click('#b-ex'); await p.locator('#b-partager').waitFor(); return p; };
    const copier = async (p) => { await p.evaluate(() => { document.getElementById('mot').hidden = true; }); await p.click('#b-partager'); await p.locator('#mot', { hasText: 'Lien copié' }).waitFor(); return p.evaluate(() => navigator.clipboard.readText()); };
    const p = await ouvrir(true);
    const court = await copier(p); assert.match(court, /\/pige\/#c-[\w/-]{73}$/); assert.ok(court.length < 120, `${court.length} caractères`);
    const avant = appels.length; assert.equal(await copier(p), court); assert.equal(appels.length, avant, 'partager encore ne renvoie rien');
    const original = fichiers.get(uid); for (const titre of ['Photo 2', 'La photosynthèse']) { await p.fill('#titre', titre); await p.locator('#titre').blur(); await copier(p); assert.equal(fichiers.get(uid) === original, titre !== 'Photo 2'); } assert.equal(fichiers.get(uid), original, 'modifié puis remis : le fichier suit');

    const ami = await page({ sans: true, route: puter }), aller = (h) => ami.evaluate((x) => { location.hash = x; }, h), h = court.slice(court.indexOf('#'));
    await aller(h.slice(0, 40)); await ami.locator('#mot', { hasText: 'incomplet' }).waitFor(); await aller(h.replace('#c-', '#c-A').slice(0, h.length)); await ami.waitForTimeout(200); assert.equal(await ami.locator('.cours').count(), 0);
    etat.coupe = true; await aller(h); await ami.locator('#mot', { hasText: 'connexion' }).waitFor(); etat.coupe = false; await ami.evaluate(() => { document.getElementById('mot').hidden = true; }); etat.panne = true; await aller(h); await ami.locator('#mot', { hasText: 'connexion' }).waitFor(); etat.panne = false;
    await aller(h); await ami.locator('#b-cartes').waitFor(); assert.equal(await ami.locator('.fiche').count(), 4); assert.doesNotMatch(ami.url(), /#c-/);
    const colle = await page({ sans: true, route: puter }); await colle.click('#b-photo'); await colle.fill('#colle', `Tiens : ${court}`); await colle.locator('#b-cartes').waitFor(); // collé au lieu d'être touché

    assert.match(await copier(await ouvrir(false)), /#recu-PIGE1\./, 'pas connecté : lien long');
    etat.abime = 'autre chose'; const q = await ouvrir(true); assert.match(await copier(q), /#recu-PIGE1\./, 'un lien qui se relit mal n’est pas donné'); delete etat.abime; assert.match(await copier(q), /#c-/, 'et le suivant réessaie');
    const t = await ouvrir(true), n = appels.length; etat.muet = true; const long = copier(t); while (appels.length === n) await t.waitForTimeout(50); await t.clock.fastForward(4500); assert.match(await long, /#recu-PIGE1\./, 'Puter traîne : lien long, sans bloquer');
  },
  async 'flashcards : retourner, glisser, rejouer, PDF'() {
    const p = await page({ sans: true }); await p.click('#b-ex'); await p.locator('#b-cartes').waitFor(); await vue(p, '120-cours-flashcards');
    const [pdf] = await Promise.all([p.waitForEvent('download'), p.click('#b-pdf')]), brut = fs.readFileSync(await pdf.path(), 'latin1'); assert.match(brut, /^%PDF-1\.4/); assert.match(brut, /\/Count 2/); assert.match(brut, /URI\(http\S+#recu-PIGE1\.\S+\.fin\)/);
    const debut = Number(brut.match(/startxref\n(\d+)/)[1]); assert.equal(brut.slice(debut, debut + 4), 'xref'); [...brut.slice(debut).matchAll(/^(\d{10}) 00000 n/gm)].forEach(([, o], i) => assert.ok(brut.startsWith(`${i + 1} 0 obj`, Number(o)), `objet ${i + 1}`));
    await p.click('#b-cartes'); const k = p.locator('.flash'), q = () => p.locator('.face .q').innerText(), fait = () => lire(p, '.pc'), glisser = async (dx) => { const z = await k.boundingBox(), x = z.x + z.width / 2, y = z.y + 60; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y, { steps: 5 }); await p.mouse.up(); };
    await k.click(); assert.match(await k.getAttribute('class'), /dos/); assert.equal(await p.locator('.face.dos').getAttribute('aria-hidden'), 'false'); assert.ok(await p.locator('#dit').textContent()); await vue(p, '121-flashcard-dos'); await k.click(); assert.doesNotMatch(await k.getAttribute('class'), /dos/);
    const un = await q(); await glisser(40); assert.equal(await q(), un, 'un petit glissé la laisse'); assert.doesNotMatch(await k.getAttribute('class'), /dos/, 'et ne la retourne pas');
    await glisser(150); await p.locator('.pc', { hasText: '1/10' }).waitFor(); const deux = await q(); assert.notEqual(deux, un);
    await glisser(-150); await p.waitForFunction((x) => document.querySelector('.face .q').innerText !== x, deux); assert.equal(await fait(), '1/10'); // ratée : elle reviendra
    await p.keyboard.press('ArrowRight'); await p.locator('.pc', { hasText: '2/10' }).waitFor();
    for (let i = 3; i <= 10; i++) { await p.locator('.flash:not([data-part])').waitFor(); await p.click('#b-oui'); await p.locator(i < 10 ? '.pc' : '.score', { hasText: i < 10 ? `${i}/10` : '9 sur 10' }).waitFor(); }
    assert.match(await lire(p, '.bristol'), new RegExp(deux.slice(0, 12).replace(/[?]/g, '.'))); await vue(p, '122-flashcards-fin'); await p.click('#b-encore'); await p.locator('.pc', { hasText: '0/10' }).waitFor(); await p.click('[data-f=quitter]'); await p.locator('header', { hasText: /[1-9]\d* % su/ }).waitFor();
    const h = await page({ nav: await seul(), sans: true }); await h.context().grantPermissions(['clipboard-read', 'clipboard-write']); await h.click('#b-ex'); await h.locator('#b-cartes').waitFor(); await h.click('[data-f=accueil]'); // tout se fait aussi depuis l'accueil, sans ouvrir le cours
    await h.evaluate(() => { const e = JSON.parse(localStorage.getItem('pige')); e.cours.push({ ...structuredClone(e.cours[0]), id: 'deux', titre: 'Deuxième' }, { ...structuredClone(e.cours[0]), id: 'trois', titre: 'Troisième' }); localStorage.setItem('pige', JSON.stringify(e)); }); await h.reload(); await h.locator('.rang').nth(2).waitFor(); await vue(h, '125-accueil-gestes');
    await h.locator('.rang', { hasText: 'Deuxième' }).locator('[data-f=envoyer]').click(); await h.locator('#mot', { hasText: 'Lien copié' }).waitFor(); const html = await h.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text()); assert.match(html, /Mes flashcards « Deuxième »/); assert.match(html, /#recu-PIGE1\./);
    await h.locator('.rang', { hasText: 'Deuxième' }).locator('[data-f=cartes]').click(); await h.locator('.pc', { hasText: '0/10' }).waitFor(); await h.goBack(); await h.click('#b-toutes'); await h.locator('.pc', { hasText: '0/20' }).waitFor(); await h.click('#b-oui'); await h.locator('.pc', { hasText: '1/20' }).waitFor(); await h.click('[data-f=quitter]'); await h.locator('.rang').first().waitFor();
    const n = await page({ sans: true }, [340, 640], true); await n.click('#b-ex'); await n.locator('#b-cartes').waitFor(); await vue(n, '123-cours-nuit'); await n.click('#b-cartes'); await n.locator('.flash').waitFor(); await vue(n, '124-flashcard-nuit');
  },
  async 'fiche de révision : tableau, gardée, partagée, refaite'() {
    const feuille = (n) => [{ essentiel: 'L’alphabet arabe a **28 lettres**.' }, { section: 'Les lettres', colonnes: ['Lettre', 'Nom', 'Son'], lignes: [['ب', 'bâʾ', 'b'], ['ت', 'tâʾ'], ...Array.from({ length: n }, (_, i) => [`x${i}`, '<b>nom</b>', 's'])] }, { section: 'Pièges', points: ['ب a **un point**.'] }].map((x) => JSON.stringify(x)).join('\n');
    const p = await page({ nav: await seul(), lent: 300, reps: [['une seule feuille', feuille(3)]] }); await p.click('#b-ex'); await p.click('#b-synthese'); await p.locator('[role=status]', { hasText: 'J’écris ta fiche' }).waitFor(); await p.locator('.essentiel').waitFor(); await p.locator('#b-resumer', { hasText: 'Refaire' }).waitFor(); await vue(p, '130-synthese');
    assert.equal(await p.locator('tbody tr').count(), 5); assert.equal(await p.locator('.signe').count(), 2, 'les lettres arabes en grand, pas « bâʾ »'); assert.match(await lire(p, 'tbody tr:nth-child(3)'), /<b>nom<\/b>/); assert.equal(await p.locator('tbody tr:nth-child(2) td').count(), 2, 'une case manquante reste vide');
    await p.click('[data-f=finSynthese]'); await p.click('[data-f=accueil]'); await p.click('.rang [data-f=synthese]'); await p.locator('table').waitFor(); assert.equal((await p.evaluate(() => window.appels)).length, 1, 'gardée : l’IA n’est pas redemandée'); await p.reload(); await p.locator('table').waitFor();
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await p.click('.pied [data-f=envoyer]'); await p.locator('#mot', { hasText: 'Lien copié' }).waitFor(); const lien = await p.evaluate(() => navigator.clipboard.readText());
    const q = await page({ sans: true }, [340, 640], true); await q.click('#b-ex'); await q.click('#b-synthese'); await q.locator('#b-gratuit').waitFor(); assert.equal(await q.locator('#b-resumer, table').count(), 0); // sans IA : se connecter
    await q.evaluate((h) => { location.hash = h; }, lien.slice(lien.indexOf('#'))); await q.locator('#b-cartes').waitFor(); await q.click('#b-synthese'); await q.locator('table').waitFor(); await vue(q, '131-synthese-nuit'); assert.equal(await q.evaluate(() => JSON.parse(localStorage.getItem('pige')).cours.length), 1, 'la fiche rejoint le cours déjà là');
    await q.evaluate(() => { window.print = () => { window.imprime = true; }; }); await q.click('[data-f=imprimer]'); assert.ok(await q.evaluate(() => window.imprime)); await q.emulateMedia({ media: 'print' }); assert.ok(!(await q.locator('.pied').isVisible())); assert.ok(await q.locator('table').isVisible());
    const r = await page({ panne: 'rate_limited', rep: '' }); await r.click('#b-ex'); await r.click('#b-synthese'); await r.locator('[role=alert]', { hasText: 'Limite' }).waitFor(); assert.equal(await lire(r, '#b-resumer'), 'Faire ma fiche');
  },
  async 'fiche de révision : changer de cours ou supprimer pendant que l’IA écrit'() {
    const { coder } = await import('../revision.js'), long = 'Anticonstitutionnellement'.repeat(3);
    const code = await coder({ titre: 'Cours B', fiches: [{ id: 'f1', titre: 'F', points: ['p'] }], questions: [{ id: 'q1', fiche: 'f1', q: 'Q ?', r: 'R', faux: ['a', 'b'] }], doutes: [], synthese: { essentiel: '<img src=x onerror=alert(1)>Idée B', parties: [{ titre: '<i>B</i>', colonnes: ['a', 'b', 'c', 'd', 'e'], lignes: [[long, long, long, long, long]] }] } });
    const A = [{ essentiel: 'Idée A' }, ...Array.from({ length: 6 }, (_, i) => ({ section: `A${i}`, points: ['a'] }))].map((x) => JSON.stringify(x)).join('\n');
    const p = await page({ lent: 400, reps: [['une seule feuille', A]] }, [340, 640]); await p.click('#b-ex'); await p.evaluate(() => { location.hash = 'ajout'; }); await p.fill('#colle', `https://x/#recu-${code}.fin`); await p.locator('#mot', { hasText: 'Cours B' }).waitFor(); await p.click('[data-f=accueil]');
    const fiche = (nom) => p.locator('.rang', { hasText: nom }).locator('[data-f=synthese]');
    await fiche('photosynthèse').click(); await p.locator('.essentiel', { hasText: 'Idée A' }).waitFor(); await p.click('[data-f=finSynthese]'); await p.click('[data-f=accueil]'); await fiche('Cours B').click();
    await p.locator('#mot', { hasText: 'Ta fiche de révision est prête' }).waitFor(); assert.match(await lire(p, '.essentiel'), /Idée B/, 'la fiche du cours B reste celle du cours B'); assert.equal(await p.locator('#synthese img, #synthese i').count(), 0); await vue(p, '132-synthese-large');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'un tableau trop large défile dans son cadre');
    await p.click('[data-f=finSynthese]'); await p.click('[data-f=accueil]'); await fiche('photosynthèse').click(); await p.click('#b-resumer'); await p.locator('[role=status]', { hasText: 'J’écris ta fiche' }).waitFor(); await p.click('[data-f=finSynthese]'); await p.click('[data-f=supprimer]'); await p.locator('#mot', { hasText: 'supprimé' }).waitFor();
    await p.waitForTimeout(3500); assert.doesNotMatch(await p.locator('#mot').innerText().catch(() => ''), /prête/, 'le cours n’est plus là : rien à annoncer'); assert.equal(await p.locator('.rang').count(), 1);
  },
  async 'exercice : indice, étapes, réponse, un autre'() {
    const exo = (n) => JSON.stringify({ enonce: `Exercice ${n}.\nUne plante absorbe **12** CO₂.`, etapes: ['Regarde le bilan.', '12 ÷ 6 = 2', 'Donc 2 glucoses.'], reponse: `2 molécules de glucose (${n})` });
    const p = await page({ lent: 400, reps: [['deja_faits', exo(2)], ['exercice corrigé', exo(1)]] }); await p.click('#b-ex'); await p.locator('#b-exo').click(); await p.locator('[role=status]', { hasText: 'J’invente' }).waitFor(); await p.locator('#b-etape').waitFor(); await vue(p, '100-exercice');
    assert.equal(await lire(p, '#b-etape'), 'Un indice'); assert.doesNotMatch(await lire(p, '.copie'), /Regarde le bilan|glucose/); await p.click('#b-etape'); assert.match(await lire(p, '.copie'), /Regarde le bilan/); assert.doesNotMatch(await lire(p, '.copie'), /12 ÷ 6/);
    await p.fill('#brouillon', 'mon calcul'); await p.click('[data-f=finExo]'); await p.click('#b-exo'); assert.equal(await p.inputValue('#brouillon'), 'mon calcul'); await p.reload(); await p.locator('#brouillon').waitFor(); assert.equal(await p.inputValue('#brouillon'), 'mon calcul'); // rien ne se perd en quittant
    await p.click('#b-etape'); await p.click('#b-etape'); assert.equal(await lire(p, '#b-etape'), 'Voir la réponse'); await p.click('#b-etape'); assert.match(await lire(p, '#rep'), /2 molécules de glucose \(1\)/); await vue(p, '101-exercice-fini');
    await p.locator('[data-f=autre][data-id=difficile]').click(); await p.locator('.enonce', { hasText: 'Exercice 2' }).waitFor(); const a = (await p.evaluate(() => window.appels)).at(-1).prompt; assert.match(a, /plus difficile que le dernier/); assert.match(a, /- Exercice 1/);
    await p.click('#b-tout'); assert.equal(await p.locator('.copie ol li').count(), 3); await p.locator('#rep').waitFor();
    const q = await page({ rep: 'désolé' }); await q.click('#b-ex'); await q.click('#b-exo'); await q.locator('[role=alert]', { hasText: 'Réessaie' }).waitFor(); await q.locator('#b-autre').waitFor();
    const v = await page({ lent: 3000 }); await v.click('#b-ex'); await v.click('#b-exo'); await v.locator('.copie [role=status]').waitFor(); await v.click('[data-f=finExo]'); await v.locator('#b-exo').waitFor(); // partir pendant l'attente
  },
  async 'réponse rédigée : note, remarques, deuxième essai'() {
    const sujet = JSON.stringify({ enonce: 'Explique pourquoi une plante a besoin de lumière.', etapes: ['énergie', 'chlorophylle'], reponse: 'La lumière apporte l’énergie.' }), note = JSON.stringify({ note: 12.5, bien: ['Tu cites la <b>chlorophylle</b>.'], manque: ['Le glucose.'], conseil: 'Finis par une phrase de bilan.' });
    const p = await page({ reps: [['Tu es professeur', note], ['sujet de réponse rédigée', sujet]] }); await p.click('#b-ex'); await p.click('#b-redac'); await p.locator('#brouillon').waitFor(); assert.ok(await p.locator('#b-noter').isDisabled()); assert.doesNotMatch(await lire(p, '.copie'), /apporte l’énergie/);
    await p.fill('#brouillon', 'La chlorophylle capte la lumière.'); await vue(p, '102-redaction'); await p.click('#b-noter'); await p.locator('.note20').waitFor(); assert.equal((await lire(p, '.note20')).replace(/\s/g, ''), '12,5/20'); assert.equal(await p.locator('.copie b').count(), 0); await vue(p, '103-redaction-notee');
    const a = (await p.evaluate(() => window.appels)).at(-1).prompt; assert.match(a, /<copie>\nLa chlorophylle capte/); assert.match(a, /- énergie/);
    await p.click('#b-reprendre'); assert.equal(await p.inputValue('#brouillon'), 'La chlorophylle capte la lumière.'); assert.match(await lire(p, '.copie'), /Le glucose/); assert.equal(await p.locator('.note20').count(), 0); await p.click('#b-noter'); await p.locator('.note20').waitFor();
    const s = await page({ reps: [['Tu es professeur', note], ['sujet de réponse rédigée', sujet]] }, [340, 640], true); await s.click('#b-ex'); await vue(s, '104-petit-modes'); await s.click('#b-redac'); await s.fill('#brouillon', 'x'); await s.click('#b-noter'); await s.locator('.note20').waitFor(); await vue(s, '105-petit-note');
  },
  async 'partir ne fait rien perdre : contrôle blanc, rédaction'() {
    const sujet = JSON.stringify({ enonce: 'Explique la photosynthèse.', etapes: ['énergie'], reponse: 'La lumière.' }), exo = JSON.stringify({ enonce: 'Calcule.', etapes: ['Indice.'], reponse: '2' });
    const p = await page({ reps: [['sujet de réponse rédigée', sujet], ['exercice corrigé', exo]] }); await p.click('#b-ex'); await p.click('#b-blanc'); await p.locator('#copie').waitFor();
    await p.click('[data-f=finBlanc]'); await p.locator('#b-blanc').waitFor(); assert.ok(await p.locator('#mot').isHidden()); // copie vide : rien à garder
    await p.click('#b-blanc'); await p.locator('#copie').waitFor(); const ordre = await p.locator('legend').allInnerTexts(); await p.locator('.copie li input[type=radio]').nth(1).check(); await p.locator('.copie li input[type=text]').first().fill('ma "réponse"');
    const saisi = async () => { await p.locator('#copie').waitFor(); return p.evaluate(() => [...new FormData(document.getElementById('copie'))].filter(([, v]) => v)); }; const avant = await saisi(); assert.equal(avant.length, 2);
    await p.click('[data-f=finBlanc]'); assert.match(await lire(p, '#mot'), /Copie gardée/); await p.reload(); await p.locator('#b-blanc').click(); assert.deepEqual(await saisi(), avant); assert.deepEqual(await p.locator('legend').allInnerTexts(), ordre);
    await p.reload(); await p.locator('#copie').waitFor(); assert.deepEqual(await saisi(), avant); await p.goBack(); await p.locator('#b-blanc').waitFor(); await p.click('#b-blanc'); assert.deepEqual(await saisi(), avant);
    await p.click('#b-rendre'); await p.click('#b-rendre'); await p.locator('.note20').waitFor(); await p.click('#b-fin'); await p.click('#b-blanc'); assert.deepEqual(await saisi(), []); await p.click('[data-f=finBlanc]'); // rendue : la suivante est neuve
    await p.click('#b-redac'); await p.fill('#brouillon', 'dix lignes'); await p.click('[data-f=finExo]'); await p.click('#b-exo'); await p.fill('#brouillon', 'calcul'); await p.click('[data-f=finExo]'); await p.reload();
    await p.click('#b-redac'); assert.equal(await p.inputValue('#brouillon'), 'dix lignes'); await p.click('[data-f=finExo]'); await p.click('#b-exo'); assert.equal(await p.inputValue('#brouillon'), 'calcul');
  },
  async 'faire relire le cours'() {
    const p = await page({ lent: 400, reps: [['Relis ces fiches', '{"doute":"Fiche 1 : <i>faux</i>."}\n{"doute":"Question 2 : faux aussi."}']] }); await p.click('#b-ex'); await p.click('#b-relire'); await p.locator('#b-relire', { hasText: 'Je relis' }).waitFor(); await p.locator('.note li').nth(1).waitFor(); assert.match(await lire(p, '#mot'), /2 points à vérifier/); assert.match(await lire(p, '.note'), /<i>faux/); await vue(p, '109-relu');
    assert.match((await p.evaluate(() => window.appels)).at(-1).prompt, /Bonne réponse : Dans les chloroplastes Mauvaises réponses : Dans le noyau ;/); await p.click('[data-f=vuDoutes]'); assert.equal(await p.locator('.note').count(), 0);
    const q = await page({ reps: [['Relis ces fiches', '{"titre":"juste"}']] }); await q.click('#b-ex'); await q.click('#b-relire'); await q.locator('#mot', { hasText: 'aucune erreur' }).waitFor(); assert.equal(await q.locator('.note').count(), 0);
  },
  async 'cours de langue : chaque langue avec son accent'() {
    const rep = '{"titre":"Le prétérit","matiere":"Anglais","langue":"en-GB"}\n{"fiche":"Irréguliers","points":["Le verbe **go** donne **went**.","I went home : je suis rentré."],"etranger":["go","went","I went home"]}\n{"q":"Prétérit de go ?","r":"went","faux":["goed","gone","goes"],"pourquoi":"","de":1}';
    const p = await page({ rep }); const voix = (l) => p.evaluate((l) => { window.dits = []; Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u) => window.dits.push([u.text, u.lang]), cancel() {}, getVoices: () => l.map((lang) => ({ lang })) } }); }, l);
    await voix(['fr-FR', 'en-US']); await p.click('#b-photo'); await p.fill('#colle', 'prétérit'); await p.click('#b-faire'); await p.locator('#b-voix').click();
    assert.deepEqual(await p.evaluate(() => window.dits), [['Irréguliers', 'fr-FR'], ['Le verbe', 'fr-FR'], ['go', 'en-GB'], ['donne', 'fr-FR'], ['went', 'en-GB'], ['I went home', 'en-GB'], [': je suis rentré.', 'fr-FR']]);
    await p.click('#b-voix'); await voix(['fr-FR']); await p.click('#b-voix'); assert.deepEqual([...new Set((await p.evaluate(() => window.dits)).map((x) => x[1]))], ['fr-FR']); // pas de voix anglaise ici
  },
  async 'écouter les fiches'() {
    const p = await page(); await p.evaluate(() => { const d = (window.dits = []); let file = []; Object.defineProperty(window, 'speechSynthesis', { value: { speak: (u) => file.push(u), cancel: () => { file = []; window.coupe = (window.coupe ?? 0) + 1; } } }); window.avancer = () => { const u = file.shift(); if (!u) return false; d.push(u.text); u.onstart?.(); u.onend?.(); return true; }; });
    await p.click('#b-ex'); await p.click('#b-voix'); assert.equal(await lire(p, '#b-voix'), 'Arrêter la lecture'); for (let i = 0; i < 6; i++) await p.evaluate(() => window.avancer()); assert.equal(await p.locator('.lue').count(), 1); assert.match(await lire(p, '.lue h2'), /Ce qui entre/); await vue(p, '106-ecoute');
    const d = await p.evaluate(() => window.dits); assert.equal(d[0], 'Le principe'); assert.match(d[4], /CO2 .* donne C6H12O6/); assert.doesNotMatch(d.join(), /\*/);
    await p.click('#b-voix'); assert.equal(await p.locator('.lue').count(), 0); assert.equal(await p.evaluate(() => window.avancer()), false); await p.click('#b-voix'); await p.evaluate(() => { while (window.avancer()); }); assert.equal(await lire(p, '#b-voix'), 'Écouter les fiches'); // finie toute seule
    await p.click('#b-voix'); await p.click('[data-f=accueil]'); await p.locator('.cours').waitFor(); assert.equal(await p.evaluate(() => window.avancer()), false);
    const q = await page({}); await q.evaluate(() => Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {} } })); await q.click('#b-ex'); await q.click('#b-voix'); await q.clock.runFor(5100); await q.locator('#mot', { hasText: 'pas de voix' }).waitFor(); // appareil muet
  },
  async 'série de jours'() {
    const p = await page(); await p.click('#b-ex'); await p.locator('#b-go').waitFor(); await p.click('[data-f=accueil]'); await p.locator('.cours').waitFor(); assert.equal(await p.locator('.serie').count(), 0);
    const jour = async (n) => { await p.clock.runFor(1500); await p.clock.fastForward(n * 24 * 3600000); await p.reload(); await p.waitForSelector('h1'); };
    const une = async () => { await p.click('.cours'); await p.click('#b-go'); await repondre(p, false); await p.click('[data-f=quitter]'); await p.click('[data-f=accueil]'); await p.locator('.serie').waitFor(); };
    await une(); assert.match(await lire(p, '.serie'), /^1 jour d’affilée/); await jour(1); assert.match(await lire(p, '.serie'), /1 jour d’affilée. Révise aujourd’hui/); await une(); assert.match(await lire(p, '.serie'), /^2 jours d’affilée/); assert.equal(await p.locator('.serie .fait').count(), 2); await vue(p, '107-serie');
    await p.click('.cours'); await p.click('[data-f=supprimer]'); await p.click('#b-ex'); await p.click('[data-f=accueil]'); assert.match(await lire(p, '.serie'), /^2 jours/); // supprimer un cours ne la casse pas
    await jour(3); assert.match(await lire(p, '.serie'), /Nouvelle série/);
  },
  async 'site : tout sauf l’IA marche sans internet'() {
    const p = await page({ sans: true, horsLigne: true }); await p.evaluate(() => navigator.serviceWorker.ready); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); await p.evaluate(() => localStorage.setItem('pige-ia', JSON.stringify({ prefere: 'mistral', cles: { mistral: 'x' } })));
    await p.goto(p.url().replace(/#.*/, '?code=secret')); await p.goto(p.url().replace(/\?.*/, '')); await p.locator('.cours').waitFor(); const gardes = await p.evaluate(async () => (await (await caches.open('pige-1')).keys()).map((r) => r.url)); assert.ok(gardes.length >= 8); assert.doesNotMatch(gardes.join(), /secret/);
    await p.context().setOffline(true); await p.reload(); await p.locator('.cours').waitFor(); await p.click('.cours'); await p.locator('.fiche').first().waitFor(); await p.click('#b-go'); await repondre(p, true); await p.click('[data-f=quitter]'); await p.click('#b-blanc'); await p.locator('#copie').waitFor(); await p.click('[data-f=finBlanc]');
    await p.click('#b-exo'); await p.locator('[role=alert]', { hasText: 'hors ligne' }).waitFor(); await vue(p, '108-hors-ligne'); await p.context().setOffline(false);
  },
  async 'synchro entre deux appareils'() {
    const p = await page(); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); await p.clock.runFor(1500);
    const id = await p.evaluate(() => Object.keys(docs)[0]); assert.ok(id);
    await p.evaluate((id) => { const c = JSON.parse(docs[id].json); c.questions[0].n = 2; c.questions[0].vu = Date.now() + 9; docs[id] = { json: JSON.stringify(c) }; docs.b = { json: JSON.stringify({ ...c, id: 'b', titre: 'Du téléphone' }) }; envoyer(); }, id);
    await p.evaluate(() => { location.hash = ''; }); assert.equal(await p.locator('.cours').count(), 2); assert.match(await lire(p, '.rayon'), /Du téléphone/);
    await p.evaluate(() => { delete docs.b; envoyer(); }); await p.clock.runFor(1500); assert.equal(await p.locator('.cours').count(), 1, 'supprimé ailleurs, supprimé ici');
    await p.click('.cours'); await p.click('[data-f=supprimer]'); await p.clock.runFor(1500); assert.deepEqual(await p.evaluate(() => Object.keys(docs)), []);
  },
  async 'ordinateur, clavier, thème sombre, 340 px'() {
    const p = await page({}, [1280, 800]); await vue(p, '20-pc-vide'); await p.click('#b-ex'); await p.locator('.fiche').first().waitFor(); await vue(p, '21-pc-cours'); await p.click('#b-go'); await vue(p, '22-pc-quiz');
    await p.locator('.choix button').first().waitFor(); await p.keyboard.press('2'); await p.locator('.verdict').waitFor(); await p.keyboard.press('Enter'); await p.locator('.verdict').waitFor({ state: 'detached' });
    await p.evaluate(() => { location.hash = ''; }); await vue(p, '23-pc-accueil');
    const q = await page({}, [390, 844], true); await vue(q, '30-nuit-vide'); await q.click('#b-ex'); await q.locator('.fiche').first().waitFor(); await vue(q, '31-nuit-cours'); await q.click('#b-go'); await vue(q, '32-nuit-quiz'); await repondre(q, true); await vue(q, '33-nuit-pige'); await q.evaluate(() => { location.hash = ''; }); await vue(q, '34-nuit-accueil');
    for (const [nom, taille] of [['debout', [820, 1180]], ['couchee', [1180, 820]]]) { const t = await page({}, taille); await vue(t, `36-tablette-${nom}`); assert.ok(await t.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.vide h1')); return r.getBoundingClientRect().right <= Math.min(...[...document.querySelectorAll('.vide .scene *')].map((x) => x.getBoundingClientRect()).filter((x) => x.width).map((x) => x.left)); }), 'le titre passe sous la feuille'); await t.click('#b-ex'); await t.locator('.fiche').first().waitFor(); await vue(t, `37-tablette-${nom}`); await t.click('#b-go'); await vue(t, `38-tablette-${nom}`); }
    const r = await page({}, [340, 640]); await vue(r, '40-petit'); await r.click('#b-ex'); await r.locator('.fiche').first().waitFor(); await vue(r, '41-petit-cours'); await r.click('#b-go'); await vue(r, '42-petit-quiz');
  },
};
const res = await Promise.all(Object.entries(pas).map(async ([nom, f]) => { try { await f(); console.log('ok  ', nom); return true; } catch (e) { console.log('RATÉ', nom, '\n', e.stack?.split('\n').slice(0, 12).join('\n')); return false; } }));
await Promise.all([nav, ...autres].map((n) => n.close())); srv.close();
if (erreurs.length) console.log('Erreurs de page :', [...new Set(erreurs)]);
process.exitCode = res.every(Boolean) && !erreurs.length ? 0 : 1;
