import assert from 'node:assert/strict';
import * as R from '../revision.js';
import { EXEMPLE } from '../exemple.js';
const eq = assert.deepEqual, H = 3600000, T = new Date(2027, 2, 27, 18, 30).getTime(); // veille du changement d'heure

// Lecture : complète, en cours d'écriture, et avec du bruit autour.
const c = R.lire(EXEMPLE);
eq([c.titre, c.matiere, c.fiches.length, c.questions.length], ['La photosynthèse', 'SVT', 4, 10]);
eq(c.questions[1].fiche, 'f1'); eq(c.questions[2].faux, []);
for (let i = 0; i < EXEMPLE.length; i += 97) assert.ok(R.lire(EXEMPLE.slice(0, i)).fiches.length <= 4);
const sale = R.lire('```json\n{"fiche":"A","points":["x","",null,{"a":1}]},\nVoici :\n{"q":"Q","r":"Oui","faux":["oui","Non","Non","**Oui**"],"de":99}\n{"q":"sans réponse"}\n{"doute":"mot illisible"}\n[1]\nnull\n```');
eq(sale.fiches, [{ id: 'f0', titre: 'A', points: ['x'] }]);
eq([sale.questions.length, sale.questions[0].faux, sale.questions[0].fiche, sale.doutes], [1, [], 'f0', ['mot illisible']]); // un seul leurre valable : question ouverte
const objets = EXEMPLE.split('\n').map((l) => JSON.parse(l)); // les façons de répondre des autres IA
for (const v of [JSON.stringify(objets, null, 2), JSON.stringify(objets), objets.map((o) => JSON.stringify(o, null, 2)).join('\n'), '```json\n' + EXEMPLE + '\n```\nBonne révision !', EXEMPLE.replaceAll('\n', ' ')]) eq(R.lire(v), c);
eq(R.lire('{"q":"un "mauvais" guillemet","r":"x"}\n{"fiche":"A","points":["x"]}').fiches.length, 1); // une ligne cassée n'emporte pas la suivante
eq(R.morceaux('la **sève brute** monte'), [['la ', false], ['sève brute', true], [' monte', false]]);
eq(R.morceaux('2 ** 3'), [['2 ', false], [' 3', false]]);

// Niveaux : les jours sont ceux du calendrier, même quand l'heure change.
const q = c.questions[0], q1 = R.repondre(q, true, T);
eq([q1.n, q1.du], [1, new Date(2027, 2, 28).getTime()]);
eq(R.repondre(q1, true, T + H).n, 1); // revue en avance : pas de points gagnés
const q2 = R.repondre(q1, true, T + 24 * H); eq([q2.n, q2.du], [2, new Date(2027, 2, 31).getTime()]);
const rate = R.repondre(q2, false, T + 30 * H); eq([rate.n, R.dues([rate], T + 30 * H).length], [0, 1]);
let x = q; for (let i = 0, t = T; i < 9; i++) { x = R.repondre(x, true, t); t = x.du + H; } eq(x.n, R.NIVEAU_MAX);

