// Notificação do treino com o app em segundo plano (quem desenha e trata os
// botões é o service worker, em sw-treino.js). Aqui ficam a permissão e a
// conversa com o SW: avisar quando o app some ou volta, e redesenhar a tela
// se um botão da notificação mudou o treino.

import { getConfig, setConfig } from '../db/db.js';
import { ehNativo, plugin } from './plataforma.js';
import { iniciarTreinoNativo, pararTreinoNativo, sincronizar } from './treino-nativo.js';

let ativado = false;       // cache da preferência, lido no boot (o evento de saída não pode esperar o banco)
let mudouLaFora = false;   // um botão da notificação mexeu no treino enquanto o app estava escondido

// No APK a notificação é nativa (js/lib/treino-nativo.js); a permissão vem do Android, não do navegador.
let permissaoNativa = 'default';
export const suportado = () => ehNativo() || ('Notification' in window && 'serviceWorker' in navigator);
export const permissao = () => (ehNativo() ? permissaoNativa : suportado() ? Notification.permission : 'sem-suporte');

async function lerPermissaoNativa() {
  try { permissaoNativa = (await plugin('PulseTreino').estadoNotificacao()).estado; } catch { /* mantém o último */ }
}
export const estaAtivado = () => ativado && permissao() === 'granted';
export const preferenciaLigada = () => ativado;

/** Aberto como app instalado (tela inicial) ou dentro do navegador. */
export const instalado = () => ehNativo() || window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/**
 * Chama `fn` sempre que a permissão pode ter mudado: o sistema avisou, ou o
 * app voltou do segundo plano (quem libera nas configurações volta para cá).
 * Retorna a função que para de observar.
 */
export function observarPermissao(fn) {
  const atualizar = () => (ehNativo() ? lerPermissaoNativa().then(fn) : fn());
  const aoVoltar = () => { if (document.visibilityState === 'visible') atualizar(); };
  document.addEventListener('visibilitychange', aoVoltar);
  window.addEventListener('focus', atualizar);
  let status = null;
  navigator.permissions?.query({ name: 'notifications' })
    .then((s) => { status = s; s.addEventListener('change', fn); })
    .catch(() => {});
  return () => {
    document.removeEventListener('visibilitychange', aoVoltar);
    window.removeEventListener('focus', atualizar);
    status?.removeEventListener('change', fn);
  };
}

/** Mostra uma notificação de teste pelo service worker (o mesmo caminho do treino). */
export async function testar() {
  if (ehNativo()) return plugin('PulseTreino').notificacaoTeste();
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('Pulse · teste', {
    body: 'Se você está vendo isto, a notificação do treino vai funcionar.',
    tag: 'teste',
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    vibrate: [150],
  });
}

async function enviar(mensagem) {
  const reg = await navigator.serviceWorker?.ready;
  reg?.active?.postMessage(mensagem);
}

/** Pede permissão (precisa vir de um toque) e liga. Retorna a permissão final. */
export async function ativar() {
  if (!suportado()) return 'sem-suporte';
  if (ehNativo()) {
    permissaoNativa = (await plugin('PulseTreino').pedirNotificacao()).estado;
    ativado = permissaoNativa === 'granted';
    await setConfig('notificacoes', ativado);
    sincronizar();
    return permissaoNativa;
  }
  const resultado = await Notification.requestPermission();
  ativado = resultado === 'granted';
  await setConfig('notificacoes', ativado);
  return resultado;
}

export async function desativar() {
  ativado = false;
  await setConfig('notificacoes', false);
  if (ehNativo()) return pararTreinoNativo();
  enviar({ tipo: 'primeiro-plano' }); // fecha a que estiver aberta
}

/** Oferece a notificação uma vez, na primeira vez que um treino é aberto. */
export async function deveOferecer() {
  return suportado() && permissao() === 'default' && !(await getConfig('notificacoes_perguntado', false));
}
export const marcarOferecido = () => setConfig('notificacoes_perguntado', true);

/** @param {() => void} redesenhar chamado quando o treino mudou pela notificação */
export async function iniciarNotificacoes(redesenhar) {
  if (!suportado()) return;
  ativado = await getConfig('notificacoes', false);
  if (ehNativo()) {
    await lerPermissaoNativa();
    return iniciarTreinoNativo(redesenhar);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (estaAtivado()) enviar({ tipo: 'segundo-plano' });
    } else {
      enviar({ tipo: 'primeiro-plano' });
      if (mudouLaFora) {
        mudouLaFora = false;
        redesenhar();
      }
    }
  });

  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.tipo === 'sessao-alterada') {
      if (document.visibilityState === 'visible') redesenhar();
      else mudouLaFora = true;
    } else if (e.data?.tipo === 'abrir' && e.data.hash) {
      if (location.hash !== e.data.hash) location.hash = e.data.hash;
      else redesenhar();
    }
  });
}
