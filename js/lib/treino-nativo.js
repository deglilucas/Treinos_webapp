// Treino com a tela bloqueada no APK Android.
//
// As regras (qual é a fase, o que cada botão faz) são as mesmas da versão web e vivem em
// treino-motor.js. Aqui a página:
//   - descobre a fase atual e manda ao serviço nativo (PulseTreino), que mostra a notificação com
//     botões, marca alarmes exatos e toca os bipes mesmo com a tela bloqueada;
//   - recebe de volta o toque nos botões (e o início automático da série) em window.__pulseNativo.acao,
//     executa no banco e manda a fase seguinte.
// Só o que depende de relógio e de som fica no lado nativo: o banco continua sendo só da página.

import { getConfig } from '../db/db.js';
import { ehNativo, plugin } from './plataforma.js';
import { lerPreferenciasDescanso } from './preferencias-descanso.js';

let motor = null;
let redesenharTela = () => {};
let mudouLaFora = false;
let sincronizando = Promise.resolve();
let temporizador = null;

function carregarMotor() {
  if (self.PulseMotor) return Promise.resolve(self.PulseMotor);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('./treino-motor.js', import.meta.url).href;
    s.onload = () => resolve(self.PulseMotor);
    s.onerror = () => reject(new Error('Não carregou o motor do treino'));
    document.head.append(s);
  });
}

const nativo = () => plugin('PulseTreino');

/** Lê a fase do banco e atualiza (ou encerra) o serviço nativo. */
export function sincronizar({ alerta = null } = {}) {
  sincronizando = sincronizando.then(() => sincronizarAgora(alerta)).catch((err) => console.warn('treino nativo:', err));
  return sincronizando;
}

async function sincronizarAgora(alerta) {
  motor ??= await carregarMotor();
  const [ligado, permissao] = await Promise.all([
    getConfig('notificacoes', false),
    nativo().estadoNotificacao().then((r) => r.estado).catch(() => 'denied'),
  ]);
  const db = await motor.abrirBanco().catch(() => null);
  if (!db) return;
  try {
    const estado = ligado && permissao === 'granted' ? await motor.carregarTreino(db) : null;
    if (!estado) return void (await nativo().parar());
    const [desc, prefs, canal] = await Promise.all([
      motor.descreverFase(db, estado), lerPreferenciasDescanso(), getConfig('canal_bipe', 'alarme'),
    ]);
    const comAlerta = (texto) => (desc.fase === 'descanso' ? texto : `${texto} · ${desc.titulo}`);
    await nativo().atualizar({
      fase: desc.fase,
      chave: desc.chave,
      alvoEm: desc.alvoEm ?? 0,
      descansoInicio: estado.sessao.descanso_inicio ?? 0,
      titulo: alerta ? comAlerta(alerta) : desc.titulo,
      corpo: desc.corpo,
      acoes: desc.acoes.map((a) => ({ id: a.action, rotulo: a.title })),
      tituloAviso: 'Descanso acabando',
      tituloAlvo: comAlerta(desc.alerta ?? 'Alvo atingido'),
      bipe: prefs.bipe,
      auto: prefs.auto,
      volume: prefs.volume,
      canal: canal === 'midia' ? 'midia' : 'alarme',
    });
  } finally {
    db.close();
  }
}

/** Botão da notificação (ou início automático): grava no banco e passa para a fase seguinte. */
async function tratarAcao(id, extra = {}) {
  motor ??= await carregarMotor();
  const resultado = await motor.executarAcao(id, {
    descansoEsperado: extra.descansoEsperado ?? null,
    aoMudar: () => {
      if (document.visibilityState === 'visible') redesenharTela();
      else mudouLaFora = true;
    },
  });
  if (resultado?.treinoConcluido != null) {
    await nativo().concluido({ duracaoMs: resultado.treinoConcluido });
    return 'concluido';
  }
  await sincronizar({ alerta: extra.alerta ?? null });
  return 'ok';
}

function agendarSincronia() {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => sincronizar(), 250);
}

/** @param {() => void} redesenhar redesenha a tela atual (o treino mudou pela notificação) */
export async function iniciarTreinoNativo(redesenhar) {
  if (!ehNativo()) return;
  redesenharTela = redesenhar;
  window.__pulseNativo = { acao: tratarAcao, sincronizar };

  // Qualquer gravação em sessões ou séries (dentro do app ou pela notificação) muda a fase.
  document.addEventListener('pulse-dados', agendarSincronia);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && mudouLaFora) {
      mudouLaFora = false;
      redesenharTela();
    }
    agendarSincronia();
  });
  await sincronizar();
}

export async function pararTreinoNativo() {
  if (ehNativo()) await nativo().parar().catch(() => {});
}
