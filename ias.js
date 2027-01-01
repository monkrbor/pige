// Les IA que Pigé appelle depuis son propre site, avec les accès de l'élève. Sur claude.ai la page n'a pas le droit d'appeler d'autres hôtes : ce fichier n'y sert pas.
// L'ordre de la liste est l'ordre de relais. Toute adresse ajoutée ici doit l'être aussi dans la règle de sécurité d'index.html.
export const IAS = {
  // « secours » : le choix sans crédit, essayé quand celui de l'élève ne répond pas.
  puter: { nom: 'Puter', url: 'https://api.puter.com', compte: true, secours: 'gemma', infos: 'Connexion avec ton compte Google, Microsoft ou Apple. Toutes partagent un petit crédit gratuit chaque mois. Gemma n’en utilise pas : elle prend le relais quand il est fini. 13 ans minimum, et avant 15 ans avec l’accord d’un parent. Tes notes passent par Puter, puis par l’IA choisie. Un cours que tu partages y est copié, pour que le lien soit court.',
    choix: { // « de » : le fournisseur chez Puter, si ce n'est pas la clé ; « debut » : le début du nom de ses IA
      claude: { nom: 'Claude', note: 'Anthropic', debut: 'claude-' }, 'openai-completion': { nom: 'ChatGPT', note: 'OpenAI', debut: 'gpt-' }, gemini: { nom: 'Gemini', note: 'Google', debut: 'gemini-' }, mistral: { nom: 'Mistral', note: 'France', debut: 'mistral-' },
      gemma: { nom: 'Gemma', note: 'Google, sans crédit', de: 'gemini', debut: 'gemma-' }, xai: { nom: 'Grok', note: 'xAI', debut: 'grok-' }, muse: { nom: 'Muse', note: 'Meta', de: 'openrouter', debut: 'openrouter:meta/muse-' },
      alibaba: { nom: 'Qwen', note: 'Alibaba, Chine', debut: 'qwen' }, deepseek: { nom: 'DeepSeek', note: 'Chine', debut: 'deepseek-' }, zai: { nom: 'GLM', note: 'Z.ai, Chine', debut: 'glm-' }, minimax: { nom: 'MiniMax', note: 'Chine', debut: 'minimax-' },
    } },
  openrouter: { nom: 'OpenRouter', url: 'https://openrouter.ai/api/v1', compte: true, secours: 'openrouter/free', infos: 'Connexion avec un compte OpenRouter. Gratuit, avec une limite par jour. 18 ans et plus. Qualité variable. Tes notes peuvent servir à entraîner ces IA.' },
  claude: { nom: 'Claude', url: 'https://api.anthropic.com/v1', cles: 'https://platform.claude.com/settings/keys', prix: 'Payant à l’usage', infos: 'Compte pour adulte, différent de l’abonnement claude.ai.' },
  mistral: { nom: 'Mistral', url: 'https://api.mistral.ai/v1', modele: 'mistral-small-latest', cles: 'https://console.mistral.ai/api-keys', prix: 'Payant à l’usage', infos: 'La formule gratuite de Mistral ne marche plus dans les applis. Avant 18 ans, demande l’accord d’un parent.' },
  gemini: { nom: 'Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', modele: 'gemini-flash-latest', cles: 'https://aistudio.google.com/apikey', prix: '18 ans et plus', infos: 'Google interdit cet accès aux moins de 18 ans et demande une formule payante en Europe.' },
};
const SILENCE = 120000; // une IA muette aussi longtemps laisse la place à la suivante

export const ordre = ({ prefere, cles }) => Object.keys(IAS).filter((id) => cles[id]).sort((a, b) => (b === prefere) - (a === prefere));

const entetes = (id, cle) => (id === 'claude'
  ? { 'x-api-key': cle, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' }
  : { authorization: `Bearer ${cle}` });
const codeDe = (n) => (n === 401 || n === 403 ? 'cle' : n === 402 || n === 429 ? 'credit' : 'panne');
const enBase64 = (blob) => new Promise((ok, non) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = non; l.readAsDataURL(blob); });

