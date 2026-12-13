package io.pokehubidle.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONObject;

/**
 * Tela "Entrar no PokeIdle": o site do jogo, onde você mesmo faz o login (com o captcha).
 * Quando o site grava a sessão, o app a pega, tira a sessão desta tela e fecha.
 * O app nunca digita nem guarda a sua senha.
 */
public class LoginActivity extends AppCompatActivity {

    private static final String SITE = "https://pokeidle.io/app";
    private static final String LER_SESSAO =
        "(function(){try{var s=JSON.parse(localStorage.getItem('sessao')||'null');" +
        "if(!s||!s.token||!s.nick)return null;" +
        "return {nick:s.nick,token:s.token,dispositivo:localStorage.getItem('id-dispositivo')};}" +
        "catch(e){return null;}})()";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean terminou = false;

    private final Runnable vigiar = new Runnable() {
        @Override
        public void run() {
            if (terminou || web == null) return;
            final Runnable eu = this;
            web.evaluateJavascript(LER_SESSAO, valor -> {
                if (terminou) return;
                if (valor != null && valor.startsWith("{")) {
                    try {
                        JSONObject o = new JSONObject(valor);
                        String nick = o.optString("nick", "");
                        String token = o.optString("token", "");
                        String dispositivo = o.isNull("dispositivo") ? "" : o.optString("dispositivo", "");
                        if (!nick.isEmpty() && !token.isEmpty() && !dispositivo.isEmpty()) {
                            terminou = true;
                            // Daqui em diante só o app fica conectado nesta conta.
                            web.evaluateJavascript("localStorage.removeItem('sessao')", r -> {
                                Intent res = new Intent();
                                res.putExtra("nick", nick);
                                res.putExtra("token", token);
                                res.putExtra("dispositivo", dispositivo);
                                setResult(RESULT_OK, res);
                                finish();
                            });
                            return;
                        }
                    } catch (Exception ignorado) {
                        // resposta incompleta: tenta de novo
                    }
                }
                handler.postDelayed(eu, 1500);
            });
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setTitle("Entrar no PokeIdle");
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        setContentView(web);
        web.loadUrl(SITE);
        handler.postDelayed(vigiar, 1500);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
