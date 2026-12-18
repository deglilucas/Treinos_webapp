// Tela Início: card de destaque com o treino do dia, calendário do mês e histórico recente.

import {
  listarTreinos, sessoesEntre, historicoRecente, sugerirTreino, nomeCompletoTreino, iniciarSessao,
  exerciciosDoTreino, ultimaSessaoDoTreino,
} from '../db/repo.js';
import {
  chaveData, deChave, semanaDe, rotuloDia, rotuloIntervalo, diasEntre,
  MESES, INICIAIS_SEMANA, capitalizar,
} from '../lib/datas.js';
import { duracaoSessao, formatarDuracao } from '../lib/timer.js';
import { esc, $, toast } from '../ui/dom.js';
import { icone } from '../ui/icones.js';
import { ir } from '../router.js';
import { HTML_OPCAO_DESCANSO, ligarOpcaoDescanso } from '../ui/opcao-descanso.js';
import * as detalhe from './sessao-detalhe.js';
import { lembreteBackup, adiarLembreteBackup, baixarBackup, resumoBackup } from '../db/backup.js';

// Mês exibido sobrevive à troca de abas enquanto o app está aberto.
let mesVisivel = null; // { ano, mes }

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function tituloMes({ ano, mes }) {
  const anoAtual = new Date().getFullYear();
  return `${capitalizar(MESES[mes])}${ano !== anoAtual ? `<small>${ano}</small>` : ''}`;
}

async function desenharCalendario(view, treinosPorId) {
  const { ano, mes } = mesVisivel;
  const hoje = chaveData();
  const primeiro = chaveData(new Date(ano, mes, 1));
  const ultimo = chaveData(new Date(ano, mes + 1, 0));
  const noMesAtual = hoje >= primeiro && hoje <= ultimo;

  const semana = semanaDe(hoje);
  const [doMes, daSemana] = await Promise.all([
    sessoesEntre(primeiro, ultimo),
    noMesAtual ? sessoesEntre(semana.inicio, semana.fim) : null,
  ]);

  const siglasPorDia = {};
  for (const s of doMes) {
    const sigla = treinosPorId[s.treino_id]?.sigla ?? '•';
    (siglasPorDia[s.data] ??= new Set()).add(sigla);
  }

  const vazios = deChave(primeiro).getDay();
  const totalDias = deChave(ultimo).getDate();
  let celulas = '<span></span>'.repeat(vazios);
  for (let dia = 1; dia <= totalDias; dia++) {
    const chave = chaveData(new Date(ano, mes, dia));
    const siglas = siglasPorDia[chave];
    const classes = ['cal-dia'];
    if (chave < hoje) classes.push('passado');
    if (chave === hoje) classes.push('hoje');
    if (siglas) classes.push('treinou');
    const letra = siglas ? `<span class="cal-letra">${esc([...siglas].join(''))}</span>` : '';
    celulas += `<div class="${classes.join(' ')}"${chave === hoje ? ' aria-current="date"' : ''}>${dia}${letra}</div>`;
  }

  $('#titulo-mes', view).innerHTML = tituloMes(mesVisivel);
  $('#resumo-mes', view).textContent = noMesAtual
    ? (daSemana.length ? `${plural(daSemana.length, 'treino', 'treinos')} essa semana` : 'Nenhum treino essa semana')
    : `${plural(doMes.length, 'treino', 'treinos')} em ${MESES[mes]}`;
  $('#calendario', view).innerHTML = `
    <div class="cal-semana">${INICIAIS_SEMANA.map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grade">${celulas}</div>`;
}

function itemHistorico(item, treinosPorId) {
  if (item.tipo === 'descanso') {
    const dias = diasEntre(item.ini, item.fim) + 1;
    const titulo = dias > 1 ? `Descanso · ${dias} dias` : 'Descanso';
    return `
      <div class="item-historico descanso">
        <div class="selo">—</div>
        <div class="item-texto">
          <div class="item-titulo">${titulo}</div>
          <div class="item-sub">${esc(rotuloIntervalo(item.ini, item.fim))}</div>
        </div>
      </div>`;
  }
  const { sessao } = item;
  const treino = treinosPorId[sessao.treino_id];
  return `
    <a class="item-historico item-link" href="#/inicio/sessao/${esc(sessao.id)}">
      <div class="selo">${esc(treino?.sigla ?? '?')}</div>
      <div class="item-texto">
        <div class="item-titulo">${esc(nomeCompletoTreino(treino))}</div>
        <div class="item-sub">${esc(rotuloDia(sessao.data))} · ${formatarDuracao(duracaoSessao(sessao))}</div>
      </div>
    </a>`;
}

