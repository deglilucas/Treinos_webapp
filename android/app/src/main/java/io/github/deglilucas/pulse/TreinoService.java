package io.github.deglilucas.pulse;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Serviço em primeiro plano do treino em andamento. Quem decide a fase (descanso, série, fim)
 * é o app web, que lê o banco e manda o estado pronto para cá (js/lib/treino-nativo.js).
 * Este serviço faz o que a página não consegue com a tela bloqueada:
 *   - mostra a notificação fixa com os botões, com contagem regressiva;
 *   - agenda alarmes exatos para os bipes dos últimos segundos e o aviso do alvo;
 *   - toca os bipes no canal de alarme (ou de mídia) e vibra;
 *   - repassa o toque nos botões à página, que executa a ação no banco.
 * Com o app à vista, quem avisa é a própria página; aqui só atua quando o app está em segundo plano.
 */
public class TreinoService extends Service {
    static final String A_ATUALIZAR = "io.github.deglilucas.pulse.ATUALIZAR";
    static final String A_PARAR = "io.github.deglilucas.pulse.PARAR";
    static final String A_BOTAO = "io.github.deglilucas.pulse.BOTAO";
    static final String A_ALARME = "io.github.deglilucas.pulse.ALARME";
    static final String A_CONCLUIDO = "io.github.deglilucas.pulse.CONCLUIDO";

    static final String CANAL_TREINO = "treino_andamento";
    static final String CANAL_AVISOS = "treino_avisos";
    static final int ID_TREINO = 4101;
    static final int ID_AVISO = 4102;

    private static final int AVISO_SEGUNDOS = 5;
    private static final int ALARME_CONTAGEM = 1;
    private static final int ALARME_ALVO = 2;

    /** Instância em execução, para a ponte falar com ela sem iniciar o serviço de novo (isso é restrito em segundo plano). */
    static volatile TreinoService instancia;

    private final Handler principal = new Handler(Looper.getMainLooper());
    private final ExecutorService audio = Executors.newSingleThreadExecutor();
    private JSONObject fase;
    private String chaveAgendada = "";
    private String tituloTemporario = null;
    private PowerManager.WakeLock acordar;
    private boolean emPrimeiroPlano = false;

