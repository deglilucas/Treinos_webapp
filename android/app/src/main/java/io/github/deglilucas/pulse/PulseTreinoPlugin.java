package io.github.deglilucas.pulse;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.webkit.WebView;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Ponte entre o app web e o serviço do treino (TreinoService).
 * O app web chama: atualizar (envia a fase atual), parar, concluido, testarBipe,
 * notificacaoTeste, estadoNotificacao e pedirNotificacao.
 * O serviço chama de volta a página com executarJs (toque nos botões, início automático).
 */
@CapacitorPlugin(
    name = "PulseTreino",
    permissions = { @Permission(alias = "notificacao", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class PulseTreinoPlugin extends Plugin {
    /** Quando a tela do app está à vista (activity retomada). */
    static volatile boolean primeiroPlano = false;
    private static volatile PulseTreinoPlugin instancia;

    @Override
    public void load() {
        instancia = this;
        // Mantém o motor da página vivo com a tela bloqueada, para os botões da notificação funcionarem.
        getActivity().runOnUiThread(() -> {
            WebView web = getBridge().getWebView();
            if (web != null) web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        });
    }

    @Override
    protected void handleOnResume() {
        primeiroPlano = true;
    }

    @Override
    protected void handleOnPause() {
        primeiroPlano = false;
    }

    @Override
    protected void handleOnDestroy() {
        primeiroPlano = false;
        instancia = null;
        // App fechado de verdade (deslizado nos recentes): sem a página a notificação não teria como agir.
        if (getActivity() == null || getActivity().isFinishing()) {
            try {
                enviar(TreinoService.A_PARAR, null);
            } catch (RuntimeException ignorado) { }
        }
    }

    /** Roda um trecho de JavaScript na página. Falso se o app não está carregado. */
    static boolean executarJs(String js) {
        PulseTreinoPlugin plugin = instancia;
        if (plugin == null || plugin.getBridge() == null) return false;
        WebView web = plugin.getBridge().getWebView();
        if (web == null) return false;
        web.post(() -> web.evaluateJavascript(js, null));
        return true;
    }

    private void enviar(String acao, JSObject dados) {
        Context contexto = getContext();
        TreinoService rodando = TreinoService.instancia;
        if (rodando != null) { // já está em primeiro plano: fala direto, sem iniciar de novo
            rodando.receber(acao, dados != null ? dados.optString("json") : null, dados != null ? dados.optLong("duracaoMs") : 0L);
            return;
        }
        if (TreinoService.A_PARAR.equals(acao)) return; // nada rodando: nada a parar
        Intent i = new Intent(contexto, TreinoService.class).setAction(acao);
        if (dados != null) {
            for (String chave : new String[] { "json", "duracaoMs" }) {
                if (dados.has(chave)) {
                    if ("duracaoMs".equals(chave)) i.putExtra(chave, dados.optLong(chave));
                    else i.putExtra(chave, dados.optString(chave));
                }
            }
        }
        ContextCompat.startForegroundService(contexto, i);
    }

    @PluginMethod
    public void atualizar(PluginCall call) {
        try {
            JSObject dados = new JSObject();
            dados.put("json", call.getData().toString());
            enviar(TreinoService.A_ATUALIZAR, dados);
            call.resolve();
        } catch (RuntimeException erro) {
            call.reject("Não foi possível iniciar o serviço do treino: " + erro.getMessage());
        }
    }

    @PluginMethod
    public void parar(PluginCall call) {
        try {
            enviar(TreinoService.A_PARAR, null);
        } catch (RuntimeException ignorado) { }
        call.resolve();
    }

    @PluginMethod
    public void concluido(PluginCall call) {
        try {
            JSObject dados = new JSObject();
            dados.put("duracaoMs", call.getLong("duracaoMs", 0L));
            enviar(TreinoService.A_CONCLUIDO, dados);
            call.resolve();
        } catch (RuntimeException erro) {
            call.reject(erro.getMessage());
        }
    }

    @PluginMethod
    public void testarBipe(PluginCall call) {
        final int volume = call.getInt("volume", 80);
        final String canal = call.getString("canal", "alarme");
        final Context contexto = getContext();
        new Thread(() -> {
            Bipes.Nota[] notas = new Bipes.Nota[] {
                new Bipes.Nota(0, 130, 660),
                new Bipes.Nota(1000, 200, 880),
                new Bipes.Nota(1280, 200, 880),
            };
            Bipes.tocar(contexto, notas, 1600, volume, canal);
        }).start();
        call.resolve();
    }

    @PluginMethod
    public void notificacaoTeste(PluginCall call) {
        Context contexto = getContext();
        TreinoService.criarCanais(contexto);
        android.app.Notification n = new NotificationCompat.Builder(contexto, TreinoService.CANAL_AVISOS)
            .setSmallIcon(R.drawable.ic_stat_pulse)
            .setContentTitle("Pulse · teste")
            .setContentText("Se você está vendo isto, a notificação do treino vai funcionar.")
            .setAutoCancel(true)
            .setColor(0xFF2A4DD7)
            .build();
        try {
            NotificationManagerCompat.from(contexto).notify(TreinoService.ID_AVISO, n);
            call.resolve();
        } catch (SecurityException semPermissao) {
            call.reject("Sem permissão para notificar");
        }
    }

    // ---------- Permissão de notificação (Android 13+) ----------

    private String estadoAtual() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied";
        }
        PermissionState estado = getPermissionState("notificacao");
        if (estado == PermissionState.GRANTED) return NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied";
        if (estado == PermissionState.DENIED) return "denied";
        return "default";
    }

    @PluginMethod
    public void estadoNotificacao(PluginCall call) {
        JSObject r = new JSObject();
        r.put("estado", estadoAtual());
        call.resolve(r);
    }

    @PluginMethod
    public void pedirNotificacao(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notificacao") == PermissionState.GRANTED) {
            estadoNotificacao(call);
            return;
        }
        requestPermissionForAlias("notificacao", call, "aoPedirNotificacao");
    }

    @PermissionCallback
    private void aoPedirNotificacao(PluginCall call) {
        estadoNotificacao(call);
    }
}
