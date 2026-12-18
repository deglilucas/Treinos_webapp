// Aba Ajustes: treinos, biblioteca de exercícios e backup.
// Subtelas: #/ajustes/treino/:id, #/ajustes/treino/:id/adicionar,
// #/ajustes/exercicios, #/ajustes/exercicio/:id (ou 'novo'), #/ajustes/catalogo.

import { listarTreinos, nomeCompletoTreino } from '../db/repo.js';
import { getAll, getAllPorIndice, getConfig } from '../db/db.js';
import { criarTreino, moverTreino } from '../db/edicao.js';
import { baixarBackup, validarBackup, importarDados, resumoBackup } from '../db/backup.js';
import { rotuloDia } from '../lib/datas.js';
import { lerPreferenciasDescanso, salvarPreferenciaDescanso } from '../lib/preferencias-descanso.js';
import { definirVolume, definirCanal, testarBipes } from '../lib/alerta.js';
import { TEMAS, lerTema, salvarTema } from '../lib/tema.js';
import { esc, $, toast } from '../ui/dom.js';
import { icone } from '../ui/icones.js';
import { abrirSheet } from '../ui/sheet.js';
import { ir } from '../router.js';
import {
  suportado, permissao, estaAtivado, preferenciaLigada, ativar, desativar, instalado, observarPermissao, testar,
} from '../lib/notificacoes.js';
import * as editorTreino from './treino-editor.js';
import * as adicionarExercicio from './adicionar-exercicio.js';
import * as biblioteca from './biblioteca.js';
import * as formExercicio from './exercicio-form.js';
import * as catalogo from './catalogo.js';
import * as novidades from './novidades.js';
import { htmlItensVersao } from './novidades.js';
import { versaoEmUso, verificarAtualizacao, aplicarAtualizacao } from '../lib/versao.js';
import { ehNativo } from '../lib/plataforma.js';
import { situacaoDasImagens, baixarImagensDosTreinos } from '../lib/imagens-offline.js';

export async function render(view, rota) {
  const [sub, id, acao] = rota.params;
  if (sub === 'treino' && id && acao === 'adicionar') return adicionarExercicio.render(view, id);
  if (sub === 'treino' && id) return editorTreino.render(view, id);
  if (sub === 'exercicios') return biblioteca.render(view);
  if (sub === 'catalogo') return catalogo.render(view, rota.query);
  if (sub === 'novidades') return novidades.render(view);
  if (sub === 'exercicio' && id) return formExercicio.render(view, id, rota.query);
  ordenando = false; // entrar na aba sempre começa fora do modo de ordenar
  await principal(view);
  return () => { pararDeObservarPermissao?.(); pararDeObservarPermissao = null; };
}

// Modo de ordenar a rotação dos treinos (setas no lugar do link).
let ordenando = false;
let pararDeObservarPermissao = null;

