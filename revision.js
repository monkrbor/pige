// Logique de révision, sans écran : lecture de la réponse de Claude, niveaux, séances, fusion entre appareils.
const PAS = [0, 1, 3, 7, 16, 35]; // jours d'attente selon le niveau
const POIDS = [0, 0.4, 0.6, 0.8, 0.9, 1];
export const NIVEAU_MAX = PAS.length - 1;
export const jour = (t, plus = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime(); };

const texte = (x, max = 400) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const nu = (s) => s.replaceAll('**', '').toLowerCase();

// Un objet JSON par ligne : on lit ce qui est complet, au fil de l'eau comme après une coupure.
// Une autre IA peut étaler un objet sur plusieurs lignes, en faire un tableau, ou tout coller sur une ligne.
export function lire(brut, fiches = []) {
  const c = { titre: '', matiere: '', fiches: [...fiches], questions: [], doutes: [] };
  let tampon = '';
  for (const brute of brut.replace(/\}[\s,]*\{(?=\s*")/g, '}\n{').split('\n')) {
    const ligne = brute.trim().replace(/^\[\s*(?=\{)/, '');
    if (ligne.startsWith('{')) tampon = ligne; else if (tampon) tampon += ligne; else continue;
    let o; try { o = JSON.parse(tampon.replace(/\}[\],\s]*$/, '}')); } catch { continue; }
    tampon = '';
    if (texte(o.fiche) && Array.isArray(o.points)) {
      const points = o.points.map((p) => texte(p)).filter(Boolean).slice(0, 8);
      const mots = [...new Set((Array.isArray(o.etranger) ? o.etranger : []).map((x) => nu(texte(x))))].filter((x) => /\p{L}/u.test(x)).slice(0, 40);
      if (points.length) c.fiches.push({ id: `f${c.fiches.length}`, titre: texte(o.fiche, 120), points, ...(mots.length && { mots }) });
    } else if (texte(o.q) && texte(o.r)) {
      const r = texte(o.r), faux = [...new Set((Array.isArray(o.faux) ? o.faux : []).map((x) => texte(x)).filter((x) => x && nu(x) !== nu(r)))].slice(0, 3);
      const f = c.fiches[(Number(o.de) || 0) - 1] ?? c.fiches.at(-1);
      c.questions.push({ id: `q${c.questions.length}`, fiche: f?.id ?? null, q: texte(o.q), r, faux: faux.length >= 2 ? faux : [], pourquoi: texte(o.pourquoi), n: 0, du: 0, vu: 0 });
    } else if (texte(o.section)) { // fiche de révision : des tableaux, ou des points
      const colonnes = (Array.isArray(o.colonnes) ? o.colonnes : []).map((x) => texte(x, 60)).slice(0, 5), lignes = (Array.isArray(o.lignes) ? o.lignes : []).map((l) => colonnes.map((_, i) => texte(l?.[i], 200))).filter((l) => l.some(Boolean)).slice(0, 80);
      const points = (Array.isArray(o.points) ? o.points : []).map((p) => texte(p)).filter(Boolean).slice(0, 8), titre = texte(o.section, 120);
      if (lignes.length || points.length) (c.synthese ??= { parties: [] }).parties.push({ titre, ...(lignes.length ? { colonnes, lignes } : { points }) });
    } else if (texte(o.essentiel)) c.synthese = { parties: [], ...c.synthese, essentiel: texte(o.essentiel) };
    else if (texte(o.titre)) { c.titre = texte(o.titre, 90); c.matiere = texte(o.matiere, 40); if (/^(?!fr)[a-z]{2}(-[A-Z]{2})?$/.test(o.langue)) c.langue = o.langue; }
    else if (texte(o.doute)) c.doutes.push(texte(o.doute));
  }
  return c;
}

// « la **sève brute** monte » → [['la ', false], ['sève brute', true], [' monte', false]]
export const morceaux = (s) => s.split('**').map((m, i, t) => [m, i % 2 === 1 && i < t.length - 1]).filter(([m]) => m);

// Bonne réponse à une question due : elle monte d'un niveau. En avance : rien ne bouge. Raté : retour au début.
export function repondre(q, ok, now) {
  if (!ok) return { ...q, n: 0, du: now, vu: now };
  if (q.du > now) return { ...q, vu: now };
  const n = Math.min(q.n + 1, NIVEAU_MAX);
  return { ...q, n, du: jour(now, PAS[n]), vu: now };
}

// Date du contrôle, « 2027-01-15 » : elle se lit dans le fuseau de l'élève.
export const dateDe = (s) => { const [a, m, j] = s.split('-'); return new Date(a, m - 1, j).getTime(); };
export const aVenir = (c, now) => !!c.controle && dateDe(c.controle) >= jour(now);
// Rien n'attend au-delà de la veille du contrôle. La veille et le jour même : tout ce qui n'a pas encore été vu dans la journée.
// Se calcule à la lecture, sans toucher au planning : changer ou enlever la date ne laisse pas de trace.
export function viser(q, controle, now) {
  if (!aVenir({ controle }, now)) return q;
  const veille = Math.max(jour(dateDe(controle), -1), jour(now));
  return q.du > veille && (veille > now || q.vu < veille) ? { ...q, du: veille } : q;
}

// Contrôle blanc : une réponse écrite est juste à la casse, aux accents et à l'article près. Le reste, l'élève le juge.
const simple = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('**', '').replace(/[−–]/g, '-').replace(/’/g, "'").trim().replace(/^(les? |la |l'|une? |des )/, '').replace(/[\s.]+$/, '').replace(/\s+/g, '');
export const pareil = (a, b) => !!simple(a) && simple(a) === simple(b);
export const note = (bon, total) => Math.round((40 * bon) / total) / 2;

export const dues = (qs, now) => qs.filter((q) => q.du <= now);

// Les ratées d'abord, puis les plus fragiles, puis les neuves dans l'ordre du cours.
export function seance(qs, now, max = 12) {
  const rang = (q) => (q.vu ? q.n : 0.5), d = dues(qs, now);
  return (d.length ? d : [...qs]).map((q, i) => [q, i]).sort(([a, i], [b, j]) => rang(a) - rang(b) || i - j).slice(0, max).map(([q]) => q.id);
}
// Ratée : elle revient trois questions plus tard.
export const suite = (file, ok) => { const [x, ...reste] = file; if (!ok) reste.splice(3, 0, x); return reste; };

export const maitrise = (qs) => (qs.length ? Math.round((qs.reduce((s, q) => s + POIDS[q.n], 0) / qs.length) * 100) : 0);
export const prochaine = (qs) => (qs.length ? Math.min(...qs.map((q) => q.du)) : null);

export function melanger(t, hasard = Math.random) {
  const a = [...t];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(hasard() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Deux appareils : le texte vient de la dernière modification, la progression de chaque question du dernier passage.
export function fusionner(a, b) {
  const [recent, autre] = a.maj >= b.maj ? [a, b] : [b, a], v = new Map(autre.questions.map((q) => [q.id, q]));
  const jours = [...new Set([...(a.jours ?? []), ...(b.jours ?? [])])].sort().slice(-400);
  return { ...recent, ...(jours.length && { jours }), questions: recent.questions.map((q) => { const w = v.get(q.id); return w && w.vu > q.vu ? { ...q, n: w.n, du: w.du, vu: w.vu } : q; }) };
}

// Série : les jours travaillés d'affilée. Aujourd'hui pas encore fait ne la casse pas.
export const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const cocher = (jours = [], now) => (jours.includes(iso(now)) ? jours : [...jours, iso(now)].slice(-400));
export function serie(jours, now) { const v = new Set(jours), debut = v.has(iso(now)) ? 0 : -1; let n = 0; while (v.has(iso(jour(now, debut - n)))) n++; return n; }

// Une voix de synthèse lit mal les symboles : on les dit en toutes lettres.
const DIRE = { '→': ' donne ', '×': ' fois ', '÷': ' divisé par ', '√': ' racine de ', '≤': ' inférieur ou égal à ', '≥': ' supérieur ou égal à ', '≠': ' différent de ', '≈': ' environ ', '=': ' égale ', '²': ' au carré ', '³': ' au cube ', '−': ' moins ', '/': ' sur ' };
export const aDire = (x) => x.replaceAll('**', '').replace(/[₀-₉]/g, (c) => c.charCodeAt(0) - 0x2080).replace(/[→×÷√≤≥≠≈=²³−]|(?<=\d)\/(?=\d)/g, (c) => DIRE[c]).replace(/\s+/g, ' ').trim();
// Cours de langue : « Le verbe go donne went » → [['Le verbe', 'fr-FR'], ['go', 'en-GB'], ['donne', 'fr-FR'], ['went', 'en-GB']]
export function aLire(t, mots, langue) {
  const net = t.replaceAll('**', ''); if (!langue || !mots?.length) return [[aDire(net), 'fr-FR']];
  const un = [...mots].sort((a, b) => b.length - a.length).map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return net.split(new RegExp(`(?<![\\p{L}\\p{N}])(${un})(?![\\p{L}\\p{N}])`, 'giu')).map((x, i) => (i % 2 ? [x, langue] : [aDire(x), 'fr-FR'])).filter(([x]) => /[\p{L}\p{N}]/u.test(x));
}

// Exercice, sujet de rédaction et note : un seul objet JSON, parfois entouré de texte.
const objet = (brut) => { try { return JSON.parse(brut.slice(brut.indexOf('{'), brut.lastIndexOf('}') + 1).replace(/\s+/g, ' ')); } catch { return null; } };
const long = (x, max = 3000) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim().slice(0, max) : '');
const liste = (x) => (Array.isArray(x) ? x : []).map((y) => long(y, 800)).filter(Boolean).slice(0, 8);
export function lireExo(brut) { const o = objet(brut), e = { enonce: long(o?.enonce), etapes: liste(o?.etapes), reponse: long(o?.reponse) }; return e.enonce && e.etapes.length && e.reponse ? e : null; }
export function lireNote(brut) {
  const o = objet(brut), n = parseFloat(String(o?.note ?? '').replace(',', '.'));
  return Number.isFinite(n) ? { sur20: Math.round(Math.min(20, Math.max(0, n)) * 2) / 2, bien: liste(o.bien), manque: liste(o.manque), conseil: long(o.conseil, 600) } : null;
}

// Un cours tient dans un code, mis au bout d'un lien. À l'arrivée il passe par lire(), comme une réponse d'IA : rien d'autre n'entre.
const passer = async (octets, flux) => new Uint8Array(await new Response(new Blob([octets]).stream().pipeThrough(flux)).arrayBuffer());
export const CODE = /PIGE1\.([A-Za-z0-9!/-]+)/; // « ! » : les messages envoyés avant les liens. Sans _ ni * : les messageries en font de l'italique
export async function coder(c) {
  const lignes = [{ titre: c.titre, matiere: c.matiere, langue: c.langue }, ...c.fiches.map((f) => ({ fiche: f.titre, points: f.points, etranger: f.mots })), ...(c.synthese ? [{ essentiel: c.synthese.essentiel }, ...c.synthese.parties.map(({ titre, ...p }) => ({ section: titre, ...p }))] : []), ...c.questions.map((q) => ({ q: q.q, r: q.r, faux: q.faux, pourquoi: q.pourquoi, de: c.fiches.findIndex((f) => f.id === q.fiche) + 1 }))].map((o) => JSON.stringify(o)).join('\n');
  return `PIGE1.${btoa(Array.from(await passer(new TextEncoder().encode(lignes), new CompressionStream('deflate-raw')), (o) => String.fromCharCode(o)).join('')).replaceAll('+', '-').replaceAll('=', '')}`;
}
export async function decoder(texte) {
  const b = atob(texte.match(CODE)[1].replaceAll('-', '+').replaceAll('!', '/')), c = lire(new TextDecoder().decode(await passer(Uint8Array.from(b, (x) => x.charCodeAt(0)), new DecompressionStream('deflate-raw'))).slice(0, 300000));
  if (!c.fiches.length) throw new Error('vide'); return c;
}

export const enTexte = (c) => [c.titre, ...c.fiches.map((f) => [f.titre, ...f.points.map((p) => `- ${p.replaceAll('**', '')}`)].join('\n'))].join('\n\n');