    @Override
    public void onCreate() {
        super.onCreate();
        instancia = this;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** Chamado pela ponte: roda sempre na thread principal, como os demais comandos. */
    void receber(String acao, String json, long duracaoMs) {
        principal.post(() -> {
            if (A_ATUALIZAR.equals(acao)) atualizar(json);
            else if (A_CONCLUIDO.equals(acao)) aoConcluir(duracaoMs);
            else encerrar(true);
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Quem inicia o serviço com startForegroundService() tem 5 s para chamar startForeground(),
        // faça o comando o que fizer depois (inclusive encerrar).
        garantirPrimeiroPlano();
        String acao = intent != null ? intent.getAction() : null;
        if (acao == null) {
            // Reiniciado pelo sistema sem estado: o app web manda o estado de novo quando abrir.
            encerrar(true);
            return START_NOT_STICKY;
        }
        switch (acao) {
            case A_ATUALIZAR:
                atualizar(intent.getStringExtra("json"));
                break;
            case A_BOTAO:
                aoTocarBotao(intent.getStringExtra("id"));
                break;
            case A_ALARME:
                aoAlarme(intent.getIntExtra("tipo", 0), intent.getStringExtra("chave"));
                break;
            case A_CONCLUIDO:
                aoConcluir(intent.getLongExtra("duracaoMs", 0));
                break;
            case A_PARAR:
            default:
                encerrar(true);
                break;
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        instancia = null;
        cancelarAlarmes();
        audio.shutdownNow();
        liberar();
        super.onDestroy();
    }

    // ---------- Estado e notificação ----------

    private void atualizar(String json) {
        try {
            fase = new JSONObject(json);
        } catch (JSONException | NullPointerException erro) {
            return;
        }
        tituloTemporario = null;
        mostrar(null);
        agendar();
    }

    private void garantirPrimeiroPlano() {
        if (emPrimeiroPlano) return;
        Notification n = montar(fase != null ? fase.optString("titulo") : "Treino em andamento", fase != null ? fase.optString("corpo") : "");
        iniciarPrimeiroPlano(n);
    }

    private void iniciarPrimeiroPlano(Notification n) {
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(ID_TREINO, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(ID_TREINO, n);
        }
        emPrimeiroPlano = true;
    }

    /** `titulo` sobrepõe o da fase (para os avisos "Descanso acabando", "Descanso completo"...). */
    private void mostrar(String titulo) {
        if (fase == null) return;
        Notification n = montar(titulo != null ? titulo : fase.optString("titulo"), fase.optString("corpo"));
        iniciarPrimeiroPlano(n);
    }

    private Notification montar(String titulo, String corpo) {
        criarCanais(this);
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent aoTocar = PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CANAL_TREINO)
            .setSmallIcon(R.drawable.ic_stat_pulse)
            .setContentTitle(titulo)
            .setContentText(corpo)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(corpo))
            .setContentIntent(aoTocar)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setColor(0xFF2A4DD7)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);

        long alvo = fase != null ? fase.optLong("alvoEm", 0) : 0;
        if (alvo > System.currentTimeMillis()) {
            b.setWhen(alvo).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
        } else {
            b.setShowWhen(false);
        }

        JSONArray acoes = fase != null ? fase.optJSONArray("acoes") : null;
        if (acoes != null) {
            for (int i = 0; i < acoes.length() && i < 3; i++) {
                JSONObject a = acoes.optJSONObject(i);
                if (a == null) continue;
                String id = a.optString("id");
                Intent botao = new Intent(this, TreinoService.class).setAction(A_BOTAO).putExtra("id", id);
                PendingIntent pi = PendingIntent.getService(this, 100 + i, botao, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                b.addAction(0, a.optString("rotulo"), pi);
            }
        }
        return b.build();
    }

    static void criarCanais(Context contexto) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = contexto.getSystemService(NotificationManager.class);
        if (nm == null) return;
        // O canal antigo ("treino", importância baixa) era tratado como silencioso e a One UI o escondia
        // da tela de bloqueio. A importância de um canal não sobe depois de criado: por isso um canal novo.
        if (nm.getNotificationChannel("treino") != null) nm.deleteNotificationChannel("treino");

        if (nm.getNotificationChannel(CANAL_TREINO) == null) {
            // Importância padrão para aparecer na tela de bloqueio como app em andamento; sem som nem
            // vibração, porque quem apita são os bipes do serviço.
            NotificationChannel treino = new NotificationChannel(CANAL_TREINO, "Treino em andamento", NotificationManager.IMPORTANCE_DEFAULT);
            treino.setDescription("Descanso e série atuais, com botões para avançar");
            treino.setSound(null, null);
            treino.enableVibration(false);
            treino.enableLights(false);
            treino.setShowBadge(false);
            treino.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(treino);
        }
        if (nm.getNotificationChannel(CANAL_AVISOS) == null) {
            NotificationChannel avisos = new NotificationChannel(CANAL_AVISOS, "Avisos do treino", NotificationManager.IMPORTANCE_DEFAULT);
            avisos.setDescription("Treino concluído e teste de notificação");
            avisos.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(avisos);
        }
    }

    // ---------- Alarmes ----------

    private void agendar() {
        long alvo = fase.optLong("alvoEm", 0);
        String chave = fase.optString("chave") + ":" + alvo;
        if (chave.equals(chaveAgendada)) return; // mesma fase: os alarmes já estão marcados
        cancelarAlarmes();
        chaveAgendada = chave;
        long agora = System.currentTimeMillis();
        if (alvo <= agora) return;

        boolean contagem = "descanso".equals(fase.optString("fase")) && fase.optBoolean("bipe");
        if (contagem) alarme(ALARME_CONTAGEM, Math.max(agora + 100, alvo - AVISO_SEGUNDOS * 1000L), chave);
        alarme(ALARME_ALVO, alvo, chave);
    }

    private PendingIntent intencaoAlarme(int tipo, String chave) {
        Intent i = new Intent(this, TreinoService.class).setAction(A_ALARME).putExtra("tipo", tipo).putExtra("chave", chave);
        return PendingIntent.getService(this, 200 + tipo, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void alarme(int tipo, long quando, String chave) {
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = intencaoAlarme(tipo, chave);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        }
    }

    private void cancelarAlarmes() {
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        am.cancel(intencaoAlarme(ALARME_CONTAGEM, ""));
        am.cancel(intencaoAlarme(ALARME_ALVO, ""));
        chaveAgendada = "";
    }

    private void aoAlarme(int tipo, String chave) {
        // Alarme de uma fase que já passou (o usuário avançou antes): ignora.
        if (fase == null || chave == null || !chave.equals(chaveAgendada)) return;
        // Com o app à vista quem avisa é a página (Web Audio), para não tocar duas vezes.
        if (PulseTreinoPlugin.primeiroPlano) return;

        manterAcordado(15000);
        int volume = fase.optInt("volume", 80);
        String canal = fase.optString("canal", "alarme");

        if (tipo == ALARME_CONTAGEM) {
            long alvo = fase.optLong("alvoEm", 0);
            long inicio = System.currentTimeMillis();
            Bipes.Nota[] notas = Bipes.contagem(alvo, inicio, AVISO_SEGUNDOS);
            audio.execute(() -> Bipes.tocar(this, notas, Math.max(1500, alvo - inicio), volume, canal));
            tituloTemporario = fase.optString("tituloAviso", "Descanso acabando");
            mostrar(tituloTemporario);
            return;
        }

        // Alvo: dois bipes agudos e vibração; com "iniciar sozinho", a série começa.
        audio.execute(() -> Bipes.tocar(this, Bipes.alvo(), 480, volume, canal));
        vibrar();
        boolean automatico = fase.optBoolean("auto") && "descanso".equals(fase.optString("fase"));
        if (automatico) {
            JSONObject extra = new JSONObject();
            try {
                extra.put("descansoEsperado", fase.optLong("descansoInicio"));
                extra.put("alerta", "Série iniciada");
            } catch (JSONException ignorado) { }
            if (PulseTreinoPlugin.executarJs("window.__pulseNativo&&window.__pulseNativo.acao('iniciar'," + extra + ")")) return;
        }
        mostrar(fase.optString("tituloAlvo", fase.optString("titulo")));
    }

    // ---------- Botões, conclusão, fim ----------

    private void aoTocarBotao(String id) {
        if (id == null) return;
        manterAcordado(10000);
        boolean enviado = PulseTreinoPlugin.executarJs("window.__pulseNativo&&window.__pulseNativo.acao(" + JSONObject.quote(id) + ",{})");
        if (!enviado) {
            // O app foi fechado: sem a página não dá para gravar a série. Avisa em vez de falhar calado.
            tituloTemporario = "Abra o Pulse para continuar";
            mostrar(tituloTemporario);
        }
    }

    private void aoConcluir(long duracaoMs) {
        encerrar(true);
        long min = Math.round(duracaoMs / 60000.0);
        String duracao = min < 60 ? min + " min" : (min / 60) + "h" + (min % 60 > 0 ? " " + (min % 60) + "min" : "");
        criarCanais(this);
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent aoTocar = PendingIntent.getActivity(this, 1, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, CANAL_AVISOS)
            .setSmallIcon(R.drawable.ic_stat_pulse)
            .setContentTitle("Treino concluído")
            .setContentText("Duração: " + duracao + ". Toque para ver no app.")
            .setContentIntent(aoTocar)
            .setAutoCancel(true)
            .setSilent(true)
            .setColor(0xFF2A4DD7)
            .build();
        try {
            NotificationManagerCompat.from(this).notify(ID_AVISO, n);
        } catch (SecurityException semPermissao) { }
    }

    private void encerrar(boolean remover) {
        cancelarAlarmes();
        fase = null;
        emPrimeiroPlano = false;
        stopForeground(remover ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
        stopSelf();
    }

    // ---------- Vibração e energia ----------

    @SuppressWarnings("deprecation")
    private void vibrar() {
        Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        VibrationEffect efeito = VibrationEffect.createWaveform(new long[] { 0, 200, 100, 200 }, -1);
        AudioAttributes alarme = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
        try {
            v.vibrate(efeito, alarme); // uso "alarme": vibra mesmo no modo silencioso
        } catch (RuntimeException ignorado) { }
    }

    private void manterAcordado(long ms) {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        if (acordar == null) acordar = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pulse:treino");
        acordar.acquire(ms);
    }

    private void liberar() {
        if (acordar != null && acordar.isHeld()) acordar.release();
    }
}
