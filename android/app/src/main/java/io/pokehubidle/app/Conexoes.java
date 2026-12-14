package io.pokehubidle.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import com.getcapacitor.JSObject;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * As conexões das contas com o jogo, do lado nativo. A WebView não deixa mandar o cabeçalho Origin
 * que o jogo exige, e o ping daqui continua a cada 25 s mesmo com a tela apagada.
 * Nada do que passa por aqui (a sessão vai no hello) é gravado em log.
 */
public final class Conexoes {

    public interface Ouvinte {
        void evento(JSObject e);
    }

    private static final class Entrada {
        volatile WebSocket ws;
        volatile ScheduledFuture<?> ping;
        volatile boolean aberta;
    }

    private static Conexoes instancia;

    public static synchronized Conexoes get(Context ctx) {
        if (instancia == null) {
            instancia = new Conexoes();
            instancia.vigiarRede(ctx.getApplicationContext());
        }
        return instancia;
    }

    // Troca de rede (Wi-Fi <-> 4G) ou rede perdida: as conexões da rede antiga ficam presas sem dar erro.
    // Corta todas na hora; o núcleo reconecta pela rede nova, em vez de esperar o tempo limite.
    private volatile Network redeAtual;

    private void vigiarRede(Context ctx) {
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return;
        try {
            cm.registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network rede) {
                    Network antes = redeAtual;
                    redeAtual = rede;
                    if (antes != null && !antes.equals(rede)) cortarTodas("a rede do aparelho mudou");
                }

                @Override
                public void onLost(Network rede) {
                    if (rede.equals(redeAtual)) {
                        redeAtual = null;
                        cortarTodas("o aparelho ficou sem rede");
                    }
                }
            });
        } catch (RuntimeException ignorado) {
            // sem permissão de ver a rede: segue sem esse atalho
        }
    }

    private void cortarTodas(String motivo) {
        if (abertas.isEmpty()) return;
        emitirRede(motivo);
        for (Entrada en : abertas.values()) {
            en.aberta = false;
            cancelarPing(en);
            if (en.ws != null) en.ws.cancel();
        }
    }

    private void emitirRede(String motivo) {
        Ouvinte o = ouvinte;
        if (o == null) return;
        JSObject e = new JSObject();
        e.put("id", "");
        e.put("tipo", "rede");
        e.put("texto", motivo);
        o.evento(e);
    }

    private final OkHttpClient cliente;
    private final Map<String, Entrada> abertas = new ConcurrentHashMap<>();
    private final ScheduledExecutorService agenda = Executors.newSingleThreadScheduledExecutor();
    private volatile Ouvinte ouvinte;

    private Conexoes() {
        cliente = new OkHttpClient.Builder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .connectTimeout(20, TimeUnit.SECONDS)
            .build();
    }

    public void setOuvinte(Ouvinte o) {
        ouvinte = o;
    }

    public int quantas() {
        return abertas.size();
    }

    public void abrir(String id, String url, String origem, String userAgent, String pingTexto, long pingMs) {
        Request.Builder rb = new Request.Builder().url(url);
        if (origem != null && !origem.isEmpty()) rb.header("Origin", origem);
        if (userAgent != null && !userAgent.isEmpty()) rb.header("User-Agent", userAgent);
        final Entrada en = new Entrada();
        abertas.put(id, en);
        en.ws = cliente.newWebSocket(rb.build(), new WebSocketListener() {
            @Override
            public void onOpen(WebSocket ws, Response resposta) {
                en.aberta = true;
                if (pingTexto != null && !pingTexto.isEmpty() && pingMs > 0) {
                    en.ping = agenda.scheduleAtFixedRate(() -> {
                        if (en.aberta) ws.send(pingTexto);
                    }, pingMs, pingMs, TimeUnit.MILLISECONDS);
                }
                emitir(id, "aberto", null, 0, null);
            }

            @Override
            public void onMessage(WebSocket ws, String texto) {
                emitir(id, "mensagem", texto, 0, null);
            }

            @Override
            public void onMessage(WebSocket ws, ByteString bytes) {
                emitir(id, "mensagem", bytes.utf8(), 0, null);
            }

            @Override
            public void onClosing(WebSocket ws, int codigo, String razao) {
                en.aberta = false;
                ws.close(1000, null);
            }

            @Override
            public void onClosed(WebSocket ws, int codigo, String razao) {
                terminar(id, codigo, razao);
            }

            @Override
            public void onFailure(WebSocket ws, Throwable erro, Response resposta) {
                String msg = erro.getClass().getSimpleName() + (erro.getMessage() != null ? ": " + erro.getMessage() : "");
                emitir(id, "erro", null, 0, msg);
                terminar(id, 1006, msg);
            }
        });
    }

    public boolean enviar(String id, String texto) {
        Entrada en = abertas.get(id);
        return en != null && en.aberta && en.ws != null && en.ws.send(texto);
    }

    public void fechar(String id, int codigo, String razao) {
        final Entrada en = abertas.get(id);
        if (en == null || en.ws == null) return;
        en.aberta = false;
        cancelarPing(en);
        final WebSocket ws = en.ws;
        try {
            ws.close(codigoValido(codigo), razao);
        } catch (IllegalArgumentException ignorado) {
            ws.cancel();
            return;
        }
        // Se o servidor não responder o fechamento em 3 s (rede caída), corta de vez.
        agenda.schedule(() -> {
            if (abertas.get(id) == en) ws.cancel();
        }, 3, TimeUnit.SECONDS);
    }

    public void fecharTodas() {
        for (String id : abertas.keySet()) fechar(id, 1000, "app fechado");
    }

    private void terminar(String id, int codigo, String razao) {
        Entrada en = abertas.remove(id);
        if (en == null) return;
        en.aberta = false;
        cancelarPing(en);
        emitir(id, "fechado", null, codigo, razao);
    }

    private static void cancelarPing(Entrada en) {
        ScheduledFuture<?> p = en.ping;
        if (p != null) p.cancel(false);
        en.ping = null;
    }

    private static int codigoValido(int c) {
        if (c < 1000 || c >= 5000 || c == 1004 || c == 1005 || c == 1006 || c == 1015) return 1000;
        return c;
    }

    private void emitir(String id, String tipo, String texto, int codigo, String razaoOuErro) {
        Ouvinte o = ouvinte;
        if (o == null) return;
        JSObject e = new JSObject();
        e.put("id", id);
        e.put("tipo", tipo);
        if (texto != null) e.put("texto", texto);
        if ("fechado".equals(tipo)) {
            e.put("codigo", codigo);
            e.put("razao", razaoOuErro != null ? razaoOuErro : "");
        }
        if ("erro".equals(tipo)) e.put("erro", razaoOuErro);
        o.evento(e);
    }
}
