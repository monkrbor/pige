// Les IA que Pigé appelle depuis son propre site, avec les accès de l'élève. Sur claude.ai la page n'a pas le droit d'appeler d'autres hôtes : ce fichier n'y sert pas.
// L'ordre de la liste est l'ordre de relais. Toute adresse ajoutée ici doit l'être aussi dans _headers.
export const IAS = {
  claude: { nom: 'Claude', url: 'https://api.anthropic.com/v1', cles: 'https://platform.claude.com/settings/keys', prix: 'Payant à l’usage', infos: 'Compte pour adulte, différent de l’abonnement claude.ai.' },
  mistral: { nom: 'Mistral', url: 'https://api.mistral.ai/v1', modele: 'mistral-small-latest', cles: 'https://console.mistral.ai/api-keys', prix: 'Gratuit, avec une limite', infos: 'Avant 18 ans, demande l’accord d’un parent. En gratuit, tes notes peuvent servir à entraîner l’IA.' },
  gemini: { nom: 'Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', modele: 'gemini-flash-latest', cles: 'https://aistudio.google.com/apikey', prix: '18 ans et plus', infos: 'Google interdit cet accès aux moins de 18 ans et demande une formule payante en Europe.' },
  openrouter: { nom: 'OpenRouter', url: 'https://openrouter.ai/api/v1', modele: 'openrouter/free', compte: true, prix: 'Gratuit, 18 ans et plus', infos: 'Un compte qui donne accès à plusieurs IA gratuites. Qualité variable. Tes notes peuvent servir à les entraîner.' },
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
async function modeleDe(id, cle, signal) {
  if (IAS[id].modele) return IAS[id].modele;
  if (!connus[cle]) {
    const rep = await fetch(`${IAS[id].url}/models?limit=100`, { headers: entetes(id, cle), signal }); if (!rep.ok) throw { code: codeDe(rep.status) };
    const m = (await rep.json()).data?.find((x) => x.id.startsWith('claude-opus-')); if (!m) throw { code: 'panne' }; connus[cle] = m.id;
  }
  return connus[cle];
}
function corps(id, modele, consigne, images) {
  const messages = (f) => [{ role: 'user', content: [...images.map(f), { type: 'text', text: consigne }] }];
  if (id !== 'claude') return { model: modele, stream: true, messages: messages((url) => ({ type: 'image_url', image_url: { url } })) };
  return { model: modele, max_tokens: 32000, stream: true, output_config: { effort: 'medium' }, fallbacks: 'default', messages: messages((url) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: url.split(',')[1] } })) };
}

// Même contrat que sample() de claude.ai : { text, truncated }, ou une erreur { code, text } avec ce qui a déjà été reçu.
export async function demander(id, cle, consigne, { images = [], signal, onText }) {
  const arret = new AbortController(), arreter = () => arret.abort(); let veille, text = '', fin = '';
  const veiller = () => { clearTimeout(veille); veille = setTimeout(arreter, SILENCE); };
  signal.addEventListener('abort', arreter);
  try {
    veiller();
    const donnees = JSON.stringify(corps(id, await modeleDe(id, cle, arret.signal), consigne, await Promise.all(images.map(enBase64))));
    if (signal.aborted) throw 0;
    const rep = await fetch(`${IAS[id].url}/${id === 'claude' ? 'messages' : 'chat/completions'}`, { method: 'POST', signal: arret.signal, body: donnees, headers: { ...entetes(id, cle), 'content-type': 'application/json', ...(id === 'claude' && { 'anthropic-beta': 'server-side-fallback-2026-07-01' }) } });
    if (!rep.ok) throw { code: codeDe(rep.status) };
    const flux = rep.body.pipeThrough(new TextDecoderStream()).getReader(); let tampon = '';
    for (let m; !(m = await flux.read()).done;) {
      veiller(); const lignes = (tampon + m.value).split('\n'); tampon = lignes.pop();
      for (const l of lignes) {
        if (!l.startsWith('data:') || l.includes('[DONE]')) continue;
        const o = JSON.parse(l.slice(5)), c = o.choices?.[0], t = o.delta?.type === 'text_delta' ? o.delta.text : c?.delta?.content;
        if (o.error) throw { code: codeDe(o.error.code) };
        const ajout = Array.isArray(t) ? t.map((x) => (x.type === 'text' ? x.text : '')).join('') : t;
        if (ajout) onText({ text: (text += ajout) });
        fin = o.delta?.stop_reason ?? c?.finish_reason ?? fin;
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
