package io.github.deglilucas.pulse;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;

/**
 * Bipes do descanso gerados em código (onda quadrada, como no app web) e tocados num AudioTrack.
 * Funcionam com a tela bloqueada e com o celular no vibrar: o som sai no canal de alarme (ou de
 * mídia, a escolha é do usuário) e abaixa o volume da música que estiver tocando enquanto dura.
 */
final class Bipes {
    private static final int TAXA = 44100;

    /** Uma nota: início em ms (a partir do começo do trecho), duração em ms, frequência em Hz. */
    static final class Nota {
        final long inicioMs;
        final int duracaoMs;
        final int hz;

        Nota(long inicioMs, int duracaoMs, int hz) {
            this.inicioMs = inicioMs;
            this.duracaoMs = duracaoMs;
            this.hz = hz;
        }
    }

    private Bipes() {}

    /** Toca as notas e só volta quando terminar (chame fora da thread principal). */
    static void tocar(Context contexto, Nota[] notas, long totalMs, int volumePorcento, String canal) {
        if (notas.length == 0) return;
        float volume = Math.min(1f, Math.max(0.1f, volumePorcento / 100f));
        short[] pcm = sintetizar(notas, totalMs, volume);

        int uso = "midia".equals(canal) ? AudioAttributes.USAGE_MEDIA : AudioAttributes.USAGE_ALARM;
        AudioAttributes atributos = new AudioAttributes.Builder()
            .setUsage(uso)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        AudioManager am = (AudioManager) contexto.getSystemService(Context.AUDIO_SERVICE);
        AudioFocusRequest foco = null;
        if (am != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Pede o foco só por um instante: quem estiver tocando (Spotify) abaixa o volume e volta depois.
            foco = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(atributos)
                .setOnAudioFocusChangeListener(mudanca -> { })
                .build();
            am.requestAudioFocus(foco);
        }

        AudioTrack faixa = null;
        try {
            faixa = new AudioTrack.Builder()
                .setAudioAttributes(atributos)
                .setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(TAXA)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build())
                .setBufferSizeInBytes(pcm.length * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();
            faixa.write(pcm, 0, pcm.length);
            faixa.play();
            Thread.sleep(totalMs + 200);
        } catch (InterruptedException interrompido) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException erro) {
            // Sem áudio (ou aparelho ocupado): a vibração e a notificação ainda avisam.
        } finally {
            if (faixa != null) {
                try { faixa.stop(); } catch (RuntimeException ignorado) { }
                faixa.release();
            }
            if (am != null && foco != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                am.abandonAudioFocusRequest(foco);
            }
        }
    }

    private static short[] sintetizar(Nota[] notas, long totalMs, float volume) {
        int total = (int) (totalMs * TAXA / 1000);
        short[] pcm = new short[total];
        for (Nota nota : notas) {
            int inicio = (int) (nota.inicioMs * TAXA / 1000);
            int tamanho = nota.duracaoMs * TAXA / 1000;
            int meiaOnda = Math.max(1, TAXA / (2 * nota.hz));
            int subida = TAXA / 200;   // 5 ms
            int descida = TAXA / 40;   // 25 ms
            for (int i = 0; i < tamanho; i++) {
                int posicao = inicio + i;
                if (posicao < 0 || posicao >= total) continue;
                float envelope = 1f;
                if (i < subida) envelope = i / (float) subida;
                else if (i > tamanho - descida) envelope = (tamanho - i) / (float) descida;
                float onda = ((i / meiaOnda) % 2 == 0) ? 1f : -1f;
                int amostra = pcm[posicao] + (int) (onda * envelope * 0.9f * volume * Short.MAX_VALUE);
                pcm[posicao] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, amostra));
            }
        }
        return pcm;
    }

    /** Os bipes da contagem: um a cada segundo nos últimos `segundos`, a partir de `inicioReal`. */
    static Nota[] contagem(long alvoEmMs, long inicioRealMs, int segundos) {
        java.util.ArrayList<Nota> lista = new java.util.ArrayList<>();
        for (int k = segundos; k >= 1; k--) {
            long quando = (alvoEmMs - k * 1000L) - inicioRealMs;
            if (quando < -300) continue; // esse segundo já passou
            lista.add(new Nota(Math.max(0, quando), 130, 660));
        }
        return lista.toArray(new Nota[0]);
    }

    /** O aviso do alvo: dois bipes agudos. */
    static Nota[] alvo() {
        return new Nota[] { new Nota(0, 200, 880), new Nota(280, 200, 880) };
    }
}