// Claude : le plus récent des Opus auxquels la clé donne droit. La liste est gratuite et commence par les plus récents.
const connus = {};
async function modeleDe(id, cle, signal, choix) {
  if (id === 'openrouter') return choix;
  if (IAS[id].modele) return IAS[id].modele;
  if (id === 'puter') return (connus[choix] ??= await petitModele(choix, signal));
  if (!connus[cle]) {
    const rep = await fetch(`${IAS[id].url}/models?limit=100`, { headers: entetes(id, cle), signal }); if (!rep.ok) throw { code: codeDe(rep.status) };
    const m = (await rep.json()).data?.find((x) => x.id.startsWith('claude-opus-')); if (!m) throw { code: 'panne' }; connus[cle] = m.id;
  }
  return connus[cle];
}
// Puter : la plus récente des IA de cette marque qui lit les images et coûte peu, pour que le crédit gratuit dure le mois.
const CHER = 2.5; // dollars par million de tokens écrits
async function petitModele(choix, signal) {
  const { debut, de = choix } = IAS.puter.choix[choix], rep = await fetch(`${IAS.puter.url}/puterai/chat/models/details?provider=${de}`, { signal }); if (!rep.ok) throw { code: codeDe(rep.status) };
  const prix = (m) => (m.costs?.[m.output_cost_key] / 100) * (1e6 / m.costs?.tokens);
  const m = (await rep.json()).models?.filter((x) => x.provider === de && x.id.startsWith(debut) && x.modalities?.input?.includes('image') && x.modalities.output?.includes('text') && prix(x) <= CHER)
    .sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? '') || prix(a) - prix(b) || b.id.localeCompare(a.id))[0]; // à égalité, le plus gros numéro
  if (!m) throw { code: 'panne' }; return m;
}
// OpenRouter : les IA gratuites du moment qui lisent les images. La liste est publique et change souvent.
export async function gratuites() {
  const rep = await fetch(`${IAS.openrouter.url}/models`); if (!rep.ok) throw { code: codeDe(rep.status) };
  return (await rep.json()).data.filter((m) => m.id.endsWith(':free') && m.architecture?.input_modalities?.includes('image') && String(m.architecture.output_modalities) === 'text')
    .map((m) => { const [note, nom] = m.name.replace(/\s*\(free\)/, '').split(': '); return { id: m.id, nom: nom ?? note, note: nom ? note : '' }; });
}
function corps(id, modele, consigne, images) {
  const messages = (f) => [{ role: 'user', content: [...images.map(f), { type: 'text', text: consigne }] }];
  if (id !== 'claude') return { model: modele.id ?? modele, stream: true, ...(id === 'puter' && { max_tokens: Math.min(16000, modele.max_tokens || 16000) }), messages: messages((url) => ({ type: 'image_url', image_url: { url } })) };
  return { model: modele, max_tokens: 32000, stream: true, output_config: { effort: 'medium' }, fallbacks: 'default', messages: messages((url) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: url.split(',')[1] } })) };
}

