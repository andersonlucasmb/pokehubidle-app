package io.pokehubidle.app;

import android.content.Context;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

/** Armazém do núcleo (dados públicos do jogo, preferências, históricos) em arquivos do app. Sem segredos. */
final class Armazem {

    private static final Pattern CHAVE = Pattern.compile("^[\\w.-]+(/[\\w.-]+)*$");
    private final File raiz;

    Armazem(Context ctx) {
        raiz = new File(ctx.getFilesDir(), "armazem");
    }

    private File arquivo(String chave) {
        if (chave == null || !CHAVE.matcher(chave).matches()) throw new IllegalArgumentException("chave inválida");
        for (String parte : chave.split("/")) {
            if (parte.equals("..") || parte.equals(".")) throw new IllegalArgumentException("chave inválida");
        }
        return new File(raiz, chave);
    }

    /** Devolve { texto, em } ou null. */
    String[] ler(String chave) throws IOException {
        File f = arquivo(chave);
        if (!f.isFile()) return null;
        byte[] dados = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int lidos = 0;
            while (lidos < dados.length) {
                int n = in.read(dados, lidos, dados.length - lidos);
                if (n < 0) break;
                lidos += n;
            }
        }
        return new String[] { new String(dados, StandardCharsets.UTF_8), String.valueOf(f.lastModified()) };
    }

    void gravar(String chave, String texto) throws IOException {
        File f = arquivo(chave);
        File pasta = f.getParentFile();
        if (pasta != null && !pasta.isDirectory() && !pasta.mkdirs()) throw new IOException("sem pasta");
        File temp = new File(f.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(temp)) {
            out.write(texto.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        if (!temp.renameTo(f)) {
            if (!f.delete() || !temp.renameTo(f)) throw new IOException("não gravou");
        }
    }

    void apagar(String chave) {
        File f = arquivo(chave);
        if (f.isFile()) f.delete();
    }

    List<String> chaves(String prefixo) {
        List<String> todas = new ArrayList<>();
        andar(raiz, "", todas);
        List<String> saida = new ArrayList<>();
        for (String k : todas) if (prefixo == null || k.startsWith(prefixo)) saida.add(k);
        Collections.sort(saida);
        return saida;
    }

    private void andar(File pasta, String base, List<String> lista) {
        File[] itens = pasta.listFiles();
        if (itens == null) return;
        for (File f : itens) {
            String nome = base.isEmpty() ? f.getName() : base + "/" + f.getName();
            if (f.isDirectory()) andar(f, nome, lista);
            else if (!f.getName().endsWith(".tmp")) lista.add(nome);
        }
    }
}
