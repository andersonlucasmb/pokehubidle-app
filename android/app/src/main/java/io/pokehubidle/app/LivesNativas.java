package io.pokehubidle.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.WindowManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * As lives no celular: em cada lugar, um player de verdade (Twitch ou Kick) e o chat da live, de onde sai
 * o saldo de pontos e o baú. As telinhas ficam atrás da tela do app (tocando, mas sem aparecer) e só
 * navegam dentro da Twitch e da Kick. O resgate de pontos é sempre você quem faz.
 */
final class LivesNativas {

    static final class Lugar {
        WebView player;
        WebView chat;
        String plataforma;
        String canal;
        String perfil;
    }

    // ---- lives em mais de uma conta (2.1): cada conta do jogo tem um perfil da WebView, com os próprios cookies
    // (o próprio login da Twitch e da Kick). Perfil vazio = a conta principal, com os cookies de sempre.
    static boolean perfisSuportados() {
        try {
            return WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        } catch (RuntimeException erro) {
            return false;
        }
    }

    static String nomeDoPerfil(String perfil) {
        return "conta-" + perfil.toLowerCase(java.util.Locale.ROOT).replaceAll("[^a-z0-9_-]", "_");
    }

    static boolean perfilValido(String perfil) {
        return perfil != null && perfil.matches("^[A-Za-z0-9_.-]{1,40}$");
    }

    /** Põe a WebView no perfil da conta (antes de qualquer outro uso dela) e devolve o gerenciador de cookies certo. */
    static CookieManager usarPerfil(WebView w, String perfil) {
        if (perfilValido(perfil) && perfisSuportados()) {
            String nome = nomeDoPerfil(perfil);
            androidx.webkit.Profile p = ProfileStore.getInstance().getOrCreateProfile(nome);
            WebViewCompat.setProfile(w, nome);
            return p.getCookieManager();
        }
        return CookieManager.getInstance();
    }

    private static LivesNativas instancia;

    static synchronized LivesNativas get() {
        if (instancia == null) instancia = new LivesNativas();
        return instancia;
    }

    private final Map<Integer, Lugar> lugares = new HashMap<>();
    private FrameLayout moldura;

    // ---- leitura no próprio Android (continua com o app minimizado) ----
    // A cada minuto lê o saldo e o baú no chat de cada lugar e guarda numa fila; a tela do app busca a fila
    // quando acorda e conta tudo, com a hora de cada leitura. O resgate de pontos nunca acontece aqui.
    static final long LER_A_CADA_MS = 60_000;
    static final int FILA_MAX = 600;
    private final Handler principal = new Handler(Looper.getMainLooper());
    private final ArrayDeque<JSONObject> fila = new ArrayDeque<>();
    private boolean pegarBau = true;
    private boolean lendo = false;
    private final Runnable rodada = new Runnable() {
        @Override
        public void run() {
            lerTodas();
            if (!lugares.isEmpty()) principal.postDelayed(this, LER_A_CADA_MS);
            else lendo = false;
        }
    };

    // ---- janela de fundo: com o app minimizado, as telinhas vão para uma janela de 2 px que continua visível
    // para o Android (com a permissão "Sobrepor a outros apps"), e o player não para. Voltando, vêm para a tela.
    private WindowManager.LayoutParams paramsJanela;
    private boolean naJanela = false;

    private static final int LARGURA = 480;
    private static final int ALTURA = 270;

    static String uaDeComputador(Activity a) {
        String padrao = WebSettings.getDefaultUserAgent(a);
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/([\\d.]+)").matcher(padrao);
        String versao = m.find() ? m.group(1) : "130.0.0.0";
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + versao + " Safari/537.36";
    }

    static boolean daTwitchOuKick(String url) {
        if (url == null) return false;
        return url.matches("^https://([a-z0-9-]+\\.)*(twitch\\.tv|ttvnw\\.net|jtvnw\\.net|kick\\.com)(/.*)?$");
    }

    private FrameLayout moldura(Activity a) {
        if (moldura != null && moldura.getParent() != null) return moldura;
        ViewGroup raiz = a.findViewById(android.R.id.content);
        moldura = new FrameLayout(a);
        // Atrás da tela do app (índice 0): o Android desenha, o player toca, mas você não vê.
        raiz.addView(moldura, 0, new FrameLayout.LayoutParams(LARGURA * 2, ALTURA * 4));
        naJanela = false;
        return moldura;
    }

