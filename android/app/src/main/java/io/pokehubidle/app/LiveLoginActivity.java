package io.pokehubidle.app;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

/**
 * Entrar na Twitch ou na Kick: a página oficial de login, onde você mesmo entra (com a verificação
 * do site). O login fica guardado nos cookies do app e vale para as lives. O app nunca vê a senha.
 */
public class LiveLoginActivity extends AppCompatActivity {

    private WebView web;
    private CookieManager cookies;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean twitch = "twitch".equals(getIntent().getStringExtra("plataforma"));
        setTitle(twitch ? "Entrar na Twitch" : "Entrar na Kick");
        // Lives de outra conta (2.1): o login vai para o perfil dela, sem mexer no da principal.
        String perfil = getIntent().getStringExtra("perfil");
        web = new WebView(this);
        final CookieManager cookies = LivesNativas.usarPerfil(web, perfil);
        if (LivesNativas.perfilValido(perfil)) setTitle((twitch ? "Entrar na Twitch" : "Entrar na Kick") + " (" + perfil + ")");
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUserAgentString(LivesNativas.uaDeComputador(this));
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);
        this.cookies = cookies;
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        setContentView(web);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (cookies != null) cookies.flush();
                setResult(RESULT_OK);
                finish();
            }
        });
        web.loadUrl(twitch ? "https://www.twitch.tv/login" : "https://kick.com/");
    }

    @Override
    protected void onDestroy() {
        if (cookies != null) cookies.flush();
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
