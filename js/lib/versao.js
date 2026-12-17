// Versão do app e verificação de atualização.
//
// A lista de versões fica em data/versoes.json (a primeira é a mais nova) e é a
// única fonte do número de versão: a mudança de cada versão vai ali, junto com
// o código. A versão "em uso" é a que veio com os arquivos que abriram o app;
// a "mais recente" vem da rede (o service worker deixa passar o pedido com
// ?rede, em vez de responder do cache).

const ARQUIVO = './data/versoes.json';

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
 * @returns {Promise<{estado: 'atual'|'nova'|'sem-rede', versao: string|null, ultima?: string, novidades?: object[]}>}
 *   novidades: as versões mais novas que a em uso, da mais nova para a mais antiga
 */
export async function verificarAtualizacao() {
  const versao = await versaoEmUso();
  let rede;
  try {
    rede = await versoesDaRede();
  } catch {
    return { estado: 'sem-rede', versao };
  }
  const ultima = rede[0]?.versao;
  if (!ultima || !versao || compararVersoes(ultima, versao) <= 0) return { estado: 'atual', versao, ultima };
  return { estado: 'nova', versao, ultima, novidades: rede.filter((v) => compararVersoes(v.versao, versao) > 0) };
}

/** Busca os arquivos novos (service worker) e recarrega o app quando eles assumirem. */
export async function aplicarAtualizacao() {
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
