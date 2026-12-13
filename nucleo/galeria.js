// Galeria das contas: os shiny capturados, os shiny que saíram de ovo e os drops raros, com data, conta e hunt.
// Gravada em dados/galeria.json pelo que o hub vê (com a tela do jogo aberta no hub, a captura aparece só no jogo).
// Sem Electron, para dar para testar.

import { DROPS_RAROS } from './avisos-eventos.js';

export const MAX_ITENS = 3000;
export const TIPOS = { shiny: 'Shiny capturado', ovo: 'Shiny do ovo', drop: 'Drop raro' };

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const lts = (p) => [p?.lookShiny, p?.looktype].map(Number).filter((x) => x > 1);

export class Galeria {
  constructor(salvo = [], { agora = () => Date.now() } = {}) {
    this.agora = agora;
    this.itens = (Array.isArray(salvo) ? salvo : []).filter((x) => x && Number.isFinite(x.em) && TIPOS[x.tipo] && typeof x.nick === 'string').slice(-MAX_ITENS);
  }

  /**
   * Um evento de batalha vira item da galeria (ou nada). `hunt`: { slug, nome } da hunt de agora.
   * `nomeDoItem(id)`: nome do item no catálogo do jogo.
   */
  aoEvento(nick, e, { hunt = null, nomeDoItem = () => null } = {}) {
    if (!e || !nick) return [];
    const base = { em: this.agora(), nick: String(nick).slice(0, 40), hunt: hunt?.nome ?? hunt?.slug ?? null };
    const novos = [];
    if (e.k === 'capturado' && e.pokemon?.shiny) {
      const p = e.pokemon;
      novos.push({ ...base, tipo: 'shiny', nome: String(p.nome ?? 'Pokémon').slice(0, 40), lts: lts(p), nivel: n(p.level), qualidade: n(p.quality), potencia: n(p.potencia) });
    }
    if (e.k === 'ovoChocou' && e.pokemon?.shiny) {
      const p = e.pokemon;
      novos.push({ ...base, tipo: 'ovo', hunt: null, nome: String(p.nome ?? 'Pokémon').slice(0, 40), lts: lts(p), nivel: n(p.level), qualidade: n(p.quality), potencia: n(p.potencia) });
    }
    if ((e.k === 'morte' && e.quem === 'selvagem') || e.k === 'bossMorto') {
      for (const d of Array.isArray(e.drops) ? e.drops : []) {
        const id = Number(d?.itemId);
        if (!DROPS_RAROS[id]) continue;
        novos.push({ ...base, tipo: 'drop', nome: String(nomeDoItem(id) ?? DROPS_RAROS[id]).slice(0, 40), itemId: id, qtd: Math.max(1, Number(d.qtd) || 1), de: e.nome ? String(e.nome).slice(0, 40) : null });
      }
    }
    for (const x of novos) this.itens.push(x);
    if (this.itens.length > MAX_ITENS) this.itens.splice(0, this.itens.length - MAX_ITENS);
    return novos;
  }

  /** O que a tela mostra: o mais novo primeiro, com filtro por conta, tipo e período, e a contagem. */
  lista({ nick = null, tipo = null, dias = null, busca = '' } = {}) {
    const desde = dias ? this.agora() - dias * 86_400_000 : 0;
    const b = String(busca ?? '').trim().toLowerCase();
    const todos = this.itens.filter((x) => x.em >= desde && (!nick || x.nick === nick));
    const lista = todos.filter((x) => (!tipo || x.tipo === tipo) && (!b || x.nome.toLowerCase().includes(b))).reverse();
    const contagem = Object.fromEntries(Object.keys(TIPOS).map((t) => [t, todos.filter((x) => x.tipo === t).reduce((s, x) => s + (x.qtd ?? 1), 0)]));
    return { itens: lista.slice(0, 400), total: lista.length, contagem };
  }

  paraSalvar() {
    return this.itens;
  }
}
