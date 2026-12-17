// Histórico de versões: o que mudou em cada uma (data/versoes.json).

import { historico, versaoEmUso, dataPorExtenso } from '../lib/versao.js';
import { esc } from '../ui/dom.js';
import { cabecalhoVoltar } from '../ui/controles.js';

/** Lista de mudanças de uma versão. */
export const htmlItensVersao = (v) =>
  `<ul class="novidade-itens">${v.itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;

export async function render(view) {
  const [lista, atual] = await Promise.all([historico(), versaoEmUso()]);
  view.innerHTML = `
    ${cabecalhoVoltar('Novidades', 'ajustes')}
    <div class="lista">
      ${lista.map((v) => `
        <section class="card novidade">
          <div class="novidade-topo">
            <h2 class="novidade-versao">Versão ${esc(v.versao)}</h2>
            ${v.versao === atual ? '<span class="novidade-atual">Atual</span>' : ''}
          </div>
          <div class="novidade-data">${esc(dataPorExtenso(v.data))}</div>
          ${htmlItensVersao(v)}
        </section>`).join('') || '<div class="vazio">Não foi possível carregar o histórico.</div>'}
    </div>`;
}