// Séance : les ratées passent devant, et une question ratée revient trois tours plus tard.
const qs = c.questions.map((e, i) => (i === 7 ? { ...e, vu: 5 } : i === 0 ? { ...e, vu: 5, n: 2 } : e)), s = R.seance(qs, T);
eq([s[0], s[1], s.at(-1)], ['q7', 'q1', 'q0']); eq(R.seance(qs, T, 3).length, 3);
eq(R.seance([{ ...q, du: T + H }], T).length, 1); // rien à revoir : entraînement libre
eq(R.suite(['a', 'b', 'c', 'd', 'e'], false), ['b', 'c', 'd', 'a', 'e']); eq(R.suite(['a'], false), ['a']); eq(R.suite(['a', 'b'], true), ['b']);
eq([R.maitrise([]), R.maitrise([q]), R.maitrise([q1]), R.maitrise([x])], [0, 0, 40, 100]);
eq(R.melanger([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);

// Contrôle : tout revient la veille, rien ne bouge dans le planning lui-même.
const loin = { ...q, n: 4, vu: T - 48 * H, du: new Date(2027, 3, 12).getTime() }, veille = new Date(2027, 3, 1).getTime();
eq(R.viser(loin, '2027-04-02', T).du, veille); eq(R.viser(loin, '2027-04-20', T).du, loin.du); eq(R.viser(loin, undefined, T), loin); eq(R.viser(loin, '2027-03-20', T), loin); // déjà passé
for (const d of ['2027-03-27', '2027-03-28']) { eq(R.dues([R.viser(loin, d, T)], T).length, 1); eq(R.dues([R.viser(R.repondre(R.viser(loin, d, T), true, T), d, T)], T).length, 0); } // jour J et veille : une fois, pas en boucle
eq([R.aVenir({}, T), R.aVenir({ controle: '2027-03-27' }, T), R.aVenir({ controle: '2027-03-26' }, T)], [false, true, false]);

// Contrôle blanc.
for (const [a, b] of [['la chlorophylle.', 'La Chlorophylle'], ["l'énergie", 'L’énergie'], ['Evaporation ', 'Évaporation'], ['- 3', '−3']]) assert.ok(R.pareil(a, b), a);
for (const [a, b] of [['3', '−3'], ['', ''], ['.', '.'], ['CO', 'CO₂'], ['x2', 'x²']]) assert.ok(!R.pareil(a, b), a);
eq([R.note(10, 10), R.note(0, 7), R.note(7, 10), R.note(5, 8)], [20, 0, 14, 12.5]);

// Partage : le cours arrive entier, sans la progression, même au milieu d'un message.
const code = await R.coder({ ...c, controle: '2027-04-02', questions: c.questions.map((e) => ({ ...e, n: 3, vu: T })) }); assert.match(code, /^PIGE1\.[A-Za-z0-9!/-]+$/); assert.ok(code.length < 3000, `${code.length} caractères`);
eq(await R.decoder(`Salut !\n\n${code}\nà demain`), { ...c, doutes: [] }); await assert.rejects(R.decoder(code.slice(0, 200))); eq(await R.decoder(code.replaceAll('/', '!')), { ...c, doutes: [] }); // un message d'avant les liens
eq(R.lire('{"q":"Neuve ?","r":"Oui","de":2}', c.fiches).questions[0].fiche, 'f1');

// Fiche de révision : des tableaux bien carrés, qui voyagent avec le cours.
const f = R.lire('{"essentiel":"Une idée"}\n{"section":"T","colonnes":["a","b"],"lignes":[["1"],["2","3","4"],[],"x"]}\n{"section":"P","points":["p"]}\n{"section":"vide"}').synthese;
eq(f, { parties: [{ titre: 'T', colonnes: ['a', 'b'], lignes: [['1', ''], ['2', '3'], ['x', '']] }, { titre: 'P', points: ['p'] }], essentiel: 'Une idée' });
eq((await R.decoder(await R.coder({ ...c, synthese: f }))).synthese, f); assert.equal(R.lire('{"q":"Q ?","r":"R"}').synthese, undefined);

// Série : d'affilée, sans être cassée par une journée pas finie ni par le changement d'heure.
const J = (...n) => n.map((k) => R.iso(R.jour(T, k)));
eq([[], J(0), J(-1), J(-2), J(-1, 0, 1), J(-3, -1, 0), J(-4, -3, -2, -1)].map((v) => R.serie(v, T)), [0, 1, 1, 0, 2, 2, 4]);
eq(R.cocher(R.cocher(undefined, T), T + H), [R.iso(T)]);
eq(R.aDire('Bilan : 6 CO₂ + 6 H₂O → **C₆H₁₂O₆**, x² ≤ 1/2, ou/et'), 'Bilan : 6 CO2 + 6 H2O donne C6H12O6, x au carré inférieur ou égal à 1 sur 2, ou/et');

// Cours de langue : les mots étrangers sont repérés, sans toucher au français ni couper un mot plus long.
const L = R.lire('{"titre":"T","matiere":"Anglais","langue":"en-GB"}\n{"fiche":"F","points":["**go** → went, ago"],"etranger":["Go","go","went",3,null,"…"]}'); eq([L.langue, L.fiches[0].mots], ['en-GB', ['go', 'went']]);
eq(R.aLire(L.fiches[0].points[0], L.fiches[0].mots, L.langue), [['go', 'en-GB'], ['donne', 'fr-FR'], ['went', 'en-GB'], [', ago', 'fr-FR']]);
eq(R.aLire('x = 2 (a+b)', ['(a+b)'], 'es-ES'), [['x égale 2', 'fr-FR'], ['(a+b)', 'es-ES']]); eq(R.aLire('x = 2', undefined, undefined), [['x égale 2', 'fr-FR']]);
for (const l of ['fr', 'fr-FR', 'anglais', 3]) eq('langue' in R.lire(JSON.stringify({ titre: 'T', langue: l })), false);
{ const d = await R.decoder(await R.coder({ ...L, questions: [] })); eq([d.langue, d.fiches[0].mots], ['en-GB', ['go', 'went']]); }

// Exercice et note : ce que renvoient des IA plus ou moins soignées.
const ex = { enonce: 'Calcule\n2 + 2.', etapes: ['Additionne.'], reponse: '4' };
for (const v of [JSON.stringify(ex), 'Voici :\n```json\n' + JSON.stringify(ex, null, 2) + '\n```\nBon courage']) eq(R.lireExo(v), ex);
for (const v of ['', '{', '{"enonce":"x"}', '[]', JSON.stringify({ ...ex, etapes: 'x' })]) eq(R.lireExo(v), null);
eq(R.lireNote('{"note":"13,3","bien":["a",3,null],"conseil":"b"}'), { sur20: 13.5, bien: ['a', '3'], manque: [], conseil: 'b' });
eq([R.lireNote('{"note":99}').sur20, R.lireNote('{"note":-3}').sur20, R.lireNote('{"note":"bien"}'), R.lireNote('non')], [20, 0, null, null]);

// Deux appareils : corriger une fiche ici n'efface pas le quiz fait là-bas.
const a = { ...c, maj: 9, titre: 'Corrigé' }, b = { ...c, maj: 1, questions: c.questions.map((e, i) => (i ? e : q1)) };
for (const f of [R.fusionner(a, b), R.fusionner(b, a)]) eq([f.titre, f.questions[0].n], ['Corrigé', 1]);
eq(R.fusionner({ ...a, jours: J(0) }, { ...b, jours: J(-1, 0) }).jours, J(-1, 0)); eq('jours' in R.fusionner(a, b), false);
assert.match(R.enTexte(c), /Ce qui sort\n- Du glucose, mis/);
console.log('Révision : tout est pigé.');
