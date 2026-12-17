// Aviso de fim de descanso: vibração + bipe curto, e a contagem dos últimos segundos.
// O áudio só pode ser liberado a partir de um toque do usuário, por isso
// prepararAudio() é chamado ao registrar uma série.

let ctx;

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
  [0, 0.28].forEach((atraso) => {
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.frequency.value = 880;
    ganho.gain.setValueAtTime(0.0001, t + atraso);
    ganho.gain.exponentialRampToValueAtTime(0.35, t + atraso + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, t + atraso + 0.2);
    osc.connect(ganho).connect(ctx.destination);
    osc.start(t + atraso);
    osc.stop(t + atraso + 0.22);
  });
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
    const inicio = t0 + Math.max(0, atraso);
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.frequency.value = 660;
    ganho.gain.setValueAtTime(0.0001, inicio);
    ganho.gain.exponentialRampToValueAtTime(0.3, inicio + 0.015);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.13);
    osc.connect(ganho).connect(ctx.destination);
    osc.start(inicio);
    osc.stop(inicio + 0.15);
    osciladores.push(osc);
  }
  return () => osciladores.forEach((o) => { try { o.stop(); } catch { /* já tocou */ } });
}
