import { enJpeg } from './lire-pdf.js';

// Les flashcards en PDF, sans bibliothèque : chaque page A4 est dessinée, puis posée en image dans le fichier.
// shortcut: le texte du PDF ne se sélectionne pas, passer à une police intégrée si quelqu'un veut le copier.
const L = 595, H = 842, BORD = 36, HAUT = 104, RANG = 138, PAR_PAGE = 5, ENCRE = '#18206b';
const police = (x, graisse, taille) => { x.font = `${graisse} ${taille}px Lexend, sans-serif`; };

function couper(x, texte, large) {
  const lignes = []; let ligne = '';
  for (const mot of texte.split(' ')) { const essai = ligne ? `${ligne} ${mot}` : mot; if (ligne && x.measureText(essai).width > large) { lignes.push(ligne); ligne = mot; } else ligne = essai; }
  return [...lignes, ligne];
}
// Centre des blocs [texte, graisse, taille] autour d'un point, et réduit le tout jusqu'à ce que ça tienne.
function centrer(x, blocs, cx, cy, large, haut) {
  let lignes, total;
  for (let e = 1; e > 0.35; e -= 0.05) {
    lignes = blocs.flatMap(([texte, g, t], i) => { police(x, g, t * e); return couper(x, texte, large).map((m, k) => ({ m, g, t: t * e, saut: t * e * 1.28 + (i && !k ? 7 : 0), l: x.measureText(m).width })); });
    total = lignes.reduce((s, n) => s + n.saut, 0); if (total <= haut && lignes.every((n) => n.l <= large)) break;
  }
  let y = cy - total / 2; x.textAlign = 'center';
  for (const n of lignes) { y += n.saut; police(x, n.g, n.t); x.fillText(n.m, cx, y - n.t * 0.36); }
}

function dessiner(titre, cartes, couleur, numero, pages) {
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = L * 2.4; c.height = H * 2.4; x.scale(2.4, 2.4); // 173 points par pouce : net à l'impression, assez léger pour un message
  x.fillStyle = '#fff'; x.fillRect(0, 0, L, H); x.fillStyle = ENCRE; x.textAlign = 'left';
  let t = 24; do police(x, 700, t--); while (x.measureText(titre).width > 350 && t > 9);
  x.fillText(titre, BORD, 60); police(x, 400, 10); x.fillText(`Coupe chaque ligne, plie au milieu : ta carte est prête.${pages > 1 ? `  Page ${numero} sur ${pages}` : ''}`, BORD, 80);
  x.beginPath(); x.roundRect(L - BORD - 130, 38, 130, 34, 11); x.fill(); x.fillStyle = '#fff'; x.textAlign = 'center'; police(x, 600, 12); x.fillText('Ouvrir dans Pigé', L - BORD - 65, 59.5);
  cartes.forEach(({ q, r, pourquoi }, i) => {
    const y = HAUT + i * (RANG + 7), demi = L / 2 - BORD, net = (s) => s.replaceAll('**', '').replace(/ (?=[?!:;»])|(?<=«) /g, '\u00a0'); // le « ? » ne part pas seul à la ligne
    x.save(); x.beginPath(); x.roundRect(BORD, y, demi * 2, RANG, 14); x.clip(); x.fillStyle = couleur; x.fillRect(L / 2, y, demi, RANG); x.restore();
    x.strokeStyle = ENCRE; x.lineWidth = 1.2; x.beginPath(); x.roundRect(BORD, y, demi * 2, RANG, 14); x.stroke();
    x.setLineDash([4, 4]); x.beginPath(); x.moveTo(L / 2, y); x.lineTo(L / 2, y + RANG); x.stroke(); x.setLineDash([]);
    x.fillStyle = ENCRE; centrer(x, [[net(q), 600, 15]], BORD + demi / 2, y + RANG / 2, demi - 36, RANG - 26);
    centrer(x, [[net(r), 700, 16], ...(pourquoi ? [[net(pourquoi), 400, 10.5]] : [])], L / 2 + demi / 2, y + RANG / 2, demi - 36, RANG - 26);
  });
  return c;
}

export async function enPdf(titre, cartes, couleur, lien) {
  const tout = titre + cartes.map((k) => k.q + k.r + k.pourquoi).join('');
  await Promise.all([400, 600, 700].map((g) => document.fonts.load(`${g} 20px Lexend`, tout))).catch(() => {}); // hors ligne : la police du téléphone
  const pages = Math.ceil(cartes.length / PAR_PAGE), bouts = [], places = []; let taille = 0;
  const poser = (...b) => b.forEach((o) => { bouts.push(o); taille += o.size ?? o.length; }); // tout le texte du fichier est en ASCII : une lettre, un octet
  const objet = (...b) => { places.push(taille); poser(`${places.length} 0 obj\n`, ...b, '\nendobj\n'); };
  poser('%PDF-1.4\n'); objet('<</Type/Catalog/Pages 2 0 R>>');
  objet(`<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  for (let i = 0; i < pages; i++) {
    const c = dessiner(titre, cartes.slice(i * PAR_PAGE, (i + 1) * PAR_PAGE), couleur, i + 1, pages), image = await enJpeg(c, 0.8), n = 3 + i * 3, dessin = `q ${L} 0 0 ${H} 0 0 cm /I Do Q`;
    objet(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${L} ${H}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R/Annots[<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${L - BORD - 130} ${H - 72} ${L - BORD} ${H - 38}]/A<</S/URI/URI(${lien})>>>>]>>`);
    objet(`<</Length ${dessin.length}>>stream\n${dessin}\nendstream`);
    objet(`<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${image.size}>>stream\n`, image, '\nendstream');
    c.width = 0; // rend la mémoire tout de suite : les téléphones en ont peu pour les dessins
  }
  const debut = taille;
  poser(`xref\n0 ${places.length + 1}\n0000000000 65535 f \n`, ...places.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`), `trailer<</Size ${places.length + 1}/Root 1 0 R>>\nstartxref\n${debut}\n%%EOF`);
  return new Blob(bouts, { type: 'application/pdf' });
}
