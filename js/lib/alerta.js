// Aviso de fim de descanso: vibração + bipe curto, e a contagem dos últimos segundos.
// O áudio só pode ser liberado a partir de um toque do usuário, por isso
// prepararAudio() é chamado ao registrar uma série.

import { ehNativo, plugin } from './plataforma.js';

let ctx;
let volume = 0.8; // 0..1, escolhido em Ajustes
let canal = 'alarme'; // só no APK: de qual volume do aparelho vêm os bipes da tela bloqueada

/** @param {number} porcento 10..100 */
export function definirVolume(porcento) {
  volume = Math.min(1, Math.max(0.1, porcento / 100));
}

// Onda quadrada: soa bem mais alto que a senoide no alto-falante do celular,
// com o mesmo pico. O pico vai até 0,9 no volume máximo.
function bipe(inicio, duracao, frequencia) {
  const osc = ctx.createOscillator();
  const ganho = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = frequencia;
  ganho.gain.setValueAtTime(0.0001, inicio);
  ganho.gain.exponentialRampToValueAtTime(0.9 * volume, inicio + 0.015);
  ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
  osc.connect(ganho).connect(ctx.destination);
  osc.start(inicio);
  osc.stop(inicio + duracao + 0.02);
  return osc;
}

export function prepararAudio() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* sem áudio, fica só a vibração */ }
}

export function alertar() {
  navigator.vibrate?.([200, 100, 200]);
  if (!ctx) return;
  const t = ctx.currentTime;
  [0, 0.28].forEach((atraso) => bipe(t + atraso, 0.2, 880));
}

export function definirCanal(novo) {
  canal = novo === 'midia' ? 'midia' : 'alarme';
}

/** Para ouvir o volume em Ajustes: um bipe da contagem e o aviso do alvo. */
export function testarBipes() {
  // No APK o teste usa o som nativo, o mesmo que toca com a tela bloqueada.
  if (ehNativo()) {
    plugin('PulseTreino').testarBipe({ volume: Math.round(volume * 100), canal }).catch(() => {});
    return;
  }
  prepararAudio();
  if (!ctx) return;
  agendarContagem(1000, 1);
  setTimeout(alertar, 700);
}

/**
 * Contagem regressiva: um bipe curto a cada segundo até o alvo (faltando 5, 4,
 * 3, 2, 1). Os bipes são agendados no relógio do áudio, então saem no tempo
 * certo mesmo que a tela demore a redesenhar. O bipe do alvo em si continua
 * sendo o alertar().
 * @param {number} msAteAlvo quanto falta para o alvo
 * @returns {() => void} cancela os bipes que ainda não tocaram
 */
export function agendarContagem(msAteAlvo, segundos = 5) {
  if (!ctx) return () => {};
  const t0 = ctx.currentTime;
  const osciladores = [];
  for (let k = segundos; k >= 1; k--) {
    const atraso = (msAteAlvo - k * 1000) / 1000;
    if (atraso < -0.3) continue; // esse segundo já passou
    osciladores.push(bipe(t0 + Math.max(0, atraso), 0.13, 660));
  }
  return () => osciladores.forEach((o) => { try { o.stop(); } catch { /* já tocou */ } });
}
