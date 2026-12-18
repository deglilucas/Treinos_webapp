// Backup completo em JSON: exporta todos os stores e restaura substituindo tudo.
//
// O arquivo tem duas partes:
//   dados    os registros do banco como estão (ids, horários em ms). É o que a
//            importação lê, e a única parte que importa para restaurar.
//   leitura  as mesmas informações em linguagem de gente (nomes, datas, pesos),
//            só para abrir o arquivo e conferir. A importação a ignora, então
//            editar a leitura não muda nada.

import { tx, req, getConfig, setConfig, getAllPorIndice } from './db.js';
import { DB_VERSAO } from './schema.js';
import { chaveData } from '../lib/datas.js';
import { duracaoSessao } from '../lib/timer.js';
import { nomeCompletoTreino } from './repo.js';
import { versaoEmUso } from '../lib/versao.js';
import { ehNativo, plugin } from '../lib/plataforma.js';

const STORES = [
  'exercicios', 'treinos', 'treino_exercicios', 'sessoes',
  'series_registradas', 'medidas_corporais', 'config',
];

const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Treinos, histórico e medidas com nomes e datas legíveis, a partir de `dados`. */
export function montarLeitura(dados) {
  const exercicios = new Map((dados.exercicios ?? []).map((e) => [e.id, e]));
  const nomeEx = (id) => exercicios.get(id)?.nome ?? id;
  const treinos = new Map((dados.treinos ?? []).map((t) => [t.id, t]));

  const planos = [...(dados.treinos ?? [])].sort((a, b) => a.ordem - b.ordem).map((t) => ({
    treino: nomeCompletoTreino(t),
    exercicios: (dados.treino_exercicios ?? [])
      .filter((i) => i.treino_id === t.id)
      .sort((a, b) => a.ordem - b.ordem)
      .map((i) => ({
        exercicio: nomeEx(i.exercicio_id),
        series: i.series,
        descanso_seg: i.descanso_padrao,
        ...(i.duracao_alvo ? { duracao_alvo_seg: i.duracao_alvo } : {}),
      })),
  }));

  const historico = [...(dados.sessoes ?? [])].sort((a, b) => b.hora_inicio - a.hora_inicio).map((s) => ({
    data: s.data,
    treino: treinos.has(s.treino_id) ? nomeCompletoTreino(treinos.get(s.treino_id)) : s.treino_id,
    situacao: s.status === 'concluida' ? 'concluído' : 'em andamento',
    inicio: hhmm(s.hora_inicio),
    ...(s.hora_fim ? { fim: hhmm(s.hora_fim), duracao_min: Math.round(duracaoSessao(s) / 60000) } : {}),
    series: (dados.series_registradas ?? [])
      .filter((x) => x.sessao_id === s.id)
      .sort((a, b) => a.registrada_em - b.registrada_em)
      .map((x) => ({
        exercicio: nomeEx(x.exercicio_id),
        serie: x.numero_serie,
        ...(x.peso != null ? { peso_kg: x.peso } : {}),
        ...(x.reps != null ? { reps: x.reps } : {}),
        ...(x.duracao != null ? { duracao_seg: x.duracao } : {}),
        ...(x.descanso_seg != null ? { descanso_seg: x.descanso_seg } : {}),
      })),
  }));

  const medidas = [...(dados.medidas_corporais ?? [])].sort((a, b) => b.data.localeCompare(a.data)).map((m) => ({
    data: m.data,
    ...(m.peso_corporal != null ? { peso_corporal_kg: m.peso_corporal } : {}),
    ...(m.medidas && Object.keys(m.medidas).length ? { medidas_cm: m.medidas } : {}),
  }));

  return { treinos: planos, historico, medidas };
}

export async function exportarDados() {
  const dados = await tx(STORES, 'readonly', async (t) => {
    const saida = {};
    for (const nome of STORES) saida[nome] = await req(t.objectStore(nome).getAll());
    return saida;
  });
  return {
    app: 'treinos',
    versao_app: await versaoEmUso(),
    versao_db: DB_VERSAO,
    exportado_em: new Date().toISOString(),
    resumo: resumoBackup({ dados }),
    leitura: montarLeitura(dados),
    dados,
  };
}

