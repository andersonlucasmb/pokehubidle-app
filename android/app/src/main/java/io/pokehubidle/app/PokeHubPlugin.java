package io.pokehubidle.app;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.IntentFilter;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.ProxyInfo;
import android.net.TrafficStats;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Process;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.WebSettings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationCompat;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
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
    private Armazem armazem;
    private final OkHttpClient http = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build();

    @Override
    public void load() {
        cofre = new Cofre(getContext());
        armazem = new Armazem(getContext());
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

    // ---- página de versões do PokeHubIdle no GitHub (aviso de versão nova) ----

    static final java.util.regex.Pattern DISCORD_WEBHOOK = java.util.regex.Pattern.compile("^https://(discord|discordapp)\\.com/api/webhooks/\\d{5,30}/[\\w-]{20,100}$");
    static final java.util.regex.Pattern TELEGRAM_ENVIO = java.util.regex.Pattern.compile("^https://api\\.telegram\\.org/bot\\d{5,15}:[\\w-]{30,60}/(sendMessage|sendPhoto)$");
    static final java.util.regex.Pattern TELEGRAM_CHAT = java.util.regex.Pattern.compile("^https://api\\.telegram\\.org/bot\\d{5,15}:[\\w-]{30,60}/getUpdates\\?[\\w=&%-]{0,120}$");
    static final String ULTIMA_VERSAO = "https://api.github.com/repos/andersonlucasmb/pokehubidle-app/releases/latest";
    static final String PAGINA_VERSOES = "https://github.com/andersonlucasmb/pokehubidle-app/releases";
    // O link de indicação do autor (Apoie): o único outro endereço que o app abre no navegador.
    static final String LINK_INDICACAO = "https://pokeidle.io/?ref=HAJ4EJQ";

    // Abre a página de versões (ou o link de indicação do Apoie) no navegador do celular. Nenhum outro endereço sai daqui.
    @PluginMethod
    public void abrirPagina(PluginCall call) {
        String url = call.getString("url", "");
        if (!(url.equals(PAGINA_VERSOES) || url.startsWith(PAGINA_VERSOES + "/") || url.equals(LINK_INDICACAO))) {
            call.reject("endereço fora da página de versões");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception erro) {
            call.reject("nenhum navegador abriu a página");
        }
    }

    // ---- dados públicos do jogo (só dos dois sites; a WebView sozinha esbarra no CORS) ----

    @PluginMethod
    public void buscar(PluginCall call) {
        String url = call.getString("url", "");
        String metodo = call.getString("metodo", "GET");
        boolean leitura = "GET".equals(metodo) && (url.startsWith("https://pokeidle.io/") || url.startsWith("https://pokeidleguide.io/") || url.equals(ULTIMA_VERSAO));
        // POST só para as duas leituras da conta que a tela oficial faz (Termos aceitos e voto do IdleHub).
        boolean consulta = "POST".equals(metodo) && (url.equals("https://pokeidle.io/auth/conta") || url.equals("https://pokeidle.io/idlehub/me"));
        // Avisos de fora que você configurou: o webhook do seu canal do Discord e o seu bot do Telegram.
        boolean fora = ("POST".equals(metodo) && (DISCORD_WEBHOOK.matcher(url).matches() || TELEGRAM_ENVIO.matcher(url).matches()))
            || ("GET".equals(metodo) && TELEGRAM_CHAT.matcher(url).matches());
        if (fora) consulta = "POST".equals(metodo);
        if (!leitura && !consulta && !fora) {
            call.reject("endereço fora do jogo");
            return;
        }
        Request.Builder rb = new Request.Builder().url(url);
        JSObject cab = call.getObject("cabecalhos", new JSObject());
        if (cab != null) {
            java.util.Iterator<String> it = cab.keys();
            while (it.hasNext()) {
                String k = it.next();
                String v = cab.optString(k, null);
                if (v != null && !k.equalsIgnoreCase("content-type")) rb.header(k, v);
            }
        }
        if (consulta) {
            String corpo = call.getString("corpo", "{}");
            rb.post(okhttp3.RequestBody.create(corpo, okhttp3.MediaType.get("application/json")));
        }
        http.newCall(rb.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException erro) {
                call.reject("sem rede (" + erro.getClass().getSimpleName() + ")");
            }

            @Override
            public void onResponse(Call c, Response resposta) {
                try (Response r = resposta) {
                    JSObject o = new JSObject();
                    o.put("ok", r.isSuccessful());
                    o.put("status", r.code());
                    o.put("texto", r.body() != null ? r.body().string() : "");
                    call.resolve(o);
                } catch (IOException erro) {
                    call.reject("leitura falhou (" + erro.getClass().getSimpleName() + ")");
                }
            }
        });
    }

    // ---- armazém (arquivos do app; nada de sessão aqui) ----

    @PluginMethod
    public void armazemLer(PluginCall call) {
        try {
            String[] r = armazem.ler(call.getString("chave", ""));
            JSObject o = new JSObject();
            if (r == null) o.put("existe", false);
            else {
                o.put("existe", true);
                o.put("texto", r[0]);
                o.put("em", Long.parseLong(r[1]));
            }
            call.resolve(o);
        } catch (Exception erro) {
            call.reject("armazém: não leu (" + erro.getClass().getSimpleName() + ")");
        }
    }

    @PluginMethod
    public void armazemGravar(PluginCall call) {
        try {
            armazem.gravar(call.getString("chave", ""), call.getString("texto", ""));
            call.resolve();
        } catch (Exception erro) {
            call.reject("armazém: não gravou (" + erro.getClass().getSimpleName() + ")");
        }
    }

    @PluginMethod
    public void armazemApagar(PluginCall call) {
        try {
            armazem.apagar(call.getString("chave", ""));
            call.resolve();
        } catch (Exception erro) {
            call.reject("armazém: não apagou (" + erro.getClass().getSimpleName() + ")");
        }
    }

    @PluginMethod
    public void armazemChaves(PluginCall call) {
        JSArray lista = new JSArray();
        for (String k : armazem.chaves(call.getString("prefixo", ""))) lista.put(k);
        JSObject o = new JSObject();
        o.put("chaves", lista);
        call.resolve(o);
    }

    // ---- avisos no celular ----

    @PluginMethod
    public void notificar(PluginCall call) {
        Context ctx = getContext();
        if (!notificacoesLiberadas()) {
            call.reject("notificações desligadas");
            return;
        }
        ConexoesService.criarCanais(ctx);
        String chave = call.getString("chave", String.valueOf(System.currentTimeMillis()));
        Intent abrir = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 3, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String texto = call.getString("texto", "");
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(100 + (chave.hashCode() & 0x7fffff), new NotificationCompat.Builder(ctx, ConexoesService.CANAL_AVISOS)
                .setSmallIcon(R.drawable.ic_notificacao)
                .setContentTitle(call.getString("titulo", "PokeHubIdle"))
                .setContentText(texto)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(texto))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build());
        }
        call.resolve();
    }

    // ---- VPN e proxy (o jogo bloqueia; o app só lembra de desligar) ----

    @PluginMethod
    public void vpn(PluginCall call) {
        Context ctx = getContext();
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        boolean vpn = false;
        boolean proxy = false;
        if (cm != null) {
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) vpn = true;
            }
            ProxyInfo p = cm.getDefaultProxy();
            proxy = p != null && p.getHost() != null && !p.getHost().isEmpty();
        }
        JSObject o = new JSObject();
        JSArray nomes = new JSArray();
        JSArray motivos = new JSArray();
        if (vpn) {
            nomes.put("vpn");
            motivos.put("O Android mostra uma VPN conectada");
        }
        if (proxy) {
            nomes.put("proxy");
            motivos.put("O Wi-Fi está usando um proxy");
        }
        o.put("vpn", vpn || proxy);
        o.put("nomes", nomes);
        o.put("motivos", motivos);
        call.resolve(o);
    }

    // ---- backup: grava um arquivo em Downloads/PokeHubIdle ----

    @PluginMethod
    public void salvarArquivo(PluginCall call) {
        String nome = call.getString("nome", "pokehubidle.json").replaceAll("[^\\w.-]", "_");
        String texto = call.getString("texto", "");
        Context ctx = getContext();
        try {
            String onde;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
                v.put(MediaStore.MediaColumns.MIME_TYPE, nome.endsWith(".txt") ? "text/plain" : "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PokeHubIdle");
                Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new IOException("sem acesso a Downloads");
                try (OutputStream out = ctx.getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new IOException("sem acesso a Downloads");
                    out.write(texto.getBytes(StandardCharsets.UTF_8));
                }
                onde = "Downloads/PokeHubIdle/" + nome;
            } else {
                File pasta = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (pasta == null) throw new IOException("sem pasta");
                File f = new File(pasta, nome);
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(texto.getBytes(StandardCharsets.UTF_8));
                }
                onde = f.getAbsolutePath();
            }
            JSObject o = new JSObject();
            o.put("onde", onde);
            call.resolve(o);
        } catch (Exception erro) {
            call.reject("não gravou o arquivo (" + erro.getClass().getSimpleName() + ")");
        }
    }

    // ---- ver o jogo da conta ----

    @PluginMethod
    public void verJogo(PluginCall call) {
        Intent i = new Intent(getContext(), GameActivity.class);
        i.putExtra("nick", call.getString("nick", ""));
        i.putExtra("token", call.getString("token", ""));
        i.putExtra("dispositivo", call.getString("dispositivo", ""));
        i.putExtra("podeVincular", Boolean.TRUE.equals(call.getBoolean("podeVincular", false)));
        startActivityForResult(call, i, "aoFecharJogo");
    }

    @ActivityCallback
    private void aoFecharJogo(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        JSObject r = new JSObject();
        Intent dados = resultado.getData();
        String token = dados != null ? dados.getStringExtra("token") : null;
        if (token != null) r.put("token", token);
        call.resolve(r);
    }

    // ---- medição do teste da noite: bateria, tomada, bytes do app e a rede de agora ----

    @PluginMethod
    public void medicao(PluginCall call) {
        Context ctx = getContext();
        JSObject o = new JSObject();
        Intent b = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (b != null) {
            int nivel = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int escala = b.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            int estado = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            int plugado = b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
            if (nivel >= 0 && escala > 0) o.put("bateria", nivel * 100.0 / escala);
            o.put("carregando", plugado != 0 || estado == BatteryManager.BATTERY_STATUS_CHARGING || estado == BatteryManager.BATTERY_STATUS_FULL);
        }
        int uid = Process.myUid();
        long rx = TrafficStats.getUidRxBytes(uid);
        long tx = TrafficStats.getUidTxBytes(uid);
        o.put("bytes", (rx < 0 ? 0 : rx) + (tx < 0 ? 0 : tx));
        String rede = "nenhuma";
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null) {
            Network n = cm.getActiveNetwork();
            NetworkCapabilities nc = n != null ? cm.getNetworkCapabilities(n) : null;
            if (nc != null) {
                if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) rede = "wifi";
                else if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) rede = "celular";
            }
        }
        o.put("rede", rede);
        o.put("em", System.currentTimeMillis());
        call.resolve(o);
    }

    // ---- lives (players de verdade atrás da tela do app; resgatar pontos é sempre você) ----

    @PluginMethod
    public void livesAbrir(PluginCall call) {
        Integer lugar = call.getInt("lugar", -1);
        String plataforma = call.getString("plataforma", "");
        String canal = call.getString("canal", "");
        String qualidade = call.getString("qualidade", "");
        if (lugar == null || lugar < 0 || lugar > 3 || !("twitch".equals(plataforma) || "kick".equals(plataforma)) || !canal.matches("^[A-Za-z0-9_-]{1,40}$")) {
            call.reject("lugar, plataforma ou canal inválido");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                LivesNativas.get().abrir(getActivity(), lugar, plataforma, canal, qualidade);
                call.resolve();
            } catch (RuntimeException erro) {
                call.reject("não abriu a live (" + erro.getClass().getSimpleName() + ")");
            }
        });
    }

    @PluginMethod
    public void livesFechar(PluginCall call) {
        Integer lugar = call.getInt("lugar", -1);
        getActivity().runOnUiThread(() -> {
            if (lugar == null || lugar < 0) LivesNativas.get().fecharTodas();
            else LivesNativas.get().fechar(lugar);
            call.resolve();
        });
    }

    // Monitor e relatório flutuante: só na versão de PC. No celular respondem que não há.
    @PluginMethod
    public void monitor(PluginCall call) {
        JSObject r = new JSObject();
        r.put("disponivel", false);
        call.resolve(r);
    }

    @PluginMethod
    public void flutuante(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ligado", false);
        call.resolve(r);
    }

    @PluginMethod
    public void flutuanteDados(PluginCall call) {
        call.resolve(new JSObject());
    }

    // Memória das lives: no celular os players dividem o processo do WebView com o app, então não há número separado.
    @PluginMethod
    public void livesMemoria(PluginCall call) {
        JSObject r = new JSObject();
        r.put("disponivel", false);
        call.resolve(r);
    }

    @PluginMethod
    public void livesLer(PluginCall call) {
        Integer lugar = call.getInt("lugar", -1);
        String plataforma = call.getString("plataforma", "twitch");
        boolean pegarBau = Boolean.TRUE.equals(call.getBoolean("pegarBau", true));
        getActivity().runOnUiThread(() -> {
            android.webkit.WebView chat = lugar == null ? null : LivesNativas.get().chat(lugar);
            if (chat == null) {
                call.reject("lugar sem live");
                return;
            }
            chat.evaluateJavascript(LivesNativas.scriptDeLeitura(plataforma, pegarBau), valor -> {
                JSObject r = new JSObject();
                r.put("json", valor == null ? "null" : valor);
                call.resolve(r);
            });
        });
    }

    // Fila das leituras feitas pelo próprio Android (continua com o app minimizado). Esvazia a cada busca.
    @PluginMethod
    public void livesFila(PluginCall call) {
        boolean pegarBau = Boolean.TRUE.equals(call.getBoolean("pegarBau", true));
        getActivity().runOnUiThread(() -> {
            LivesNativas.get().mudarPegarBau(pegarBau);
            JSArray lista = new JSArray();
            for (org.json.JSONObject x : LivesNativas.get().drenar()) lista.put(x);
            JSObject r = new JSObject();
            r.put("nativo", true);
            r.put("leituras", lista);
            r.put("fundo", LivesNativas.podeJanelaDeFundo(getContext()));
            call.resolve(r);
        });
    }

    // Contar com o app minimizado: a permissão "Sobrepor a outros apps" (a janela de 2 px das telinhas).
    @PluginMethod
    public void livesFundo(PluginCall call) {
        JSObject r = new JSObject();
        r.put("disponivel", true);
        r.put("permitido", LivesNativas.podeJanelaDeFundo(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void livesPedirFundo(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        try { LivesNativas.get().aoSairDaTela(getContext()); } catch (RuntimeException ignorado) { /* segue sem a janela de fundo */ }
    }

    @Override
    protected void handleOnStart() {
        super.handleOnStart();
        try { LivesNativas.get().aoVoltarParaTela(getActivity()); } catch (RuntimeException ignorado) { /* já na tela */ }
    }

    @PluginMethod
    public void livesEntrar(PluginCall call) {
        Intent i = new Intent(getContext(), LiveLoginActivity.class);
        i.putExtra("plataforma", "twitch".equals(call.getString("plataforma")) ? "twitch" : "kick");
        startActivityForResult(call, i, "aoEntrarNaLive");
    }

    @ActivityCallback
    private void aoEntrarNaLive(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        call.resolve();
    }
}
