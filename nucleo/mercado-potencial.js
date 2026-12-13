// Pokémon à venda com a maior nota na evolução final.
// O hub folheia a vitrine de pokémon do mercado (a mesma consulta que a tela oficial faz ao abrir
// "Pokémon" no mercado, { t: 'market.listar' }, só leitura, uma página a cada 10 s no máximo) e calcula,
// para cada anúncio, a nota N= que o pokémon teria na forma final (mesmos IVs, qualidade, potência e
// shiny), pela fórmula do jogo (shared/nota-pokemon.mjs e shared/potencial-nota.mjs). Nunca compra.

// Campos de faixa que a tela oficial sempre manda (vazios = sem filtro), na mesma ordem.
export const FAIXAS_LISTAR = [
  'nivelMin', 'nivelMax', 'potenciaMin', 'potenciaMax', 'qualidadeMin', 'qualidadeMax', 'notaMin', 'notaMax', 'precoMin', 'precoMax',
  'ivHpMin', 'ivHpMax', 'ivAtkMin', 'ivAtkMax', 'ivDefMin', 'ivDefMax', 'ivSpAtkMin', 'ivSpAtkMax', 'ivSpDefMin', 'ivSpDefMax', 'ivSpdMin', 'ivSpdMax',
];
export const BOOLEANOS_LISTAR = ['tiposUnidos', 'soShiny', 'soP5', 'soMega', 'soLendario', 'soTmElemental', 'soTmAoe', 'semOutland'];
export const CRITERIOS_LISTAR = ['nota', 'iv', 'qualidade', 'potencia', 'nivel', 'refino', 'ivHp', 'ivAtk', 'ivDef', 'ivSpAtk', 'ivSpDef', 'ivSpd'];

/** Variante da Outland (outra espécie, com o mesmo nome do pokémon normal): 2001–2059 e as antigas 10501–10548. */
export const ehOutland = (speciesId) => { const id = Number(speciesId); return (id >= 2001 && id <= 2059) || (id >= 10501 && id <= 10548); };

/**
 * Filtro da leitura: moeda ('' = todas, 'gold', 'orb'), só shiny, nota mínima agora (N= de 0 a 10) e Outland
 * ('' = todos, 'sem' = sem Outland, a mesma caixa "sem Outland" da tela oficial; 'so' = só Outland, filtrado
 * pelo hub, porque a vitrine do jogo não tem esse filtro).
 */
export const FILTRO_PADRAO = { moeda: '', soShiny: false, notaMin: '', outland: '' };
export function normalizarFiltro(f = {}) {
  const moeda = ['gold', 'orb'].includes(f?.moeda) ? f.moeda : '';
  const n = Number(String(f?.notaMin ?? '').replace(',', '.'));
  const notaMin = f?.notaMin === '' || f?.notaMin == null || !Number.isFinite(n) || n <= 0 ? '' : String(Math.min(10, Math.round(n * 100) / 100));
  const outland = ['sem', 'so'].includes(f?.outland) ? f.outland : '';
  return { moeda, soShiny: !!f?.soShiny, notaMin, outland };
}
export const passaNoFiltro = (x, f) => (!f.moeda || x.moeda === f.moeda) && (!f.soShiny || x.shiny) && (f.notaMin === '' || x.notaAtual >= Number(f.notaMin) - 1e-9) &&
  (f.outland !== 'sem' || !ehOutland(x.speciesId)) && (f.outland !== 'so' || ehOutland(x.speciesId));

/**
 * O pedido da vitrine de pokémon, como a tela oficial manda: "Filtrar por: Maior Nota Calculadora" (criterios
 * ['nota']), desempate pelos mais recentes, com a moeda, só shiny e a nota mínima escolhidos.
 * A nota na evolução final passa da nota de agora em no máximo ~1,6 ponto (medido no mercado), então
 * ler da maior nota para a menor acha os melhores bem antes do fim da vitrine.
 */
export function pedidoDaVitrine(pagina, filtro = FILTRO_PADRAO) {
  const f = normalizarFiltro(filtro);
  const faixas = Object.fromEntries(FAIXAS_LISTAR.map((c) => [c, '']));
  faixas.notaMin = f.notaMin;
  return {
    t: 'market.listar', tipo: 'pokemon', moeda: f.moeda, busca: '', ordem: 'recentes', criterios: ['nota'], elementos: [],
    tiposUnidos: true, categoria: '', soShiny: f.soShiny, soP5: false, soMega: false, soLendario: false,
    soTmElemental: false, soTmAoe: false, semOutland: f.outland === 'sem', ...faixas, pagina, especieId: 0,
  };
}

