package kz.teamcargo.stepsniper;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Frend Connect — вход для голосового ассистента Frend.
 * Ассистент открывает этот невидимый экран с extra "command": экран открывает нужный раздел приложения и сразу закрывается.
 * Какие команды есть и какими фразами их просить — в AndroidManifest.xml (meta-data com.frend.capabilities).
 */
public class FrendConnectActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String command = getIntent() != null ? getIntent().getStringExtra("command") : null;
        Intent target = route(command == null ? "open" : command);
        if (target != null) {
            target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            try {
                startActivity(target);
            } catch (RuntimeException ignored) {
                // раздел недоступен на этом телефоне — просто закрываемся
            }
        }
        finish();
    }

    private Intent route(String command) {
        switch (command) {

            default:
                return new Intent(this, MainActivity.class);
        }
    }
}
