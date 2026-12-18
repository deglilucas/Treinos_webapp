// Tema do app: segue o do aparelho (claro/escuro) ou fica fixo em Claro ou Noite.
// A escolha fica no IndexedDB (config `tema`) e num espelho no localStorage, que o
// script do <head> lê antes da primeira pintura para a tela não piscar.

import { getConfig, setConfig } from '../db/db.js';
import { ehNativo, plugin } from './plataforma.js';

export const TEMAS = [
  { valor: 'auto', rotulo: 'Automático' },
  { valor: 'claro', rotulo: 'Claro' },
  { valor: 'noite', rotulo: 'Noite' },
];

const COR_BARRA = { claro: '#F2F7FA', noite: '#0A1931' };

function temaEfetivo(escolha) {
  if (escolha === 'claro' || escolha === 'noite') return escolha;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'noite' : 'claro';
}

/** Aplica o tema na página e atualiza a cor da barra do navegador. */
export function aplicarTema(escolha) {
  const raiz = document.documentElement;
  if (escolha === 'claro' || escolha === 'noite') raiz.dataset.theme = escolha;
  else delete raiz.dataset.theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = COR_BARRA[temaEfetivo(escolha)];
  document.head.append(meta);
  // No APK, os ícones da barra de status e de navegação acompanham o tema do app, não o do aparelho.
  // (Estilo DARK = ícones claros, para fundo escuro.)
  if (ehNativo()) {
    // Cosmético: se o plugin falhar, o app abre do mesmo jeito.
    try {
      plugin('SystemBars').setStyle({ style: temaEfetivo(escolha) === 'noite' ? 'DARK' : 'LIGHT' }).catch(() => {});
    } catch { /* sem plugin */ }
  }
}

export async function lerTema() {
  const valor = await getConfig('tema', 'auto');
  return TEMAS.some((t) => t.valor === valor) ? valor : 'auto';
}

export async function salvarTema(escolha) {
  await setConfig('tema', escolha);
  try { localStorage.setItem('tema', escolha); } catch { /* modo privado */ }
  aplicarTema(escolha);
}

/** Na abertura: aplica o tema salvo e acompanha o aparelho enquanto estiver em Automático. */
export async function iniciarTema() {
  const escolha = await lerTema();
  try { localStorage.setItem('tema', escolha); } catch { /* modo privado */ }
  aplicarTema(escolha);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', async () => {
    if ((await lerTema()) === 'auto') aplicarTema('auto');
  });
}