/**
 * Formas finais de uma espécie, separadas em evolução final e Mega (a mesma busca da Calculadora do jogo,
 * `formasFinaisDaEspecie`). Sem o módulo do jogo, anda pelos destinos de evolução com o que houver.
 */
export function formasFinais(esp, { mod, buscar }) {
  if (!esp?.pokeId) return { finais: [], megas: [] };
  const ehMega = (id) => !!mod?.megas?.isMegaPokeId?.(Number(id));
  let formas;
  if (typeof mod?.potencial?.formasFinaisDaEspecie === 'function') {
    formas = mod.potencial.formasFinaisDaEspecie(esp, buscar);
  } else {
    const vistos = new Set([esp.pokeId]);
    const fila = [esp];
    formas = [];
    while (fila.length && vistos.size <= 64) {
      const atual = fila.shift();
      const prox = (mod?.ramificadas?.destinosDeEvolucao?.(atual, buscar) ?? (atual.evolvesToId ? [{ pokeId: atual.evolvesToId, especie: buscar(atual.evolvesToId), temArte: true }] : []))
        .filter((d) => d?.especie && d.temArte !== false && !vistos.has(d.pokeId));
      if (!prox.length) { formas.push(atual); continue; }
      for (const d of prox) { vistos.add(d.pokeId); fila.push(d.especie); }
    }
  }
  return { finais: formas.filter((f) => !ehMega(f.pokeId)), megas: formas.filter((f) => ehMega(f.pokeId)) };
}

/**
 * Nota agora e nas formas finais de um pokémon (ficha do anúncio: speciesId, ivs, quality, potencia, shiny).
 * Lendário e Mítico não têm nota (null). `final` é a melhor evolução final (a própria espécie, se já for final);
 * `mega`, a melhor Mega da linha (só a que tem versão Shiny, para shiny).
 */
export function notaNaEvolucaoFinal(ficha, { mod, especies }) {
  const id = Number(ficha?.speciesId);
  const esp = especies?.get?.(id);
  if (!esp || !mod?.nota?.notaDePokemon) return null;
  if (mod.mistico?.ehLendarioOuMitico?.(id)) return null;
  const nota = (e) => { try { const n = mod.nota.notaDePokemon(ficha, e); return Number.isFinite(n) ? n : null; } catch { return null; } };
  const atual = nota(esp);
  if (atual == null) return null;
  const buscar = (x) => especies.get(Number(x));
  const { finais, megas } = formasFinais(esp, { mod, buscar });
  const melhor = (lista) => lista.reduce((m, e) => { const n = nota(e); return n != null && (!m || n > m.nota) ? { speciesId: Number(e.pokeId), nome: e.name ?? `#${e.pokeId}`, nota: n, lt: e.looktype ?? null } : m; }, null);
  // Pokémon shiny só vira a Mega que tem versão Shiny.
  const temShiny = (e) => { try { const meta = mod.megas.megaPorPokeId?.(e.pokeId); return !meta || mod.megas.megaTemShiny(meta); } catch { return true; } };
  const megasOk = ficha?.shiny && mod?.megas?.megaTemShiny ? megas.filter(temShiny) : megas;
  return { atual, nome: esp.name ?? null, lt: esp.looktype ?? null, final: melhor(finais.length ? finais : [esp]), mega: melhor(megasOk), jaFinal: finais.length === 1 && Number(finais[0].pokeId) === id };
}

/**
 * A varredura da vitrine: uma página por vez, do anúncio mais recente ao mais antigo; no fim, uma pausa e
 * começa de novo. Anúncio que sumiu numa varredura completa (vendido ou retirado) sai da lista.
 */
export class VarreduraPotencial {
  constructor({ pausaMs = 20 * 60_000, maxPaginas = 80, esperaMs = 20_000, maxGuardados = 4000 } = {}) {
    Object.assign(this, { pausaMs, maxPaginas, esperaMs, maxGuardados });
    this.filtro = { ...FILTRO_PADRAO };
    this.prioridade = false; // leitura pedida no "Ler agora": passa na frente da Tabela de Preços
    this.anuncios = new Map(); // id -> anúncio avaliado
    this.rodada = 0; // número da varredura atual
    this.pagina = 0;
    this.total = null;
    this.porPagina = 24;
    this.esperando = null; // { pagina, em }
    this.iniciadaEm = null;
    this.concluidaEm = null;
    this.ultimaCompleta = null; // { em, anuncios, paginas, total, cortada }
  }

