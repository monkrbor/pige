// Un PDF devient une image par page. S'il a plus de pages que de places, on prend plutôt son texte. pdf.js (Mozilla) ne se charge qu'au premier PDF.
const ici = (f) => new URL(`pdf/${f}`, import.meta.url).href;

// Sans canvas.toBlob : quand la page est au repos dans un cadre, Chrome le fait attendre jusqu'à 7 s par image.
export function enJpeg(canvas, qualite) {
  const b = atob(canvas.toDataURL('image/jpeg', qualite).split(',')[1]), octets = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) octets[i] = b.charCodeAt(i);
  return new Blob([octets], { type: 'image/jpeg' });
}

class Symboles { // seule demande de pdf.js qui passe par ici : les alphabets grec et mathématique
  async fetch({ filename }) { return Uint8Array.from(atob((await import('./pdf/symboles.js')).default[filename]), (c) => c.charCodeAt(0)); }
}

// shortcut: sans les tables cMap, un PDF chinois, japonais ou coréen aux polices non incluses se lit mal, à ajouter si Pigé sert à ces langues
export async function ouvrirPdf(fichier, places, texteMax) {
  const { getDocument, GlobalWorkerOptions } = await import('./pdf/pdf.js');
  GlobalWorkerOptions.workerSrc = ici('pdf.worker.js');
  const tache = getDocument({ data: await fichier.arrayBuffer(), useWasm: false, wasmUrl: ici(''), standardFontDataUrl: ici('fonts/'), useWorkerFetch: false, BinaryDataFactory: Symboles });
  try {
    const doc = await tache.promise, pages = doc.numPages;
    if (pages > places) {
      const textes = []; let vides = 0, long = 0;
      for (let i = 1; i <= pages && long <= texteMax; i++) {
        const t = (await (await doc.getPage(i)).getTextContent()).items.map((x) => (x.str ?? '') + (x.hasEOL ? '\n' : '')).join('').trim();
        if (t.length < 20) vides++; else textes.push(t);
        long += t.length;
      }
      if (textes.length > vides) return { pages, images: [], texte: textes.join('\n\n'), vides };
    }
    const images = [];
    for (let i = 1; i <= Math.min(pages, places); i++) { // une page à la fois, pour la mémoire des téléphones
      const page = await doc.getPage(i), b = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 2200 / Math.max(b.width, b.height) }), canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise; // 'print' : sans attendre l'écran, sinon ça s'arrête dès qu'on change d'onglet
      images.push(enJpeg(canvas, 0.92)); canvas.width = 0; page.cleanup();
    }
    return { pages, images, texte: '', vides: 0 };
  } finally { tache.destroy(); }
}