// Même contrat que sample() de claude.ai : { text, truncated }, ou une erreur { code, text } avec ce qui a déjà été reçu.
export async function demander(id, cle, consigne, { images = [], signal, onText, choix }) {
  const arret = new AbortController(), arreter = () => arret.abort(); let veille, text = '', fin = '';
  const veiller = () => { clearTimeout(veille); veille = setTimeout(arreter, SILENCE); };
  signal.addEventListener('abort', arreter);
  try {
    veiller();
    const args = corps(id, await modeleDe(id, cle, arret.signal, choix), consigne, await Promise.all(images.map(enBase64)));
    if (signal.aborted) throw 0;
    const rep = id === 'puter'
      ? await fetch(`${IAS.puter.url}/drivers/call`, { method: 'POST', signal: arret.signal, headers: { 'content-type': 'text/plain;actually=json' }, body: JSON.stringify({ interface: 'puter-chat-completion', driver: 'ai-chat', method: 'complete', args, auth_token: cle }) })
      : await fetch(`${IAS[id].url}/${id === 'claude' ? 'messages' : 'chat/completions'}`, { method: 'POST', signal: arret.signal, body: JSON.stringify(args), headers: { ...entetes(id, cle), 'content-type': 'application/json', ...(id === 'claude' && { 'anthropic-beta': 'server-side-fallback-2026-07-01' }) } });
    if (!rep.ok) throw { code: codeDe(rep.status) };
    const flux = rep.body.pipeThrough(new TextDecoderStream()).getReader(); let tampon = '';
    for (let m; !m?.done;) { // la dernière ligne peut arriver sans retour à la ligne
      m = await flux.read(); veiller(); const lignes = (tampon + (m.value ?? '\n')).split('\n'); tampon = lignes.pop();
      for (const l of lignes) {
        const brut = id === 'puter' ? l.trim() : l.startsWith('data:') ? l.slice(5).trim() : ''; if (!brut || brut === '[DONE]') continue; // Puter : un objet par ligne
        const o = JSON.parse(brut), c = o.choices?.[0], t = o.type === 'text' ? o.text : o.delta?.type === 'text_delta' ? o.delta.text : c?.delta?.content;
        if (o.error || o.type === 'error') throw { code: o.error?.code === 'insufficient_funds' ? 'credit' : codeDe(o.status ?? o.error?.status ?? o.error?.code) };
        const ajout = Array.isArray(t) ? t.map((x) => (x.type === 'text' ? x.text : '')).join('') : t;
        if (ajout) onText({ text: (text += ajout) });
        fin = o.delta?.stop_reason ?? c?.finish_reason ?? (o.type === 'usage' ? o.finish_reason ?? 'stop' : fin);
      }
    }
    if (fin === 'refusal' || fin === 'content_filter') { text = ''; throw { code: 'refused' }; }
    if (!fin || fin === 'error') throw { code: 'panne' };
    return { text, truncated: /length|max_tokens|exceeded/.test(fin) };
  } catch (e) { throw { code: signal.aborted ? 'cancelled' : e?.code ?? 'panne', text }; }
  finally { clearTimeout(veille); signal.removeEventListener('abort', arreter); }
}

// Une clé se vérifie avec la liste des modèles : cet appel ne consomme pas de crédit.
export async function verifier(id, cle) {
  if (!/^[\x21-\x7e]{8,}$/.test(cle)) throw { code: 'cle' };
  const rep = await fetch(`${IAS[id].url}/models`, { headers: entetes(id, cle) }).catch(() => { throw { code: 'panne' }; });
  if (!rep.ok && rep.status !== 402 && rep.status !== 429) throw { code: rep.status < 500 ? 'cle' : 'panne' };
}

/* Connexion par compte (Puter) : une fenêtre s'ouvre, et rend un jeton limité à Pigé. À appeler depuis un clic, sinon le navigateur la bloque. */
export function entrer() {
  const lui = 'https://puter.com', numero = crypto.randomUUID(), f = open(`${lui}/action/sign-in?${new URLSearchParams({ embedded_in_popup: true, msg_id: numero })}`, 'puter', 'width=600,height=700');
  return new Promise((ok, non) => {
    if (!f) return non({ code: 'fenetre' });
    const finir = (suite) => { clearInterval(veille); removeEventListener('message', ecoute); suite(); };
    const ecoute = ({ origin, source, data }) => { if (origin === lui && source === f && data?.msg === 'puter.token' && data.msg_id === numero) finir(() => (data.success && data.token ? ok(data.token) : non({ code: 'panne' }))); };
    const veille = setInterval(() => { if (f.closed) setTimeout(() => finir(() => non({ code: 'cancelled' })), 500); }, 300); // le jeton peut arriver juste après la fermeture
    addEventListener('message', ecoute);
  });
}

