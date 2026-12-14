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

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean twitch = "twitch".equals(getIntent().getStringExtra("plataforma"));
        setTitle(twitch ? "Entrar na Twitch" : "Entrar na Kick");
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUserAgentString(LivesNativas.uaDeComputador(this));
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        setContentView(web);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                CookieManager.getInstance().flush();
                setResult(RESULT_OK);
                finish();
            }
        });
        web.loadUrl(twitch ? "https://www.twitch.tv/login" : "https://kick.com/");
    }

    @Override
    protected void onDestroy() {
        CookieManager.getInstance().flush();
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
