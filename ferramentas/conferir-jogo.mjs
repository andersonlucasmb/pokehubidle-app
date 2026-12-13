// Confere, no PC, se o núcleo carrega os dados públicos do jogo sem o Electron.
// Baixa para uma pasta temporária (nada vai para o repositório) e mostra só contagens.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { armazemEmPasta } from '../adaptadores/node/armazem.js';
import { carregarJogo, carregarTabelaDeMapas, MODULOS } from '../nucleo/hunt/jogo-online.js';

const pasta = mkdtempSync(join(tmpdir(), 'pokehubidle-jogo-'));
const armazem = armazemEmPasta(pasta);
try {
  const t0 = Date.now();
  const jogo = await carregarJogo({ armazem });
  const t1 = Date.now();
  const deNovo = await carregarJogo({ armazem, buscar: async () => { throw new Error('sem rede'); } });
  const tabela = await carregarTabelaDeMapas({ armazem });
  const carregados = Object.keys(jogo.mod).length;
  console.log(`Módulos do jogo: ${carregados} de ${Object.keys(MODULOS).length}`);
  console.log(`Espécies no catálogo: ${jogo.especies.size}; itens: ${jogo.itens.length}`);
  console.log(`Tempo da primeira carga: ${((t1 - t0) / 1000).toFixed(1)} s`);
  console.log(`Segunda carga sem rede: ${deNovo.especies.size === jogo.especies.size ? 'ok' : 'FALHOU'}`);
  console.log(`Tabela de tempo por mapa: ${tabela ? `${Object.keys(tabela.mapas).length} mapas` : 'indisponível'}`);
  const faltando = Object.keys(MODULOS).filter((k) => !(k in jogo.mod));
  if (faltando.length) console.log(`Módulos que o site não tem (opcionais): ${faltando.join(', ')}`);
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
