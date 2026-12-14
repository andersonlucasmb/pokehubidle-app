package io.pokehubidle.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONObject;

/**
 * "Ver o jogo": a tela oficial do PokeIdle de uma conta. Enquanto ela está aberta, a conexão leve
 * dessa conta fica pausada (o jogo só aceita uma conexão por conta). Ao voltar, devolve a sessão
 * mais nova (o jogo pode ter renovado) e tira a sessão desta tela.
 */
public class GameActivity extends AppCompatActivity {

    private static final String ORIGEM = "https://pokeidle.io";
    private static final String LER_SESSAO =
        "(function(){try{var s=JSON.parse(localStorage.getItem('sessao')||'null');" +
        "return s&&s.token?s.token:null;}catch(e){return null;}})()";

    private WebView web;
    private boolean jogoAberto = false;
    private boolean saindo = false;
    private boolean podeVincular = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent i = getIntent();
        final String nick = i.getStringExtra("nick");
        final String token = i.getStringExtra("token");
        final String dispositivo = i.getStringExtra("dispositivo");
        podeVincular = i.getBooleanExtra("podeVincular", false);
        setTitle(nick != null ? nick : "PokeIdle");

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                // O bônus das lives vale só para a conta principal: as outras não abrem o vínculo da Twitch/Kick.
                boolean vinculo = url.startsWith("https://id.twitch.tv/oauth2") || url.startsWith("https://id.kick.com/oauth");
                if (vinculo && !podeVincular) {
                    Toast.makeText(GameActivity.this, "Vincular Twitch/Kick só na conta principal", Toast.LENGTH_LONG).show();
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (jogoAberto || saindo) return;
                if (url != null && url.startsWith(ORIGEM + "/terms")) {
                    jogoAberto = true;
                    String js = "localStorage.setItem('sessao'," + JSONObject.quote(sessaoJson(nick, token)) + ");" +
                        "localStorage.setItem('id-dispositivo'," + JSONObject.quote(dispositivo != null ? dispositivo : "") + ");true";
                    v.evaluateJavascript(js, r -> v.loadUrl(ORIGEM + "/app"));
                }
            }
        });
        setContentView(web);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                sair();
            }
        });
        // Página leve do mesmo site só para gravar a sessão; depois abre o jogo.
        web.loadUrl(ORIGEM + "/terms");
    }

    private static String sessaoJson(String nick, String token) {
        try {
            JSONObject o = new JSONObject();
            o.put("nick", nick);
            o.put("token", token);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private void sair() {
        if (saindo) return;
        saindo = true;
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript(LER_SESSAO, valor -> {
            String token = null;
            if (valor != null && valor.startsWith("\"") && valor.length() > 2) {
                try {
                    token = new JSONObject("{\"t\":" + valor + "}").optString("t", null);
                } catch (Exception ignorado) {
                    token = null;
                }
            }
            final String novo = token;
            web.evaluateJavascript("localStorage.removeItem('sessao')", r -> {
                Intent res = new Intent();
                if (novo != null && !novo.isEmpty()) res.putExtra("token", novo);
                setResult(RESULT_OK, res);
                finish();
            });
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
