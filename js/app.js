import { abrirDB, getConfig, setConfig } from './db/db.js';
import { garantirSeed } from './db/seed.js';
import { iniciarRouter } from './router.js';
import { icone } from './ui/icones.js';
import { $, esc, toast } from './ui/dom.js';
import { iniciarNotificacoes } from './lib/notificacoes.js';
import { iniciarTema } from './lib/tema.js';
import { ehNativo } from './lib/plataforma.js';
import { baixarEmSegundoPlano } from './lib/imagens-offline.js';
import { verificarTreinoAberto } from './lib/treino-aberto.js';
import { versaoEmUso, compararVersoes, verificarAtualizacao } from './lib/versao.js';
import { ir } from './router.js';

import * as inicio from './screens/inicio.js';
import * as treinar from './screens/treinar.js';
import * as progresso from './screens/progresso.js';
import * as ajustes from './screens/ajustes.js';

const ABAS = [
  { rota: 'inicio', rotulo: 'Início' },
  { rota: 'treinar', rotulo: 'Treinar' },
  { rota: 'progresso', rotulo: 'Progresso' },
  { rota: 'ajustes', rotulo: 'Ajustes' },
];

function montarTabbar() {
  $('#tabbar').innerHTML = ABAS.map((a) =>
    `<a class="tab" href="#/${a.rota}" data-rota="${a.rota}">${icone(a.rota)}<span>${a.rotulo}</span></a>`,
  ).join('');
}

function marcarAbaAtiva(rota) {
  document.querySelectorAll('.tab').forEach((tab) => {
    if (tab.dataset.rota === rota) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
}

function registrarServiceWorker() {
  // No APK os arquivos já vêm no pacote; quem atualiza é o download da nova versão.
  if (ehNativo() || !('serviceWorker' in navigator)) return;
  const jaControlado = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW:', err));
  // Uma versão nova assumiu: oferece recarregar (os dados ficam no IndexedDB).
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!jaControlado) return;
    const r = await verificarAtualizacao().catch(() => null);
    const texto = r?.estado === 'nova' ? `Versão ${r.ultima} disponível` : 'Nova versão disponível';
    toast(texto, { rotulo: 'Atualizar', fn: () => location.reload() }, 0);
  });
}

// Depois de atualizar, avisa uma vez e leva às novidades.
async function avisarNovidades() {
  const atual = await versaoEmUso();
  if (!atual) return;
  const vista = await getConfig('versao_vista');
  await setConfig('versao_vista', atual);
  if (vista && compararVersoes(atual, vista) > 0) {
    toast(`Atualizado para a versão ${atual}`, { rotulo: 'Novidades', fn: () => ir('ajustes/novidades') }, 8000);
  }
}

async function iniciar() {
  montarTabbar();
  await abrirDB();
  await iniciarTema();
  await garantirSeed();
  // Pede ao navegador para não apagar o IndexedDB quando faltar espaço.
  navigator.storage?.persist?.().catch(() => {});

  iniciarRouter($('#view'), { inicio, treinar, progresso, ajustes }, marcarAbaAtiva);
  registrarServiceWorker();
  avisarNovidades().catch(() => {});
  baixarEmSegundoPlano();
  // Se um botão da notificação avançou o treino, redesenha a tela atual.
  iniciarNotificacoes(() => window.dispatchEvent(new HashChangeEvent('hashchange')));

  // Treino esquecido aberto: pergunta ao abrir e toda vez que o app volta.
  verificarTreinoAberto();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') verificarTreinoAberto();
  });
}

iniciar().catch((err) => {
  console.error(err);
  $('#view').innerHTML = `<div class="vazio">Não foi possível abrir o banco local.<br>${esc(err.message)}</div>`;
});
