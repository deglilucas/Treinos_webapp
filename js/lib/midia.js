// Imagens de execução, do free-exercise-db (domínio público).
//
// Cada exercício tem duas fotos (início e fim do movimento); na visão grande
// elas alternam, como um GIF. As fotos vêm do GitHub e ficam no cache 'treinos-midia'
// na primeira vez que aparecem, então depois abrem offline: na versão web quem guarda é
// o service worker; no APK (sem service worker) é esta página, pelo Cache API.
// Sem imagem (ou sem cache e sem internet), aparece o ícone com o nome do exercício.

import { IMAGEM_BIBLIOTECA } from '../db/imagens.js';
import { esc } from '../ui/dom.js';
import { icone } from '../ui/icones.js';
import { ehNativo } from './plataforma.js';

const BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';

/** Id da imagem no catálogo: a escolhida no exercício, senão a da biblioteca. '' = sem imagem. */
export const imagemIdDe = (exercicio) => exercicio.imagem_id ?? IMAGEM_BIBLIOTECA[exercicio.id] ?? '';

export const urlsDaImagem = (imagemId) => (imagemId ? [`${BASE}${imagemId}/0.jpg`, `${BASE}${imagemId}/1.jpg`] : []);

function fallback(nome) {
  return `<div class="midia-fallback">${icone('treinar')}<span>${esc(nome)}</span></div>`;
}

// ---------- Cache das fotos (usado no APK) ----------

const CACHE_MIDIA = 'treinos-midia'; // o mesmo nome que o service worker usa
const LIMITE_MIDIA = 400;            // ≈ 28 MB; passando disso saem as mais antigas

const abrirCache = async () => ('caches' in self ? caches.open(CACHE_MIDIA) : null);

export async function estaNoCache(url) {
  try {
    const cache = await abrirCache();
    return !!(cache && (await cache.match(url)));
  } catch {
    return false;
  }
}

async function aparar(cache) {
  const chaves = await cache.keys(); // em ordem de inserção
  await Promise.all(chaves.slice(0, Math.max(0, chaves.length - LIMITE_MIDIA)).map((k) => cache.delete(k)));
}

/** A resposta do cache; se não tiver, baixa e guarda. Falha se estiver offline e fora do cache. */
async function respostaDoCache(url) {
  const cache = await abrirCache();
  const salvo = await cache?.match(url);
  if (salvo) return salvo;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  if (cache) {
    await cache.put(url, resp.clone()).catch(() => {});
    aparar(cache).catch(() => {});
  }
  return resp;
}

/** Garante que a foto está salva no aparelho (para usar offline depois). */
export async function garantirNoCache(url) {
  if (ehNativo()) await respostaDoCache(url);
  else await carregar(url, ''); // na web o service worker guarda a imagem que passa por ele
}

function carregar(url, alt) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.alt = alt;
    img.decoding = 'async';
    img.onload = () => {
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
      resolve(img);
    };
    img.onerror = reject;
    if (ehNativo()) {
      respostaDoCache(url).then((r) => r.blob()).then((blob) => { img.src = URL.createObjectURL(blob); }, reject);
    } else {
      img.src = url;
    }
  });
}

/**
 * Preenche `el` (um .midia) com a imagem do exercício ou com o fallback.
 * `animar`: alterna as duas fotos (visão grande); sem ele, só a primeira (miniatura).
 */
export async function montarMidia(el, exercicio, { animar = false, imagemId = imagemIdDe(exercicio) } = {}) {
  el.innerHTML = fallback(exercicio.nome);
  const urls = urlsDaImagem(imagemId);
  if (!urls.length) return;

  try {
    const alt = `Execução: ${exercicio.nome}`;
    const primeira = await carregar(urls[0], alt);
    if (!el.isConnected) return;
    if (!animar) {
      el.replaceChildren(primeira);
      return;
    }
    // A segunda foto é opcional: se falhar, fica a primeira parada.
    const segunda = await carregar(urls[1], alt).catch(() => null);
    if (!el.isConnected) return;
    const quadro = document.createElement('div');
    quadro.className = segunda ? 'midia-animada' : 'midia-parada';
    quadro.append(primeira, ...(segunda ? [segunda] : []));
    el.replaceChildren(quadro);
  } catch {
    // sem internet e fora do cache: fica o fallback
  }
}