  /** Próximo pedido a mandar, ou null (esperando resposta ou em pausa entre varreduras). */
  proximoPedido(agora = Date.now()) {
    if (this.esperando && agora - this.esperando.em < this.esperaMs) return null;
    if (this.esperando) this.esperando = null; // sem resposta: tenta a mesma página de novo
    if (this.iniciadaEm == null) {
      if (this.concluidaEm != null && agora - this.concluidaEm < this.pausaMs) return null;
      this.rodada += 1;
      this.iniciadaEm = agora;
      this.pagina = 0;
    }
    this.esperando = { pagina: this.pagina, em: agora };
    return pedidoDaVitrine(this.pagina, this.filtro);
  }

  /** "Ler agora" com um filtro: começa outra leitura já, e a lista fica só com o que passa no filtro. */
  reiniciar(filtro, agora = Date.now()) {
    this.filtro = normalizarFiltro(filtro);
    for (const [id, x] of this.anuncios) if (!passaNoFiltro(x, this.filtro)) this.anuncios.delete(id);
    this.iniciadaEm = null;
    this.concluidaEm = null;
    this.esperando = null;
    this.pagina = 0;
    this.total = null;
    this.prioridade = true;
    return this.proximoPedido(agora);
  }

  /** Página que o jogo devolveu. `avaliar(anuncio)` devolve as notas (ou null para ignorar). */
  receber({ pagina, total, porPagina, linhas }, avaliar, agora = Date.now()) {
    if (!this.esperando || Number(pagina) !== this.esperando.pagina) return false;
    this.esperando = null;
    this.total = Number(total) || 0;
    this.porPagina = Number(porPagina) || this.porPagina || 24;
    for (const a of Array.isArray(linhas) ? linhas : []) {
      if (a?.tipo !== 'pokemon' || !a.ficha || a.id == null) continue;
      if (a.estado && a.estado !== 'aberto') continue;
      const notas = avaliar(a);
      if (!notas?.final) { this.anuncios.delete(a.id); continue; }
      // "Só Outland": a vitrine do jogo não filtra isso; o hub guarda só as variantes da Outland.
      if (this.filtro.outland === 'so' && !ehOutland(a.ficha.speciesId)) { this.anuncios.delete(a.id); continue; }
      const f = a.ficha;
      this.anuncios.set(a.id, {
        id: a.id, speciesId: Number(f.speciesId), nome: f.nome ?? f.name ?? notas.nome ?? null, lt: f.looktype ?? notas.lt ?? null, shiny: !!f.shiny,
        nivel: Number(f.level) || null, potencia: Number(f.potencia) || 0, qualidade: Number(f.quality) || null,
        preco: Number(a.preco) || 0, moeda: a.moeda === 'orb' ? 'orb' : 'gold', qtd: Number(a.qtd) || 1, vendedor: a.vendedor ?? null, vendedorId: a.vendedorId ?? null, compravelEm: Number(a.compravelEm) || null,
        notaAtual: notas.atual, final: notas.final, mega: notas.mega, jaFinal: !!notas.jaFinal, rodada: this.rodada, vistoEm: agora,
      });
    }
    const paginas = Math.ceil(this.total / this.porPagina);
    const acabou = !linhas?.length || this.pagina + 1 >= paginas || this.pagina + 1 >= this.maxPaginas;
    if (!acabou) { this.pagina += 1; return true; }
    // Varredura completa: tira o que não apareceu nela (vendido, retirado ou já fora das maiores notas).
    const cortada = this.pagina + 1 < paginas;
    for (const [id, x] of this.anuncios) if (x.rodada !== this.rodada || !passaNoFiltro(x, this.filtro)) this.anuncios.delete(id);
    this.prioridade = false;
    if (this.anuncios.size > this.maxGuardados) {
      const fora = [...this.anuncios.values()].sort((a, b) => a.vistoEm - b.vistoEm).slice(0, this.anuncios.size - this.maxGuardados);
      for (const x of fora) this.anuncios.delete(x.id);
    }
    this.ultimaCompleta = { em: agora, anuncios: this.anuncios.size, paginas: this.pagina + 1, total: this.total, cortada };
    this.concluidaEm = agora;
    this.iniciadaEm = null;
    this.pagina = 0;
    return true;
  }

