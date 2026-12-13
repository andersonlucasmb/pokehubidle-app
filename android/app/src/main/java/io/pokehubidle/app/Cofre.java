package io.pokehubidle.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Cofre do aparelho: guarda a sessão das contas cifrada com uma chave do Android Keystore,
 * que nunca sai do celular (nem em backup). Nada daqui vai para log.
 */
final class Cofre {

    private static final String ALIAS = "pokehubidle-cofre";
    private static final int IV = 12;
    private final SharedPreferences prefs;

    Cofre(Context ctx) {
        prefs = ctx.getSharedPreferences("cofre", Context.MODE_PRIVATE);
    }

    private static SecretKey chave() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }

    void guardar(String nome, String valor) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, chave());
        byte[] iv = c.getIV();
        byte[] cifrado = c.doFinal(valor.getBytes(StandardCharsets.UTF_8));
        byte[] tudo = new byte[iv.length + cifrado.length];
        System.arraycopy(iv, 0, tudo, 0, iv.length);
        System.arraycopy(cifrado, 0, tudo, iv.length, cifrado.length);
        prefs.edit().putString(nome, Base64.encodeToString(tudo, Base64.NO_WRAP)).commit();
    }

    String ler(String nome) throws Exception {
        String s = prefs.getString(nome, null);
        if (s == null) return null;
        byte[] tudo = Base64.decode(s, Base64.NO_WRAP);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, chave(), new GCMParameterSpec(128, tudo, 0, IV));
        byte[] claro = c.doFinal(tudo, IV, tudo.length - IV);
        return new String(claro, StandardCharsets.UTF_8);
    }

    void apagar(String nome) {
        prefs.edit().remove(nome).commit();
    }

    List<String> chaves() {
        List<String> lista = new ArrayList<>(prefs.getAll().keySet());
        Collections.sort(lista);
        return lista;
    }
}
