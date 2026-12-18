package io.github.deglilucas.pulse;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PulseTreinoPlugin.class); // serviço nativo do treino (tela bloqueada)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
