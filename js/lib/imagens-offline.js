// Fotos dos exercícios dos seus treinos, salvas no aparelho para abrir sem internet.
// Baixa em segundo plano ao abrir o app (só o que ainda não está salvo) e dá para forçar em Ajustes.

import { listarTreinos, exerciciosDoTreino } from '../db/repo.js';
import { imagemIdDe, urlsDaImagem, estaNoCache, garantirNoCache } from './midia.js';

/** Todas as fotos dos exercícios que estão em algum treino. */
export async function urlsDosTreinos() {
  const urls = new Set();
  for (const treino of await listarTreinos()) {
    for (const item of await exerciciosDoTreino(treino.id)) {
      urlsDaImagem(imagemIdDe(item.exercicio)).forEach((u) => urls.add(u));
    }
  }
  return [...urls];
}

/** @returns {Promise<{total: number, salvas: number}>} */
export async function situacaoDasImagens() {
  const urls = await urlsDosTreinos();
  const salvas = (await Promise.all(urls.map(estaNoCache))).filter(Boolean).length;
  return { total: urls.length, salvas };
}

/**
 * Baixa o que falta, poucas por vez para não disputar banda com o treino.
 * @param {(feitas: number, total: number) => void} [aoProgresso]
 * @returns {Promise<{baixadas: number, falhas: number}>}
 */
export async function baixarImagensDosTreinos(aoProgresso) {
  const todas = await urlsDosTreinos();
  const faltam = [];
  for (const url of todas) if (!(await estaNoCache(url))) faltam.push(url);

  let feitas = 0;
  let falhas = 0;
  const fila = [...faltam];
  const trabalhador = async () => {
    for (let url = fila.shift(); url; url = fila.shift()) {
      try { await garantirNoCache(url); } catch { falhas++; }
      aoProgresso?.(++feitas, faltam.length);
    }
  };
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  return { baixadas: faltam.length - falhas, falhas };
}

/** Na abertura do app, com internet: completa o que falta, sem atrapalhar. */
export function baixarEmSegundoPlano() {
  setTimeout(() => {
    if (navigator.onLine) baixarImagensDosTreinos().catch(() => {});
  }, 4000);
}
