package io.pokehubidle.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Serviço em primeiro plano: mantém o app vivo com a tela apagada enquanto há contas ligadas.
 * A notificação fixa é a exigência do Android para isso, e mostra quantas contas estão online.
 */
public class ConexoesService extends Service {

    static final String CANAL = "conexoes";
    static final String CANAL_AVISOS = "avisos";
    static final int ID = 1;
    static final int ID_FECHADO = 2;
    static final String EXTRA_TEXTO = "texto";

    private static volatile boolean rodando = false;

    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;

    /** Liga o serviço (só com o app na frente) ou troca o texto da notificação se já estiver ligado. */
    static void ligar(Context ctx, String texto) {
        if (rodando) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID, notificacao(ctx, texto));
            return;
        }
        Intent i = new Intent(ctx, ConexoesService.class).putExtra(EXTRA_TEXTO, texto);
        ContextCompat.startForegroundService(ctx, i);
    }

    static void desligar(Context ctx) {
        ctx.stopService(new Intent(ctx, ConexoesService.class));
    }

    static boolean estaRodando() {
        return rodando;
    }

    static void criarCanais(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel c = new NotificationChannel(CANAL, "Contas conectadas", NotificationManager.IMPORTANCE_LOW);
        c.setDescription("Notificação fixa enquanto as contas estão ligadas");
        c.setShowBadge(false);
        nm.createNotificationChannel(c);
        NotificationChannel a = new NotificationChannel(CANAL_AVISOS, "Avisos das contas", NotificationManager.IMPORTANCE_HIGH);
        a.setDescription("Conta caiu, foi aberta em outro lugar, parou de caçar");
        nm.createNotificationChannel(a);
    }

    static Notification notificacao(Context ctx, String texto) {
        criarCanais(ctx);
        Intent abrir = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // 2.1: a primeira linha é o resumo (contas e "Lives 3/4 contando"); as outras, uma por live, aparecem
        // quando você abre a notificação.
        String tudo = texto != null ? texto : "Contas conectadas";
        int quebra = tudo.indexOf('\n');
        String primeira = quebra >= 0 ? tudo.substring(0, quebra) : tudo;
        return new NotificationCompat.Builder(ctx, CANAL)
            .setSmallIcon(R.drawable.ic_notificacao)
            .setContentTitle("PokeHubIdle")
            .setContentText(primeira)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(tudo))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String texto = intent != null ? intent.getStringExtra(EXTRA_TEXTO) : null;
        int tipo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        ServiceCompat.startForeground(this, ID, notificacao(this, texto), tipo);
        rodando = true;
        segurarAcordado();
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private void segurarAcordado() {
        if (wake == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PokeHubIdle:contas");
                wake.setReferenceCounted(false);
                wake.acquire();
            }
        }
        if (wifi == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "PokeHubIdle:contas");
                wifi.setReferenceCounted(false);
                wifi.acquire();
            }
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // O app foi tirado da tela de recentes: sem a tela, ninguém cuida das contas. Fecha tudo e avisa.
        Conexoes.get(this).fecharTodas();
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            criarCanais(this);
            Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(this, 1, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            nm.notify(ID_FECHADO, new NotificationCompat.Builder(this, CANAL_AVISOS)
                .setSmallIcon(R.drawable.ic_notificacao)
                .setContentTitle("PokeHubIdle fechado")
                .setContentText("As contas foram desconectadas. Abra o app para reconectar.")
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build());
        }
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        rodando = false;
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        wake = null;
        wifi = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