/* Connexion par compte (OpenRouter, OAuth PKCE) : la page part, puis revient avec un code échangé contre une clé. */
const VERIF = 'pige-verif', enUrl = (o) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export async function partir() {
  const v = enUrl(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem(VERIF, v);
  const defi = enUrl(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  location.href = `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: location.origin + location.pathname, code_challenge: defi, code_challenge_method: 'S256' })}`;
}
export async function revenir() { // la clé, ou null si ce n'est pas un retour de connexion
  const code = new URLSearchParams(location.search).get('code'), v = localStorage.getItem(VERIF);
  if (!code || !v) return null;
  localStorage.removeItem(VERIF); history.replaceState(null, '', location.pathname + '#reglages');
  const rep = await fetch(`${IAS.openrouter.url}/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: v, code_challenge_method: 'S256' }) });
  const { key } = await rep.json(); if (!rep.ok || !key) throw { code: 'panne' };
  return key;
}

/* ---------- Lien court ---------- */

// Le cours est rangé dans l'espace Puter de celui qui partage, et Puter signe une adresse que son ami lit sans compte.
// Le lien porte le numéro du fichier et la signature, en 64 signes, puis la date de fin. Repartager un cours réécrit le même fichier : les liens déjà envoyés suivent.
const adresseCourte = (court) => {
  const [, corps, fin] = court.match(/#c-([A-Za-z0-9/-]{64})([a-z0-9]{6,12})(?![A-Za-z0-9/-])/) ?? []; if (!corps) throw { code: 'incomplet' };
  const hex = [...atob(corps.replaceAll('-', '+'))].map((x) => x.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return `${IAS.puter.url}/file?${new URLSearchParams({ uid: hex.slice(0, 32).replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'), expires: parseInt(fin, 36), signature: hex.slice(32) })}`;
};
export async function retirer(court) {
  const rep = await fetch(adresseCourte(court), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
  if (rep.status === 429 || rep.status >= 500) throw { code: 'panne' }; if (!rep.ok || rep.headers.get('content-length') > 1e6) throw { code: 'incomplet' }; return rep.text();
}
export async function deposer(cle, nom, contenu) {
  const appeler = async (chemin, o) => { const rep = await fetch(`${IAS.puter.url}/${chemin}`, { ...o, headers: { ...o?.headers, Authorization: `Bearer ${cle}` }, signal: AbortSignal.timeout(20000) }); if (!rep.ok) throw { code: codeDe(rep.status) }; return rep.json(); };
  const moi = await appeler('whoami'), envoi = new FormData(), path = `/${moi.username}/AppData/${moi.app_name}`; // le seul dossier où Puter laisse écrire Pigé
  envoi.append('fileinfo', JSON.stringify({ name: nom, type: 'text/plain', size: contenu.length }));
  envoi.append('operation', JSON.stringify({ op: 'write', path, name: nom, overwrite: true, dedupe_name: false, create_missing_ancestors: true, item_upload_id: 0 }));
  envoi.append('file', new Blob([contenu], { type: 'text/plain' }), nom); await appeler('batch', { method: 'POST', body: envoi });
  const { signatures: [s] } = await appeler('sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ path: `${path}/${nom}`, action: 'read' }] }) });
  const corps = btoa(String.fromCharCode(...(s.uid.replaceAll('-', '') + s.signature).match(/../g).map((x) => parseInt(x, 16)))).replaceAll('+', '-'), court = `#c-${corps}${s.expires.toString(36)}`;
  if ((await retirer(court)) !== contenu) throw { code: 'panne' }; return court; // relu comme le fera l'ami : un lien qui ne marche pas n'est jamais donné
}
