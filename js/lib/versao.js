// Versão do app e verificação de atualização.
//
// A lista de versões fica em data/versoes.json (a primeira é a mais nova) e é a
// única fonte do número de versão: a mudança de cada versão vai ali, junto com
// o código. A versão "em uso" é a que veio com os arquivos que abriram o app;
// a "mais recente" vem da rede (o service worker deixa passar o pedido com
// ?rede, em vez de responder do cache).

import { ehNativo, plugin } from './plataforma.js';

const ARQUIVO = './data/versoes.json';
const REPO = 'deglilucas/Treinos_webapp';

// Lido uma vez, na abertura: reflete o código que está de fato rodando, mesmo
// que o service worker troque os arquivos em segundo plano depois.
let emUso = null;
const versoesEmUso = () => (emUso ??= fetch(ARQUIVO).then((r) => r.json()).catch(() => []));

export const versaoEmUso = async () => (await versoesEmUso())[0]?.versao ?? null;
export const historico = () => versoesEmUso();

async function versoesDaRede() {
  const r = await fetch(`${ARQUIVO}?rede=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** '1.10.0' vs '1.9.2': positivo se a > b. */
export function compararVersoes(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/**
 * No APK, a versão mais nova é a do último release do GitHub (o workflow publica o
 * pulse.apk a cada versão nova em data/versoes.json). O histórico com as novidades
 * vem do versoes.json daquela mesma versão.
 */
async function versoesDoRelease() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 404) return { versoes: [], apkUrl: null }; // ainda não há release
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const release = await r.json();
  const apkUrl = release.assets?.find((a) => a.name === 'pulse.apk')?.browser_download_url ?? null;
  const h = await fetch(`https://raw.githubusercontent.com/${REPO}/${release.tag_name}/data/versoes.json`, { cache: 'no-store' });
  if (!h.ok) throw new Error(`HTTP ${h.status}`);
  return { versoes: await h.json(), apkUrl };
}

/**
 * @returns {Promise<{estado: 'atual'|'nova'|'sem-rede', versao: string|null, ultima?: string, novidades?: object[], apkUrl?: string|null}>}
 *   novidades: as versões mais novas que a em uso, da mais nova para a mais antiga
 */
export async function verificarAtualizacao() {
  const versao = await versaoEmUso();
  let rede;
  let apkUrl = null;
  try {
    if (ehNativo()) ({ versoes: rede, apkUrl } = await versoesDoRelease());
    else rede = await versoesDaRede();
  } catch {
    return { estado: 'sem-rede', versao };
  }
  const ultima = rede[0]?.versao;
  if (!ultima || !versao || compararVersoes(ultima, versao) <= 0) return { estado: 'atual', versao, ultima };
  return { estado: 'nova', versao, ultima, apkUrl, novidades: rede.filter((v) => compararVersoes(v.versao, versao) > 0) };
}

/**
 * Web: busca os arquivos novos (service worker) e recarrega o app quando eles assumirem.
 * APK: baixa o pulse.apk dentro do app e abre o instalador do Android; é só confirmar,
 * e a instalação vai por cima (a assinatura é a mesma, então os dados ficam).
 */
export async function aplicarAtualizacao(apkUrl, aoProgresso) {
  if (ehNativo()) {
    if (!apkUrl) return 'sem-arquivo';
    const nativo = plugin('PulseTreino');
    // Primeira vez: o Android exige que o usuário permita ao Pulse instalar apps (tela própria).
    if (!(await nativo.podeInstalar()).permitido) {
      await nativo.abrirPermissaoInstalar();
      return 'permissao';
    }
    window.__pulseAtualizacao = { progresso: aoProgresso };
    await nativo.baixarAtualizacao({ url: apkUrl }); // resolve quando o instalador do Android abre
    return 'instalando';
  }
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return location.reload();
  const trocou = new Promise((resolve) => {
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
    setTimeout(resolve, 10000); // não fica preso se algo falhar
  });
  await reg.update();
  // O SW novo se instala e assume sozinho (skipWaiting). Se já tinha assumido, não há o que esperar.
  if (reg.installing || reg.waiting) await trocou;
  location.reload();
}

/** '2026-12-17' → '17 de dezembro de 2026' */
export function dataPorExtenso(chave) {
  const [a, m, d] = chave.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
}