/** Lê o arquivo e confere se é um backup deste app. Lança erro com mensagem legível. */
export function validarBackup(texto) {
  let json;
  try { json = JSON.parse(texto); } catch { throw new Error('O arquivo não é um JSON válido.'); }
  if (json?.app !== 'treinos' || typeof json.dados !== 'object') {
    throw new Error('Esse arquivo não é um backup do Pulse.');
  }
  if (json.versao_db > DB_VERSAO) {
    throw new Error('Backup feito numa versão mais nova do app. Atualize o app antes de importar.');
  }
  return json;
}

/** Apaga tudo e grava o conteúdo do backup, numa transação só (ou vai tudo, ou nada). */
export function importarDados(backup) {
  return tx(STORES, 'readwrite', (t) => {
    for (const nome of STORES) {
      const store = t.objectStore(nome);
      store.clear();
      for (const registro of backup.dados[nome] ?? []) store.put(registro);
    }
    // O arquivo importado passa a ser o último backup conhecido.
    const quando = new Date(backup.exportado_em);
    if (!Number.isNaN(quando.getTime())) t.objectStore('config').put({ chave: 'ultimo_backup', valor: chaveData(quando) });
  });
}

/** Gera o arquivo, baixa e marca a data do último backup. Retorna o backup. */
export async function baixarBackup() {
  const backup = await exportarDados();
  const texto = JSON.stringify(backup, null, 2);
  const nome = `pulse-backup-${chaveData()}.json`;
  if (ehNativo()) {
    // Grava no cache do app e abre o menu de compartilhar (Drive, e-mail, WhatsApp, Arquivos).
    const { uri } = await plugin('Filesystem').writeFile({ path: nome, data: texto, directory: 'CACHE', encoding: 'utf8' });
    await plugin('Share').share({ title: 'Backup do Pulse', dialogTitle: 'Salvar backup', url: uri });
  } else {
    baixarNoNavegador(texto, nome);
  }
  await setConfig('ultimo_backup', chaveData());
  return backup;
}

function baixarNoNavegador(texto, nome) {
  const blob = new Blob([texto], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const DIAS_SEM_BACKUP = 30;
const DIAS_ADIAR = 7;
const TREINOS_PARA_LEMBRAR = 3;

/**
 * Se está na hora de lembrar do backup: já tem alguns treinos feitos, nenhum
 * backup há 30 dias (ou nunca) e o lembrete não foi adiado.
 * @returns {Promise<{ultimo: string|null} | null>}
 */
export async function lembreteBackup(hoje = chaveData()) {
  const [ultimo, adiadoAte, feitos] = await Promise.all([
    getConfig('ultimo_backup'),
    getConfig('backup_adiado_ate'),
    getAllPorIndice('sessoes', 'status', 'concluida'),
  ]);
  if (feitos.length < TREINOS_PARA_LEMBRAR) return null;
  if (adiadoAte && adiadoAte > hoje) return null;
  const dias = ultimo ? Math.round((new Date(`${hoje}T12:00`) - new Date(`${ultimo}T12:00`)) / 86400000) : Infinity;
  return dias >= DIAS_SEM_BACKUP ? { ultimo, dias } : null;
}

export async function adiarLembreteBackup(hoje = new Date()) {
  const ate = new Date(hoje);
  ate.setDate(ate.getDate() + DIAS_ADIAR);
  await setConfig('backup_adiado_ate', chaveData(ate));
}

export function resumoBackup(backup) {
  const d = backup.dados;
  const concluidas = (d.sessoes ?? []).filter((s) => s.status === 'concluida').length;
  return `${(d.treinos ?? []).length} treinos, ${concluidas} sessões e ${(d.series_registradas ?? []).length} séries`;
}