/** Card de destaque: o treino de hoje e o botão coral de iniciar ou continuar. */
function destaqueHoje(sugestao, acao, qtdExercicios, ultima) {
  if (!sugestao?.treino) {
    return `
      <section class="card vazio-treino" aria-label="Treino de hoje">
        <h2 class="item-titulo">Nenhum treino montado ainda</h2>
        <p class="texto-apoio">Monte seus treinos para começar a registrar.</p>
        <button type="button" class="botao botao-primario" id="acao-principal">${esc(acao.rotulo)}</button>
      </section>`;
  }
  const { treino, sessao } = sugestao;
  const overline = !sessao ? 'Treino de hoje' : sessao.pausado_em ? 'Treino pausado' : 'Treino em andamento';
  const meta = `${plural(qtdExercicios, 'exercício', 'exercícios')} · ${ultima ? `última vez: ${rotuloDia(ultima.data).toLowerCase()}` : 'ainda não feito'}`;
  return `
    <section class="card-destaque" aria-label="Treino de hoje">
      <p class="destaque-overline">${overline}</p>
      <h2 class="destaque-titulo">${esc(nomeCompletoTreino(treino))}</h2>
      <p class="destaque-meta">${esc(meta)}</p>
      ${sessao ? '' : HTML_OPCAO_DESCANSO}
      <button type="button" class="botao botao-acento" id="acao-principal">${esc(acao.rotulo)}</button>
    </section>`;
}

function acaoPrincipal(sugestao) {
  if (!sugestao?.treino) {
    return { legenda: 'Nenhum treino montado ainda', rotulo: 'Montar meus treinos', executar: () => ir('ajustes') };
  }
  const nome = nomeCompletoTreino(sugestao.treino);
  if (sugestao.sessao) {
    const destino = `treinar/sessao/${sugestao.sessao.id}`;
    const legenda = sugestao.sessao.pausado_em ? `${nome} · pausado` : `${nome} · em andamento`;
    return { legenda, rotulo: 'Continuar treino', executar: () => ir(destino) };
  }
  return {
    legenda: nome,
    rotulo: 'Iniciar treino',
    executar: async ({ semDescanso }) => {
      const sessao = await iniciarSessao(sugestao.treino.id, { semDescanso });
      ir(`treinar/sessao/${sessao.id}`);
    },
  };
}

export async function render(view, rota) {
  if (rota?.params?.[0] === 'sessao' && rota.params[1]) return detalhe.render(view, rota.params[1], 'inicio');

  if (!mesVisivel) {
    const d = new Date();
    mesVisivel = { ano: d.getFullYear(), mes: d.getMonth() };
  }

  const [treinos, historico, sugestao] = await Promise.all([
    listarTreinos(), historicoRecente(6), sugerirTreino(),
  ]);
  const treinosPorId = Object.fromEntries(treinos.map((t) => [t.id, t]));
  const acao = acaoPrincipal(sugestao);
  const [itensHoje, ultimaHoje] = sugestao?.treino
    ? await Promise.all([exerciciosDoTreino(sugestao.treino.id), ultimaSessaoDoTreino(sugestao.treino.id)])
    : [[], null];

  view.classList.remove('com-acao');
  view.innerHTML = `
    ${destaqueHoje(sugestao, acao, itensHoje.length, ultimaHoje)}
    <header class="cabecalho cabecalho-mes">
      <div>
        <h1 class="titulo" id="titulo-mes"></h1>
        <p class="subtitulo" id="resumo-mes"></p>
      </div>
      <div class="cabecalho-acoes">
        <button type="button" class="botao-icone" data-passo="-1" aria-label="Mês anterior">${icone('voltar')}</button>
        <button type="button" class="botao-icone" data-passo="1" aria-label="Próximo mês">${icone('avancar')}</button>
      </div>
    </header>

    <section class="calendario" id="calendario" aria-label="Calendário de treinos"></section>
    <hr class="divisor">

    <div id="lembrete-backup"></div>
    <h2 class="rotulo-secao">Histórico recente</h2>
    <div class="lista">
      ${historico.length
        ? historico.map((item) => itemHistorico(item, treinosPorId)).join('')
        : '<div class="vazio">Seus treinos concluídos aparecem aqui.</div>'}
    </div>

    `;

  await desenharCalendario(view, treinosPorId);

  view.querySelectorAll('[data-passo]').forEach((botao) => {
    botao.onclick = () => {
      const d = new Date(mesVisivel.ano, mesVisivel.mes + Number(botao.dataset.passo), 1);
      mesVisivel = { ano: d.getFullYear(), mes: d.getMonth() };
      desenharCalendario(view, treinosPorId);
    };
  });
  const descansoLigado = view.querySelector('#opcao-descanso') ? ligarOpcaoDescanso(view) : () => true;
  $('#acao-principal', view).onclick = () => acao.executar({ semDescanso: !descansoLigado() });

  // Lembrete de backup: tudo fica só neste aparelho.
  const lembrete = await lembreteBackup();
  if (lembrete) {
    const caixa = $('#lembrete-backup', view);
    caixa.innerHTML = `
      <div class="card lembrete">
        <div class="item-texto">
          <div class="item-titulo">Hora de um backup</div>
          <div class="item-sub">Seus treinos ficam só neste aparelho. ${lembrete.ultimo ? `Último backup há ${lembrete.dias} dias.` : 'Você ainda não fez nenhum.'}</div>
        </div>
        <div class="lembrete-acoes">
          <button type="button" class="botao botao-compacto" id="fazer-backup">${icone('baixar')}Fazer backup</button>
          <button type="button" class="botao-texto" id="adiar-backup">Depois</button>
        </div>
      </div>`;
    $('#fazer-backup', view).onclick = async () => {
      const backup = await baixarBackup();
      caixa.replaceChildren();
      toast(`Backup salvo: ${resumoBackup(backup)}`);
    };
    $('#adiar-backup', view).onclick = async () => {
      await adiarLembreteBackup();
      caixa.replaceChildren();
    };
  }
}
