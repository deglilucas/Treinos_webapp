// Notificação do treino em andamento (carregado pelo sw.js com importScripts).
//
// Com o app em segundo plano, mostra a fase atual com um botão para avançar:
//   descanso  → "Iniciar série" (fecha o descanso e grava a duração real;
//               se a próxima série for de tempo, já começa ela)
//   série     → "Concluir série" (registra e abre o descanso; na última do
//               treino não há descanso)
//   fim       → "Concluir treino" (encerra a sessão)
// O exercício muda sozinho quando as séries dele acabam: a fila de séries
// pendentes segue para o próximo.
//
// Os avisos do descanso são agendados aqui: o SW fica acordado até o alvo,
// dentro do limite de alguns minutos que o navegador permite.
//   - preferência "bipe": 5 s antes do alvo, uma notificação com som
//   - preferência "iniciar sozinho": no alvo, faz o "Iniciar série"
// As duas preferências ficam na store `config` (js/lib/preferencias-descanso.js).
//
// As regras espelham js/screens/sessao.js e js/db/repo.js.

importScripts('./js/lib/treino-motor.js'); // banco e regras do treino, compartilhados com o APK
const { abrirBanco, preferencias, carregarTreino, pendentes, descreverFase, executarAcao: executarAcaoMotor } = self.PulseMotor;

const TAG_TREINO = 'treino';
const ESPERA_MAXIMA_MS = 4.5 * 60 * 1000; // o Chrome encerra eventos que passam de ~5 min
const AVISO_ANTES_MS = 5000;              // aviso sonoro antes do fim do descanso
const ICONE = './icons/icon-192.png';
const BADGE = './icons/badge-96.png';