async function principal(view) {
  const [treinos, exercicios, ultimoBackup, prefsDescanso, versao, tema] = await Promise.all([
    listarTreinos(), getAll('exercicios'), getConfig('ultimo_backup'), lerPreferenciasDescanso(), versaoEmUso(), lerTema(),
  ]);
  const contagens = await Promise.all(
    treinos.map((t) => getAllPorIndice('treino_exercicios', 'treino_id', t.id).then((l) => l.length)),
  );
  const pessoais = exercicios.filter((e) => e.personalizado && e.ativo !== false).length;

  view.innerHTML = `
    <h1 class="titulo">Ajustes</h1>

    <div class="secao-cabecalho">
      <h2 class="rotulo-secao">Meus treinos</h2>
      ${treinos.length > 1 ? `<button type="button" class="botao-texto" id="ordenar-treinos">${ordenando ? 'Pronto' : 'Ordenar'}</button>` : ''}
    </div>
    ${ordenando ? '<p class="texto-apoio fraco">O treino sugerido para hoje segue esta ordem: depois do último feito, vem o de baixo.</p>' : ''}
    <div class="lista">
      ${treinos.map((t, i) => {
        const conteudo = `
          <div class="selo">${esc(t.sigla)}</div>
          <div class="item-texto">
            <div class="item-titulo">${esc(nomeCompletoTreino(t))}</div>
            <div class="item-sub">${contagens[i] === 1 ? '1 exercício' : `${contagens[i]} exercícios`}</div>
          </div>`;
        return ordenando ? `
          <div class="item-historico">
            ${conteudo}
            <div class="ordem-botoes">
              <button type="button" class="botao-icone" data-mover-treino="${esc(t.id)}" data-delta="-1" aria-label="Subir Treino ${esc(t.sigla)}" ${i === 0 ? 'disabled' : ''}>${icone('cima')}</button>
              <button type="button" class="botao-icone" data-mover-treino="${esc(t.id)}" data-delta="1" aria-label="Descer Treino ${esc(t.sigla)}" ${i === treinos.length - 1 ? 'disabled' : ''}>${icone('baixo')}</button>
            </div>
          </div>` : `
          <a class="item-historico item-link" href="#/ajustes/treino/${esc(t.id)}">
            ${conteudo}
            ${icone('avancar')}
          </a>`;
      }).join('') || '<div class="vazio">Nenhum treino ainda.</div>'}
      ${ordenando ? '' : `<button type="button" class="botao" id="novo-treino">${icone('mais')}Novo treino</button>`}
    </div>

    <h2 class="rotulo-secao">Biblioteca</h2>
    <a class="item-historico item-link" href="#/ajustes/exercicios">
      <div class="selo">${icone('treinar')}</div>
      <div class="item-texto">
        <div class="item-titulo">Exercícios</div>
        <div class="item-sub">${exercicios.length} na biblioteca${pessoais ? ` · ${pessoais} seus` : ''}</div>
      </div>
      ${icone('avancar')}
    </a>

    <h2 class="rotulo-secao">Descanso</h2>
    <div class="card">
      <div class="linha-opcao">
        <div class="item-texto">
          <div class="item-titulo">Bipe no fim do descanso</div>
          <div class="item-sub">Um bipe por segundo nos últimos 5 segundos</div>
        </div>
        <button type="button" class="interruptor" data-preferencia="bipe" role="switch" aria-checked="${prefsDescanso.bipe}" aria-label="Bipe no fim do descanso"><span></span></button>
      </div>
      <div class="linha-opcao">
        <div class="item-texto">
          <div class="item-titulo">Iniciar a série sozinho</div>
          <div class="item-sub">Quando o descanso chega no alvo, a série começa sem você tocar em Iniciar série</div>
        </div>
        <button type="button" class="interruptor" data-preferencia="auto" role="switch" aria-checked="${prefsDescanso.auto}" aria-label="Iniciar a série sozinho"><span></span></button>
      </div>
      <div class="linha-volume">
        <div class="item-titulo">Volume dos bipes</div>
        <div class="volume-controle">
          <input type="range" id="volume-bipe" min="10" max="100" step="10" value="${prefsDescanso.volume}" aria-label="Volume dos bipes">
          <span class="volume-valor" id="volume-valor">${prefsDescanso.volume}%</span>
          <button type="button" class="botao botao-compacto" id="testar-bipe">Testar</button>
        </div>
      </div>
      ${ehNativo() ? `
      <div class="linha-volume">
        <div class="item-titulo" id="rotulo-canal">Som com a tela bloqueada usa o volume de</div>
        <div class="segmentado seletor-canal" role="group" aria-labelledby="rotulo-canal">
          <button type="button" data-canal="alarme" aria-pressed="${String(prefsDescanso.canal === 'alarme')}">Alarme</button>
          <button type="button" data-canal="midia" aria-pressed="${String(prefsDescanso.canal === 'midia')}">Mídia</button>
        </div>
      </div>
      <p class="texto-apoio fraco">Com a tela bloqueada, os bipes e o aviso do alvo tocam mesmo com o celular no vibrar, e abaixam a música enquanto soam. Alarme usa o volume de alarme do celular (botão de volume com nada tocando); Mídia usa o mesmo volume da música. Se não ouvir, aumente o volume escolhido e toque em Testar. A contagem e o início automático dependem da notificação do treino, abaixo.</p>`
      : '<p class="texto-apoio fraco">Com a tela bloqueada, o aviso dos 5 segundos vem como um som de notificação (não dá para tocar uma contagem), e a série começa sozinha pela notificação. Isso depende da notificação do treino, abaixo, e vale para descansos de até uns 5 minutos. No app Android (APK) a contagem toca com a tela bloqueada.</p>'}
    </div>

    <h2 class="rotulo-secao">Treino</h2>
    <div class="card">
      <div class="linha-opcao">
        <div class="item-texto">
          <div class="item-titulo">Notificação durante o treino</div>
          <div class="item-sub" id="estado-notificacao"></div>
        </div>
        <button type="button" class="interruptor" id="alternar-notificacao" role="switch" aria-checked="false" aria-label="Notificação durante o treino"><span></span></button>
      </div>
      <div class="linha-teste" id="linha-teste" hidden>
        <button type="button" class="botao botao-compacto" id="testar-notificacao">Enviar notificação de teste</button>
      </div>
      <p class="texto-apoio fraco diagnostico" id="diagnostico-notificacao"></p>
      <p class="texto-apoio fraco">Com o app em segundo plano, mostra o descanso ou a série atual com botão para iniciar ou concluir (e, no fim, para concluir o treino), e apita no alvo.${ehNativo() ? '' : ' O bipe funciona para alvos de até uns 5 minutos.'}</p>
    </div>

    <h2 class="rotulo-secao">Aparência</h2>
    <div class="card">
      <div class="item-titulo" id="rotulo-tema">Tema</div>
      <div class="segmentado segmentado-3 seletor-tema" role="group" aria-labelledby="rotulo-tema">
        ${TEMAS.map((t) => `<button type="button" data-tema="${t.valor}" aria-pressed="${String(t.valor === tema)}">${t.rotulo}</button>`).join('')}
      </div>
      <p class="texto-apoio fraco">Automático segue o modo claro ou escuro do aparelho. Noite é o modo escuro.</p>
    </div>

    <h2 class="rotulo-secao">Offline</h2>
    <div class="card">
      <div class="item-titulo">Fotos dos exercícios</div>
      <p class="texto-apoio" id="estado-imagens" aria-live="polite">Conferindo...</p>
      <button type="button" class="botao botao-compacto" id="baixar-imagens" hidden>Baixar as que faltam</button>
      <p class="texto-apoio fraco">As fotos dos exercícios dos seus treinos são salvas no aparelho quando você abre o app com internet, para aparecerem na academia sem sinal.</p>
    </div>

    <h2 class="rotulo-secao">Backup</h2>
    <div class="card">
      <p class="texto-apoio">Seus dados ficam só neste aparelho. Exporte um backup de vez em quando
        e guarde o arquivo fora do celular (Drive, e-mail).</p>
      <p class="texto-apoio fraco">${ultimoBackup ? `Último backup: ${esc(rotuloDia(ultimoBackup))}` : 'Nenhum backup feito ainda.'}</p>
      <div class="botoes-lado">
        <button type="button" class="botao" id="exportar">${icone('baixar')}Exportar</button>
        <button type="button" class="botao" id="importar">${icone('enviar')}Importar</button>
      </div>
      <input type="file" id="arquivo-backup" accept="application/json,.json" hidden>
    </div>

    <h2 class="rotulo-secao">Sobre</h2>
    <div class="card">
      <div class="marca">
        <img class="marca-claro" src="img/pulse-simbolo-claro.svg" alt="" width="56" height="56">
        <img class="marca-noite" src="img/pulse-simbolo-noite.svg" alt="" width="56" height="56">
        <div class="item-texto">
          <div class="marca-nome">Pulse</div>
          <div class="item-sub">Versão ${esc(versao ?? '?')}</div>
        </div>
      </div>
      <button type="button" class="botao botao-compacto botao-verificar" id="verificar-atualizacao">Verificar atualizações</button>
      <div id="resultado-atualizacao" class="resultado-atualizacao" aria-live="polite"></div>
    </div>
    <a class="item-historico item-link" href="#/ajustes/novidades">
      <div class="selo">${icone('relogio')}</div>
      <div class="item-texto">
        <div class="item-titulo">Novidades</div>
        <div class="item-sub">O que mudou em cada versão</div>
      </div>
      ${icone('avancar')}
    </a>`;

  view.querySelectorAll('[data-preferencia]').forEach((botao) => {
    botao.onclick = async () => {
      const ligar = botao.getAttribute('aria-checked') !== 'true';
      botao.setAttribute('aria-checked', String(ligar));
      await salvarPreferenciaDescanso(botao.dataset.preferencia, ligar);
    };
  });

  view.querySelectorAll('[data-tema]').forEach((botao) => {
    botao.onclick = async () => {
      await salvarTema(botao.dataset.tema);
      view.querySelectorAll('[data-tema]').forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
    };
  });

  const volume = $('#volume-bipe', view);
  definirVolume(Number(volume.value));
  volume.oninput = () => {
    $('#volume-valor', view).textContent = `${volume.value}%`;
    definirVolume(Number(volume.value));
  };
  volume.onchange = async () => {
    await salvarPreferenciaDescanso('volume', Number(volume.value));
    testarBipes();
  };
  definirCanal(prefsDescanso.canal);
  view.querySelectorAll('[data-canal]').forEach((botao) => {
    botao.onclick = async () => {
      definirCanal(botao.dataset.canal);
      await salvarPreferenciaDescanso('canal', botao.dataset.canal);
      view.querySelectorAll('[data-canal]').forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
      testarBipes();
    };
  });
  $('#testar-bipe', view).onclick = testarBipes;

  const interruptor = $('#alternar-notificacao', view);
  const nomesPermissao = { granted: 'liberada', denied: 'bloqueada', default: 'ainda não pedida', 'sem-suporte': 'sem suporte' };
  const mostrarNotificacao = () => {
    if (!interruptor.isConnected) return;
    const perm = permissao();
    const ligado = estaAtivado();
    interruptor.setAttribute('aria-checked', String(ligado));
    interruptor.disabled = perm === 'sem-suporte';
    $('#estado-notificacao', view).textContent = !suportado() ? 'Este navegador não suporta notificações'
      : perm === 'denied' ? 'Bloqueada. Toque no botão para ver como liberar'
        : ligado ? 'Ativada' : 'Desativada';
    $('#linha-teste', view).hidden = !ligado;
    // Estado real, para conferir (e mandar print) se algo não funcionar.
    $('#diagnostico-notificacao', view).textContent = `Permissão do sistema: ${nomesPermissao[perm] ?? perm}`
      + ` · ${instalado() ? 'app instalado' : 'aberto no navegador'}`
      + ` · preferência no app: ${preferenciaLigada() ? 'ligada' : 'desligada'}`;
  };
  mostrarNotificacao();
  // A permissão muda fora do app (configurações do Android/Chrome): acompanha ao vivo.
  pararDeObservarPermissao?.();
  pararDeObservarPermissao = observarPermissao(mostrarNotificacao);

  const comoLiberar = async () => {
    const passos = ehNativo()
      ? '1. Abra as Configurações do Android → Apps → Pulse → Notificações e ative.\n'
        + '2. Volte aqui e toque em Verificar de novo.'
      : instalado()
      ? '1. Abra as Configurações do Android → Apps → Pulse → Notificações e ative.\n'
        + '2. Se não aparecer "Pulse", faça o mesmo em Apps → Chrome → Notificações.\n'
        + '3. Volte aqui e toque em Verificar de novo.'
      : '1. No Chrome, toque no ícone à esquerda do endereço → Permissões → Notificações → Permitir.\n'
        + '2. Confira também Configurações do Android → Apps → Chrome → Notificações.\n'
        + '3. Volte aqui e toque em Verificar de novo.';
    const escolha = await abrirSheet({
      titulo: 'Notificação bloqueada',
      texto: `O sistema está bloqueando as notificações deste app, e o app não consegue pedir de novo sozinho.\n\n${passos}`,
      acoes: [{ id: 'verificar', rotulo: 'Verificar de novo', primario: true }],
      rotuloFechar: 'Fechar',
    });
    if (escolha !== 'verificar') return;
    if (permissao() === 'denied') toast('Ainda bloqueada no sistema');
    else if ((await ativar()) === 'granted') toast('Notificação ativada');
    mostrarNotificacao();
  };

  interruptor.onclick = async () => {
    if (estaAtivado()) await desativar();
    else if (permissao() === 'denied') await comoLiberar();
    else {
      const resultado = await ativar();
      if (resultado === 'denied') await comoLiberar();
      else if (resultado !== 'granted') toast('A permissão não foi dada. Tente de novo e toque em Permitir.');
    }
    mostrarNotificacao();
  };

  $('#testar-notificacao', view).onclick = async () => {
    try {
      await testar();
      toast('Notificação de teste enviada');
    } catch (err) {
      toast(`Não deu pra mostrar: ${err.message}`);
    }
  };

  const estadoImagens = $('#estado-imagens', view);
  const botaoImagens = $('#baixar-imagens', view);
  const mostrarImagens = async () => {
    const { total, salvas } = await situacaoDasImagens();
    if (!estadoImagens.isConnected) return;
    estadoImagens.textContent = !total ? 'Nenhuma foto nos seus treinos.'
      : salvas === total ? `Todas salvas: ${total} fotos.` : `${salvas} de ${total} fotos salvas neste aparelho.`;
    botaoImagens.hidden = !total || salvas === total;
  };
  mostrarImagens().catch(() => { estadoImagens.textContent = ''; });
  botaoImagens.onclick = async () => {
    botaoImagens.disabled = true;
    const { falhas } = await baixarImagensDosTreinos((feitas, total) => {
      if (estadoImagens.isConnected) estadoImagens.textContent = `Baixando... ${feitas} de ${total}`;
    });
    botaoImagens.disabled = false;
    await mostrarImagens();
    if (falhas) toast(`${falhas} fotos não baixaram. Confira a internet e tente de novo.`);
  };

  const botaoVerificar = $('#verificar-atualizacao', view);
  const resultadoAtualizacao = $('#resultado-atualizacao', view);
  botaoVerificar.onclick = async () => {
    botaoVerificar.disabled = true;
    resultadoAtualizacao.textContent = 'Verificando...';
    const r = await verificarAtualizacao();
    botaoVerificar.disabled = false;
    if (r.estado === 'sem-rede') {
      resultadoAtualizacao.textContent = 'Sem conexão. Tente de novo quando estiver online.';
    } else if (r.estado === 'atual') {
      resultadoAtualizacao.textContent = `Você está na versão mais recente (${r.versao}).`;
    } else {
      resultadoAtualizacao.innerHTML = `
        <p class="texto-apoio"><strong>Versão ${esc(r.ultima)} disponível.</strong> Você está na ${esc(r.versao)}.</p>
        ${r.novidades.map((v) => `<div class="novidade-resumo"><div class="novidade-data">${esc(v.versao)}</div>${htmlItensVersao(v)}</div>`).join('')}
        ${ehNativo() && !r.apkUrl ? '<p class="texto-apoio fraco">O arquivo da nova versão ainda está sendo preparado. Tente de novo em alguns minutos.</p>' : `<button type="button" class="botao botao-primario" id="aplicar-atualizacao">Atualizar agora</button>`}
        ${ehNativo() ? '<p class="texto-apoio fraco" id="dica-atualizacao">O app baixa a nova versão e abre o instalador do Android: é só confirmar. Seus treinos ficam. Na primeira vez, o Android pede para permitir que o Pulse instale apps.</p>' : ''}`;
      const aplicar = $('#aplicar-atualizacao', view);
      if (aplicar) aplicar.onclick = async (e) => {
        const botao = e.currentTarget;
        if (!ehNativo()) {
          botao.disabled = true;
          botao.textContent = 'Atualizando...';
          aplicarAtualizacao(r.apkUrl);
          return;
        }
        botao.disabled = true;
        botao.textContent = 'Preparando...';
        try {
          const andamento = await aplicarAtualizacao(r.apkUrl, (feito, total) => {
            botao.textContent = total > 0 ? `Baixando ${Math.round((feito * 100) / total)}%` : 'Baixando...';
          });
          if (andamento === 'permissao') {
            botao.disabled = false;
            botao.textContent = 'Atualizar agora';
            $('#dica-atualizacao', view).textContent = 'Na tela que abriu, ative "Permitir desta fonte" para o Pulse, volte aqui e toque em Atualizar agora de novo.';
          } else {
            botao.textContent = 'Abrindo o instalador...';
          }
        } catch (err) {
          botao.disabled = false;
          botao.textContent = 'Tentar de novo';
          toast(`Não deu para baixar: ${err.message}`);
        }
      };
    }
  };

  const botaoOrdenar = $('#ordenar-treinos', view);
  if (botaoOrdenar) botaoOrdenar.onclick = () => { ordenando = !ordenando; principal(view); };
  view.querySelectorAll('[data-mover-treino]').forEach((b) => {
    b.onclick = async () => {
      await moverTreino(b.dataset.moverTreino, Number(b.dataset.delta));
      principal(view);
    };
  });

  const botaoNovo = $('#novo-treino', view);
  if (botaoNovo) botaoNovo.onclick = async () => {
    const treino = await criarTreino();
    ir(`ajustes/treino/${treino.id}`);
  };

  $('#exportar', view).onclick = async () => {
    const backup = await baixarBackup();
    toast(`Backup exportado: ${resumoBackup(backup)}`);
    principal(view);
  };

  const entrada = $('#arquivo-backup', view);
  $('#importar', view).onclick = () => entrada.click();
  entrada.onchange = async () => {
    const arquivo = entrada.files[0];
    entrada.value = '';
    if (!arquivo) return;
    let backup;
    try {
      backup = validarBackup(await arquivo.text());
    } catch (err) {
      toast(err.message);
      return;
    }
    const ok = await abrirSheet({
      titulo: 'Substituir os dados?',
      texto: `O backup tem ${resumoBackup(backup)}. Tudo o que está neste aparelho agora será trocado por ele.`,
      acoes: [{ id: 'sim', rotulo: 'Importar backup', primario: true }],
    });
    if (!ok) return;
    await importarDados(backup);
    toast('Backup importado');
    ir('inicio');
  };
}
