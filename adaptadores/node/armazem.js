// Armazém do núcleo numa pasta do PC (Node e Electron). Cada chave vira um arquivo dentro da pasta.

import { mkdir, readFile, rm, stat, writeFile, readdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { chaveValida } from '../../nucleo/armazem.js';

export function armazemEmPasta(pasta) {
  const caminho = (chave) => {
    if (!chaveValida(chave)) throw new Error(`chave inválida: ${chave}`);
    return join(pasta, ...chave.split('/'));
  };
  return {
    async ler(chave) {
      const arq = caminho(chave);
      try {
        const [texto, info] = await Promise.all([readFile(arq, 'utf8'), stat(arq)]);
        return { texto, em: info.mtimeMs };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async gravar(chave, texto) {
      const arq = caminho(chave);
      await mkdir(dirname(arq), { recursive: true });
      await writeFile(arq, String(texto));
    },
    async apagar(chave) { await rm(caminho(chave), { force: true }); },
    async chaves(prefixo = '') {
      const todas = [];
      const andar = async (d) => {
        let itens = [];
        try { itens = await readdir(d, { withFileTypes: true }); } catch { return; }
        for (const i of itens) {
          const p = join(d, i.name);
          if (i.isDirectory()) await andar(p);
          else todas.push(relative(pasta, p).split(sep).join('/'));
        }
      };
      await andar(pasta);
      return todas.filter((k) => k.startsWith(prefixo)).sort();
    },
  };
}