    static boolean podeJanelaDeFundo(Context ctx) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx);
    }

    boolean naJanelaDeFundo() {
        return naJanela;
    }

    /** O app saiu da tela: as telinhas vão para a janela de fundo (se você deu a permissão). */
    void aoSairDaTela(Context ctx) {
        if (lugares.isEmpty() || moldura == null || naJanela || !podeJanelaDeFundo(ctx)) return;
        WindowManager wm = (WindowManager) ctx.getApplicationContext().getSystemService(Context.WINDOW_SERVICE);
        if (wm == null) return;
        int tipo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        paramsJanela = new WindowManager.LayoutParams(2, 2, tipo,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT);
        paramsJanela.gravity = Gravity.TOP | Gravity.START;
        try {
            ViewGroup pai = (ViewGroup) moldura.getParent();
            if (pai != null) pai.removeView(moldura);
            wm.addView(moldura, paramsJanela);
            naJanela = true;
        } catch (RuntimeException erro) {
            naJanela = false;
        }
    }

    /** O app voltou para a tela: as telinhas voltam para trás da tela do app. */
    void aoVoltarParaTela(Activity a) {
        if (!naJanela || moldura == null) return;
        try {
            WindowManager wm = (WindowManager) a.getApplicationContext().getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) wm.removeViewImmediate(moldura);
        } catch (RuntimeException ignorado) {
            // a janela já tinha saído
        }
        naJanela = false;
        ViewGroup raiz = a.findViewById(android.R.id.content);
        if (raiz != null && moldura.getParent() == null) raiz.addView(moldura, 0, new FrameLayout.LayoutParams(LARGURA * 2, ALTURA * 4));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView novaTela(Activity a, int x, int y, int largura, int altura, boolean ehChat, String perfil) {
        WebView w = new WebView(a);
        CookieManager cookies = usarPerfil(w, perfil);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        if (ehChat) {
            // Chat mais leve: sem imagens (emotes, avatares). O saldo e o baú são texto e botão.
            s.setLoadsImagesAutomatically(false);
            s.setBlockNetworkImage(true);
        }
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(uaDeComputador(a));
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(w, true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return !daTwitchOuKick(req.getUrl().toString());
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                // Player sem imagem (como no hub): continua tocando, porque é ele que conta como assistindo,
                // mas o vídeo não é desenhado. O chat esconde a lista de mensagens (só o saldo importa).
                v.evaluateJavascript(ehChat ? CSS_CHAT : CSS_PLAYER, null);
            }
        });
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(largura, altura);
        lp.leftMargin = x;
        lp.topMargin = y;
        moldura(a).addView(w, lp);
        w.setVisibility(View.VISIBLE);
        return w;
    }

    static String urlPlayer(String plataforma, String canal, String qualidade) {
        String c = android.net.Uri.encode(canal);
        if ("twitch".equals(plataforma)) {
            return "https://player.twitch.tv/?channel=" + c + "&parent=twitch.tv&muted=true&autoplay=true"
                + (qualidade != null && !qualidade.isEmpty() ? "&quality=" + android.net.Uri.encode(qualidade) : "");
        }
        return "https://player.kick.com/" + c + "?muted=true&autoplay=true";
    }

    static String urlChat(String plataforma, String canal) {
        String c = android.net.Uri.encode(canal);
        return "twitch".equals(plataforma) ? "https://www.twitch.tv/popout/" + c + "/chat?popout=" : "https://kick.com/popout/" + c + "/chat";
    }

    /** Abre (ou troca) a live de um lugar. Roda na thread da tela. */
    void abrir(Activity a, int indice, String plataforma, String canal, String qualidade, String perfil) {
        fechar(indice);
        Lugar l = new Lugar();
        l.plataforma = plataforma;
        l.canal = canal;
        l.perfil = perfilValido(perfil) && perfisSuportados() ? perfil : null;
        int x = (indice % 2) * LARGURA;
        int y = (indice / 2) * ALTURA * 2;
        l.player = novaTela(a, x, y, LARGURA, ALTURA, false, l.perfil);
        l.chat = novaTela(a, x, y + ALTURA, LARGURA, ALTURA, true, l.perfil);
        l.player.loadUrl(urlPlayer(plataforma, canal, qualidade));
        l.chat.loadUrl(urlChat(plataforma, canal));
        lugares.put(indice, l);
        if (!lendo) {
            lendo = true;
            principal.postDelayed(rodada, 20_000);
        }
    }

    static final String CSS_PLAYER = "(function(){var s=document.createElement('style');s.textContent='video{opacity:0!important}';(document.head||document.documentElement).appendChild(s);})()";
    static final String CSS_CHAT = "(function(){var s=document.createElement('style');s.textContent='.chat-scrollable-area__message-container,[data-index],#chatroom-messages{visibility:hidden!important}';(document.head||document.documentElement).appendChild(s);})()";

    void mudarPegarBau(boolean sim) {
        pegarBau = sim;
    }

    private void lerTodas() {
        final long em = System.currentTimeMillis();
        for (Map.Entry<Integer, Lugar> x : new ArrayList<>(lugares.entrySet())) {
            final int indice = x.getKey();
            final Lugar l = x.getValue();
            if (l.chat == null) continue;
            try {
                l.chat.evaluateJavascript(scriptDeLeitura(l.plataforma, pegarBau), valor -> anotar(indice, l, em, valor));
            } catch (RuntimeException ignorado) {
                // tela fechada no meio
            }
        }
    }

    private synchronized void anotar(int indice, Lugar l, long em, String valor) {
        try {
            JSONObject r = new JSONObject();
            r.put("lugar", indice);
            r.put("plataforma", l.plataforma);
            r.put("canal", l.canal);
            if (l.perfil != null) r.put("perfil", l.perfil);
            r.put("em", em);
            r.put("json", valor == null ? "null" : valor);
            fila.addLast(r);
            while (fila.size() > FILA_MAX) fila.removeFirst();
        } catch (org.json.JSONException ignorado) {
            // leitura perdida
        }
    }

    /** As leituras guardadas desde a última busca (a fila esvazia). */
    synchronized List<JSONObject> drenar() {
        List<JSONObject> r = new ArrayList<>(fila);
        fila.clear();
        return r;
    }

    void fechar(int indice) {
        Lugar l = lugares.remove(indice);
        if (l == null) return;
        destruir(l.player);
        destruir(l.chat);
    }

    void fecharTodas() {
        for (Integer i : new java.util.ArrayList<>(lugares.keySet())) fechar(i);
        principal.removeCallbacks(rodada);
        lendo = false;
    }

    private static void destruir(WebView w) {
        if (w == null) return;
        try {
            w.stopLoading();
            ViewGroup pai = (ViewGroup) w.getParent();
            if (pai != null) pai.removeView(w);
            w.destroy();
        } catch (RuntimeException ignorado) {
            // tela já fechada
        }
    }

    WebView chat(int indice) {
        Lugar l = lugares.get(indice);
        return l != null ? l.chat : null;
    }

    WebView player(int indice) {
        Lugar l = lugares.get(indice);
        return l != null ? l.player : null;
    }

    int abertas() {
        return lugares.size();
    }

    /**
     * Lê o saldo de pontos e se há baú no chat. O baú (bônus de assistir da Twitch) é clicado só se
     * `pegarBau`; resgatar recompensas com os pontos nunca acontece aqui.
     */
    static String scriptDeLeitura(String plataforma, boolean pegarBau) {
        return "(function(){var r={saldo:null,bau:false,logado:false};" +
            "var num=function(t){var m=String(t||'').match(/\\d[\\d.,]*\\s*(mil|k|m)?/i);return m?m[0]:null;};" +
            "if('" + ("twitch".equals(plataforma) ? "twitch" : "kick") + "'==='twitch'){" +
            "var s=[].slice.call(document.querySelectorAll('[data-test-selector=\"community-points-summary\"] [data-test-selector*=\"balance\"]'));" +
            "if(s.length)r.saldo=num(s[s.length-1].textContent);" +
            "r.logado=!!document.querySelector('[data-a-target=\"chat-input\"]')&&!document.querySelector('[data-a-target=\"login-button\"]');" +
            "var b=document.querySelector('.claimable-bonus__icon');" +
            "if(b&&" + (pegarBau ? "true" : "false") + "){(b.closest('button')||b).click();r.bau=true;}" +
            "return r;}" +
            "var e=document.querySelector('[data-testid=\"chat-input\"],[contenteditable=\"true\"],textarea');r.logado=!!e;" +
            "var rod=[].slice.call(document.querySelectorAll('button')).filter(function(x){var q=x.getBoundingClientRect();return q.top>innerHeight-70&&q.width>0;})" +
            ".sort(function(x,y){return x.getBoundingClientRect().left-y.getBoundingClientRect().left;});" +
            "var p=rod.filter(function(x){return /point|ponto/i.test((x.getAttribute('aria-label')||'')+(x.getAttribute('data-testid')||''));})[0]" +
            "||rod.filter(function(x){return /^\\s*\\d[\\d.,]*\\s*(mil|k|m)?\\s*$/i.test(x.textContent);})[0];" +
            "if(p)r.saldo=num(p.textContent);return r;})()";
    }
}
