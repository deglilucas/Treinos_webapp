// Preferências do descanso, guardadas em `config` (valem para todos os treinos).
// O service worker lê as mesmas chaves direto do banco (sw-treino.js).
//   bipe_descanso  bipe a cada segundo nos últimos 5 s do descanso
//   descanso_auto  ao chegar no alvo do descanso, a próxima série começa sozinha
//   volume_bipe    volume dos bipes do app, 10 a 100 (a notificação usa o volume do sistema)
//   canal_bipe     só no APK: 'alarme' ou 'midia', o volume do aparelho que os bipes da tela bloqueada usam

import { getConfig, setConfig } from '../db/db.js';

export const AVISO_DESCANSO_S = 5;

export const CHAVES = { bipe: 'bipe_descanso', auto: 'descanso_auto', volume: 'volume_bipe', canal: 'canal_bipe' };
export const VOLUME_PADRAO = 80;

export async function lerPreferenciasDescanso() {
  const [bipe, auto, volume, canal] = await Promise.all([
    getConfig(CHAVES.bipe, false), getConfig(CHAVES.auto, false), getConfig(CHAVES.volume, VOLUME_PADRAO), getConfig(CHAVES.canal, 'alarme'),
  ]);
  return { bipe: bipe === true, auto: auto === true, volume: Number(volume) || VOLUME_PADRAO, canal: canal === 'midia' ? 'midia' : 'alarme' };
}

export const salvarPreferenciaDescanso = (chave, valor) => setConfig(CHAVES[chave], valor);
