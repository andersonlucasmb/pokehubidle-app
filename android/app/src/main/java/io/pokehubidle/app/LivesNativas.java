package io.pokehubidle.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.HashMap;
import java.util.Map;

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
    }

    private static LivesNativas instancia;

    static synchronized LivesNativas get() {
        if (instancia == null) instancia = new LivesNativas();
        return instancia;
    }

    private final Map<Integer, Lugar> lugares = new HashMap<>();
    private FrameLayout moldura;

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
        return moldura;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView novaTela(Activity a, int x, int y, int largura, int altura) {
        WebView w = new WebView(a);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(uaDeComputador(a));
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return !daTwitchOuKick(req.getUrl().toString());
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
    void abrir(Activity a, int indice, String plataforma, String canal, String qualidade) {
        fechar(indice);
        Lugar l = new Lugar();
        l.plataforma = plataforma;
        l.canal = canal;
        int x = (indice % 2) * LARGURA;
        int y = (indice / 2) * ALTURA * 2;
        l.player = novaTela(a, x, y, LARGURA, ALTURA);
        l.chat = novaTela(a, x, y + ALTURA, LARGURA, ALTURA);
        l.player.loadUrl(urlPlayer(plataforma, canal, qualidade));
        l.chat.loadUrl(urlChat(plataforma, canal));
        lugares.put(indice, l);
    }

    void fechar(int indice) {
        Lugar l = lugares.remove(indice);
        if (l == null) return;
        destruir(l.player);
        destruir(l.chat);
    }

    void fecharTodas() {
        for (Integer i : new java.util.ArrayList<>(lugares.keySet())) fechar(i);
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
