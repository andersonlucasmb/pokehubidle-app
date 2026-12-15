// Ícones dos pokémon na telinha, como no hub: a folha única de ícones do próprio jogo (marker-atlas, célula
// de 64 px, posição por looktype), a mesma que a tela do jogo carrega. O app lê só o índice (JSON, guardado por
// 1 dia) e a tela mostra a imagem direto do pokeidle.io; nada do jogo vai para o repositório.
// Pokémon sem lugar na folha (Megas, formas): a reserva do PokeAPI pelo número da Pokédex; sem ela, a pokébola.

import { nomesParaIcones } from '../icones.js';
import { caminhoDaReserva, mapaDaReserva, reservaDoLooktype, urlDaReserva } from '../sprites-reserva.js';

export const ORIGEM = 'https://pokeidle.io';
export const CAMINHO_ATLAS = '/assets/site/assets/maps/marker-atlas.json';
export const CHAVE_ATLAS = 'jogo/marker-atlas.json';
const VALIDADE_MS = 24 * 3_600_000;
const CAMINHO_OK = /^\/assets\/[A-Za-z0-9_\-./]+\.(png|webp)$/;
const VERSAO_OK = /^[A-Za-z0-9]{1,24}$/;

/** Índice da folha → { imagem (https do jogo), cell, cols, rows, slots } ou null. */
export function atlasDoJson(j) {
  if (!j?.slots || !(Number(j.cell) > 0) || !(Number(j.cols) > 0) || !(Number(j.rows) > 0)) return null;
  const [caminho, consulta] = String(j.image ?? '/assets/site/assets/maps/marker-atlas.png').split('?');
  if (!CAMINHO_OK.test(caminho) || caminho.includes('..')) return null;
  const v = new URLSearchParams(consulta ?? '').get('v') ?? j.version ?? null;
  return { imagem: `${ORIGEM}${caminho}${v && VERSAO_OK.test(String(v)) ? `?v=${v}` : ''}`, cell: Number(j.cell), cols: Number(j.cols), rows: Number(j.rows), slots: j.slots };
}

export class IconesDoApp {
  constructor(ctl) {
    this.ctl = ctl;
    this.atlas = null;
    this.nomes = {};
    this.especiesDosNomes = null;
    this.mapaReserva = null;
    this.carregando = null;
  }

  /** Lê o índice (do armazém, se tiver menos de 1 dia; senão do site). Nunca derruba nada. */
  carregar() {
    this.carregando ??= (async () => {
      const { armazem, buscar } = this.ctl;
      let texto = null;
      try {
        const c = await armazem.ler(CHAVE_ATLAS);
        if (c?.texto && this.ctl.agora() - (Number(c.em) || 0) < VALIDADE_MS) texto = c.texto;
      } catch { texto = null; }
      if (!texto) {
        try {
          const r = await buscar(`${ORIGEM}${CAMINHO_ATLAS}`);
          if (r.ok) { texto = await r.text(); await armazem.gravar(CHAVE_ATLAS, texto).catch(() => {}); }
        } catch (e) { this.ctl.log(`Ícones: não consegui ler a folha de ícones do jogo (${e.message})`); }
      }
      if (!texto) { try { texto = (await armazem.ler(CHAVE_ATLAS))?.texto ?? null; } catch { texto = null; } }
      try { this.atlas = texto ? atlasDoJson(JSON.parse(texto)) : null; } catch { this.atlas = null; }
      if (this.atlas) this.ctl.emit('icones', {});
      return this.atlas;
    })().finally(() => { if (!this.atlas) this.carregando = null; });
    return this.carregando;
  }

  atualizarNomes() {
    const especies = this.ctl.caca?.jogo?.especies ?? null;
    if (especies && especies !== this.especiesDosNomes) {
      this.nomes = nomesParaIcones(especies, this.atlas?.slots ?? {});
      this.mapaReserva = mapaDaReserva(especies);
      this.especiesDosNomes = this.atlas ? especies : null; // refaz quando a folha chegar
    }
  }

  /** Nome do pokémon (o feed de batalha só traz o nome) → looktype, ou null. */
  looktypeDoNome(nome) {
    this.atualizarNomes();
    return nome ? this.nomes[String(nome).toLowerCase()] ?? null : null;
  }

  /**
   * Como desenhar o ícone de um pokémon pelo nome: { folha: { imagem, x, y, cell, cols, rows } } (recorte da
   * folha do jogo), { reserva: url } (PokeAPI) ou null (sem desenho: a tela põe a pokébola).
   */
  desenhoDoNome(nome) {
    const lt = this.looktypeDoNome(nome);
    if (!lt) return null;
    const slot = this.atlas?.slots?.[String(lt)];
    if (Array.isArray(slot) && slot.length >= 2) {
      const a = this.atlas;
      return { folha: { imagem: a.imagem, x: Number(slot[0]), y: Number(slot[1]), cell: a.cell, cols: a.cols, rows: a.rows } };
    }
    const r = reservaDoLooktype(lt, this.mapaReserva);
    const url = r ? urlDaReserva(caminhoDaReserva(r)) : null;
    return url ? { reserva: url } : null;
  }
}