/** `alerta`: texto que abre o título e faz a notificação tocar de novo (som e vibração). */
async function mostrarNotificacao(desc, estado, { alerta = null } = {}) {
  // No descanso o título já diz "Descanso · alvo ...": o alerta sozinho basta.
  const titulo = !alerta ? desc.titulo : desc.fase === 'descanso' ? alerta : `${alerta} · ${desc.titulo}`;
  await self.registration.showNotification(titulo, {
    body: desc.corpo,
    tag: TAG_TREINO,
    renotify: alerta,
    silent: !alerta,
    vibrate: alerta ? [200, 100, 200] : undefined,
    requireInteraction: true,
    icon: ICONE,
    badge: BADGE,
    actions: desc.acoes,
    data: { sessaoId: estado.sessao.id, chave: desc.chave },
  });
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Cada atualização substitui a anterior: quem ficou dormindo desiste ao acordar.
// Voltar ao primeiro plano também invalida tudo o que estava em andamento, para
// uma atualização lenta (disparada quando o app sumiu por um instante) não
// mostrar a notificação depois de ela já ter sido fechada.
let geracao = 0;

/** Estado de agora, se ainda estivermos na mesma fase (e no mesmo alvo) de `desc`. */
async function aindaNaFase(db, desc) {
  const estado = await carregarTreino(db);
  if (!estado) return null;
  const atual = await descreverFase(db, estado);
  return atual.chave === desc.chave && atual.alvoEm === desc.alvoEm ? { estado, desc: atual } : null;
}

/**
 * Mostra a fase atual e, se houver alvo por perto, espera por ele: avisa 5 s
 * antes (descanso, se ligado), apita no alvo e, com "iniciar sozinho", começa
 * a série. Depois de iniciar sozinho, segue para a fase seguinte (uma série de
 * tempo também tem alvo).
 */
async function atualizarNotificacao() {
  const minha = ++geracao;
  const db = await abrirBanco().catch(() => null);
  if (!db) return;
  try {
    let alerta = null;
    for (;;) {
      const estado = await carregarTreino(db);
      if (!estado) return fecharNotificacoes();
      const desc = await descreverFase(db, estado);
      if (minha !== geracao) return;
      await mostrarNotificacao(desc, estado, { alerta });
      if (minha !== geracao) return fecharNotificacoes(); // o app voltou enquanto ela era mostrada
      alerta = null;

      const falta = desc.alvoEm ? desc.alvoEm - Date.now() : -1;
      if (falta <= 0 || falta > ESPERA_MAXIMA_MS) return;

      // Aviso antes do fim do descanso.
      if (desc.fase === 'descanso' && falta > AVISO_ANTES_MS && (await preferencias(db)).bipe) {
        await dormir(falta - AVISO_ANTES_MS);
        if (minha !== geracao) return;
        const agora = await aindaNaFase(db, desc);
        if (!agora) return;
        if (!(await appVisivel()) && minha === geracao) {
          await mostrarNotificacao(agora.desc, agora.estado, { alerta: 'Descanso acabando' });
        }
      }

      await dormir(Math.max(0, desc.alvoEm - Date.now()));
      if (minha !== geracao) return;
      // Só avisa se ainda estiver na mesma fase (você pode ter avançado antes).
      const agora = await aindaNaFase(db, desc);
      if (!agora || (await appVisivel())) return;

      if (agora.desc.fase === 'descanso' && (await preferencias(db)).auto) {
        await executarAcao('iniciar', { descansoEsperado: agora.estado.sessao.descanso_inicio });
        alerta = 'Série iniciada';
        continue; // mostra a fase nova e, se tiver alvo, espera por ele
      }
      if (minha === geracao) await mostrarNotificacao(agora.desc, agora.estado, { alerta: agora.desc.alerta });
      return;
    }
  } finally {
    db.close();
  }
}

async function fecharNotificacoes() {
  const abertas = await self.registration.getNotifications({ tag: TAG_TREINO });
  abertas.forEach((n) => n.close());
}

async function appVisivel() {
  const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return janelas.some((c) => c.visibilityState === 'visible');
}

async function avisarApp() {
  const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  janelas.forEach((c) => c.postMessage({ tipo: 'sessao-alterada' }));
}

// ---------- Botões da notificação ----------

/** Executa a ação e avisa o app (se aberto) de que a sessão mudou. */
const executarAcao = (acao, opcoes = {}) => executarAcaoMotor(acao, { ...opcoes, aoMudar: avisarApp });

/** Depois de "Concluir treino": troca a notificação por uma confirmação, sem botões. */
async function mostrarTreinoConcluido(duracaoMs) {
  const min = Math.round(duracaoMs / 60000);
  const duracao = min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}min` : ''}`;
  await self.registration.showNotification('Treino concluído', {
    body: `Duração: ${duracao}. Toque para ver no app.`,
    tag: TAG_TREINO,
    silent: true,
    icon: ICONE,
    badge: BADGE,
    data: { hash: '#/inicio' },
  });
}

async function abrirApp(hash) {
  const url = new URL(`./${hash}`, self.registration.scope).href;
  const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const janela = janelas[0];
  if (janela) {
    janela.postMessage({ tipo: 'abrir', hash });
    return janela.focus();
  }
  return self.clients.openWindow(url);
}

self.addEventListener('notificationclick', (event) => {
  const { action, notification } = event;
  if (!action) {
    notification.close();
    const { hash, sessaoId } = notification.data ?? {};
    event.waitUntil(abrirApp(hash ?? `#/treinar/sessao/${sessaoId ?? ''}`));
    return;
  }
  event.waitUntil(
    executarAcao(action)
      .then((r) => (r?.treinoConcluido != null ? mostrarTreinoConcluido(r.treinoConcluido) : atualizarNotificacao()))
      .catch(() => {}),
  );
});

self.addEventListener('message', (event) => {
  const tipo = event.data?.tipo;
  if (tipo === 'segundo-plano') event.waitUntil(atualizarNotificacao().catch(() => {}));
  else if (tipo === 'primeiro-plano') {
    geracao++;
    event.waitUntil(fecharNotificacoes());
  }
});
