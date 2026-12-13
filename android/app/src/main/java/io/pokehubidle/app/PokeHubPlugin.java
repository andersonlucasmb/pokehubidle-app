package io.pokehubidle.app;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.WebSettings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * A ponte entre a tela do app (JavaScript) e o Android: conexões com o jogo, login, cofre,
 * serviço em primeiro plano e os ajustes de bateria. Nenhum método escreve a sessão em log.
 */
@CapacitorPlugin(
    name = "PokeHub",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notificacoes") }
)
public class PokeHubPlugin extends Plugin {

    private Cofre cofre;

    @Override
    public void load() {
        cofre = new Cofre(getContext());
        ConexoesService.criarCanais(getContext());
        Conexoes.get(getContext()).setOuvinte(e -> notifyListeners("conexao", e));
    }

    // ---- conexões com o jogo ----

    @PluginMethod
    public void abrir(PluginCall call) {
        String id = call.getString("id");
        String url = call.getString("url");
        if (id == null || url == null) {
            call.reject("id e url são obrigatórios");
            return;
        }
        Long pingMs = call.getLong("pingMs", 0L);
        try {
            Conexoes.get(getContext()).abrir(
                id, url, call.getString("origem", ""), call.getString("userAgent", ""),
                call.getString("pingTexto", ""), pingMs == null ? 0L : pingMs
            );
            call.resolve();
        } catch (Exception erro) {
            call.reject("não abriu a conexão: " + erro.getClass().getSimpleName());
        }
    }

    @PluginMethod
    public void enviar(PluginCall call) {
        boolean ok = Conexoes.get(getContext()).enviar(call.getString("id", ""), call.getString("texto", ""));
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void fechar(PluginCall call) {
        Integer codigo = call.getInt("codigo", 1000);
        Conexoes.get(getContext()).fechar(call.getString("id", ""), codigo == null ? 1000 : codigo, call.getString("razao", ""));
        call.resolve();
    }

    @PluginMethod
    public void userAgent(PluginCall call) {
        JSObject r = new JSObject();
        r.put("valor", WebSettings.getDefaultUserAgent(getContext()));
        call.resolve(r);
    }

    // ---- login (você digita; o app só pega a sessão que o site gravou) ----

    @PluginMethod
    public void entrar(PluginCall call) {
        startActivityForResult(call, new Intent(getContext(), LoginActivity.class), "aoEntrar");
    }

    @ActivityCallback
    private void aoEntrar(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        Intent dados = resultado.getData();
        if (resultado.getResultCode() == Activity.RESULT_OK && dados != null) {
            JSObject r = new JSObject();
            r.put("nick", dados.getStringExtra("nick"));
            r.put("token", dados.getStringExtra("token"));
            r.put("dispositivo", dados.getStringExtra("dispositivo"));
            call.resolve(r);
        } else {
            call.reject("Janela fechada antes do login.");
        }
    }

    // ---- cofre ----

    @PluginMethod
    public void cofreGuardar(PluginCall call) {
        String nome = call.getString("chave");
        String valor = call.getString("valor");
        if (nome == null || valor == null) {
            call.reject("chave e valor são obrigatórios");
            return;
        }
        try {
            cofre.guardar(nome, valor);
            call.resolve();
        } catch (Exception erro) {
            call.reject("cofre: não gravou (" + erro.getClass().getSimpleName() + ")");
        }
    }

    @PluginMethod
    public void cofreLer(PluginCall call) {
        try {
            JSObject r = new JSObject();
            String v = cofre.ler(call.getString("chave", ""));
            r.put("valor", v == null ? JSObject.NULL : v);
            call.resolve(r);
        } catch (Exception erro) {
            call.reject("cofre: não leu (" + erro.getClass().getSimpleName() + ")");
        }
    }

    @PluginMethod
    public void cofreApagar(PluginCall call) {
        cofre.apagar(call.getString("chave", ""));
        call.resolve();
    }

    @PluginMethod
    public void cofreChaves(PluginCall call) {
        JSArray lista = new JSArray();
        for (String k : cofre.chaves()) lista.put(k);
        JSObject r = new JSObject();
        r.put("chaves", lista);
        call.resolve(r);
    }

    // ---- serviço em primeiro plano ----

    @PluginMethod
    public void servico(PluginCall call) {
        Boolean ativo = call.getBoolean("ativo", false);
        try {
            if (Boolean.TRUE.equals(ativo)) ConexoesService.ligar(getContext(), call.getString("texto", "Contas conectadas"));
            else ConexoesService.desligar(getContext());
            JSObject r = new JSObject();
            r.put("rodando", ConexoesService.estaRodando() || Boolean.TRUE.equals(ativo));
            call.resolve(r);
        } catch (Exception erro) {
            call.reject("serviço: " + erro.getClass().getSimpleName());
        }
    }

    // ---- bateria e notificações ----

    private boolean notificacoesLiberadas() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return getPermissionState("notificacoes") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void bateria(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        JSObject r = new JSObject();
        r.put("semOtimizacao", pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        r.put("fabricante", Build.MANUFACTURER);
        r.put("modelo", Build.MODEL);
        r.put("android", Build.VERSION.RELEASE);
        r.put("notificacoes", notificacoesLiberadas());
        call.resolve(r);
    }

    @PluginMethod
    public void pedirSemOtimizacao(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName()));
            getActivity().startActivity(i);
        } catch (Exception erro) {
            getActivity().startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
        call.resolve();
    }

    @PluginMethod
    public void abrirInicioAutomatico(PluginCall call) {
        Activity a = getActivity();
        try {
            Intent i = new Intent();
            i.setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"));
            a.startActivity(i);
        } catch (Exception erro) {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getPackageName()));
            a.startActivity(i);
        }
        call.resolve();
    }

    @PluginMethod
    public void abrirAjustesDoApp(PluginCall call) {
        Activity a = getActivity();
        a.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getPackageName())));
        call.resolve();
    }

    @PluginMethod
    public void pedirNotificacoes(PluginCall call) {
        if (notificacoesLiberadas()) {
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
            return;
        }
        requestPermissionForAlias("notificacoes", call, "aoPermissao");
    }

    @PermissionCallback
    private void aoPermissao(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", notificacoesLiberadas());
        call.resolve(r);
    }
}