  /** Os melhores pela nota na evolução final (desempate: ganho sobre a nota de agora, depois o preço). */
  melhores(n = 150) { return ordenarVitrine([...this.anuncios.values()], 'nota').slice(0, n); }

  resumo() {
    const paginas = this.total != null ? Math.min(Math.ceil(this.total / this.porPagina), this.maxPaginas) : null;
    return {
      lidos: this.anuncios.size, total: this.total, emAndamento: this.iniciadaEm != null,
      pagina: this.iniciadaEm != null ? this.pagina + 1 : null, paginas, filtro: this.filtro,
      ultimaCompleta: this.ultimaCompleta, proximaEm: this.iniciadaEm == null && this.concluidaEm != null ? this.concluidaEm + this.pausaMs : null,
    };
  }

  /** Para guardar em disco e retomar depois de reabrir o hub. */
  paraSalvar() { return { anuncios: [...this.anuncios.values()], ultimaCompleta: this.ultimaCompleta, concluidaEm: this.concluidaEm, rodada: this.rodada, filtro: this.filtro }; }
  carregar(d) {
    this.filtro = normalizarFiltro(d?.filtro);
    for (const x of Array.isArray(d?.anuncios) ? d.anuncios : []) if (x?.id != null && x.final) this.anuncios.set(x.id, x);
    this.ultimaCompleta = d?.ultimaCompleta ?? null;
    this.concluidaEm = Number(d?.concluidaEm) || null;
    this.rodada = Number(d?.rodada) || 0;
  }
}

// ---------- ordem da lista: maior nota final, ou maior ganho em ouro / em gemas ----------
export const ORDENS_VITRINE = ['nota', 'ouro', 'gemas'];
const porNota = (a, b) => b.final.nota - a.final.nota || (b.final.nota - b.notaAtual) - (a.final.nota - a.notaAtual) || a.preco - b.preco;

/**
 * Ganho de comprar o anúncio e revender pela média: o valor de mercado da espécie (vendas reais dos últimos
 * 30 dias, mesma espécie e shiny, pesando nota e nível parecidos), já sem a taxa do jogo, menos o preço.
 * `avaliacao` é o que avaliarPokemon devolve (ou null, sem vendas lidas). Só vale na moeda do anúncio.
 */
export function ganhoDoAnuncio(x, avaliacao) {
  const v = avaliacao?.[x?.moeda === 'orb' ? 'orb' : 'gold'] ?? null;
  if (!v) return { mercado: null, ganho: null };
  return { mercado: { valor: v.valor, liquido: v.liquido, parecidas: v.parecidas, poucas: !!v.poucas }, ganho: v.liquido - (Number(x.preco) || 0) };
}

/**
 * A lista na ordem escolhida. 'nota': maior nota na evolução final. 'ouro' e 'gemas': só anúncios nessa
 * moeda, os de ganho conhecido primeiro (do maior para o menor) e depois os ainda sem preço de mercado.
 */
export function ordenarVitrine(lista, ordem = 'nota') {
  if (ordem !== 'ouro' && ordem !== 'gemas') return [...lista].sort(porNota);
  const moeda = ordem === 'ouro' ? 'gold' : 'orb';
  return lista.filter((x) => x.moeda === moeda).sort((a, b) => {
    const ga = a.ganho ?? null;
    const gb = b.ganho ?? null;
    if (ga != null && gb != null) return gb - ga || porNota(a, b);
    if (ga != null) return -1;
    if (gb != null) return 1;
    return porNota(a, b);
  });
}

/**
 * Espécies (com shiny) da lista que ainda precisam da Tabela de Preços, na ordem da lista, sem repetir.
 * `pular(chave)` diz quais já têm preço lido ou já estão na fila. Só as novas contam para o `max`, para a
 * lista inteira ir ganhando preço aos poucos (antes, as já lidas também contavam e o fim da lista nunca entrava).
 */
export function especiesParaPrecos(lista, { pular = () => false, max = 25 } = {}) {
  const vistos = new Set();
  const saida = [];
  for (const x of lista) {
    const k = `${Number(x.speciesId)}:${x.shiny ? 1 : 0}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    if (pular(k)) continue;
    saida.push({ k, speciesId: Number(x.speciesId), shiny: !!x.shiny });
    if (saida.length >= max) break;
  }
  return saida;
}
