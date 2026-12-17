// Preferências do descanso, guardadas em `config` (valem para todos os treinos).
// O service worker lê as mesmas chaves direto do banco (sw-treino.js).
//   bipe_descanso  bipe a cada segundo nos últimos 5 s do descanso
//   descanso_auto  ao chegar no alvo do descanso, a próxima série começa sozinha

import { getConfig, setConfig } from '../db/db.js';

export const AVISO_DESCANSO_S = 5;

export const CHAVES = { bipe: 'bipe_descanso', auto: 'descanso_auto' };

export async function lerPreferenciasDescanso() {
  const [bipe, auto] = await Promise.all([getConfig(CHAVES.bipe, false), getConfig(CHAVES.auto, false)]);
  return { bipe: bipe === true, auto: auto === true };
}

export const salvarPreferenciaDescanso = (chave, ligado) => setConfig(CHAVES[chave], ligado);
