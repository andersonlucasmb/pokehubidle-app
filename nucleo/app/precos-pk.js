// Mercado de pokémon (o mesmo do hub, app/principal.js): a Tabela de Preços de cada espécie (vendas reais,
// market.historicoGlobal), a vitrine de pokémon à venda com a nota na evolução final e o ganho na revenda
// (market.listar), Precificar meus pokémon e as Tendências de preço. Tudo isso é só leitura e só roda com
// "Ler os preços sozinho" ligado. Comprar um anúncio sai só do seu toque em Confirmar, pelo Guardião.

import { amostrasDaTabela, avaliarPokemon, catalogoDeItens, opcoesDeEvolucao } from '../avaliacao.js';
import { VarreduraPotencial, ehOutland, especiesParaPrecos, ganhoDoAnuncio, normalizarFiltro, notaNaEvolucaoFinal, ordenarVitrine, ORDENS_VITRINE } from '../mercado-potencial.js';
import { extrasDoPokemon, sugestaoDeAnuncio, tendenciaDaEspecie, valorDosExtras } from '../precificador.js';
import { notaDaCaptura } from '../conta-extras.js';
import { pedidoDoAnuncio } from '../compras.js';
import { condicoesDaVitrine } from '../avisos.js';
import { PRECO_PISO } from '../mercado.js';

export const CHAVES_PK = Object.freeze({ precos: 'dados/mercado-pokemon.json', vitrine: 'dados/mercado-potencial.json', alerta: 'prefs/alerta-vitrine.json' });
export const ALERTA_PADRAO = Object.freeze({ ligado: false, ganhoOuro: null, ganhoGemas: null, notaFinal: null });
const numOuNulo = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
export const normalizarAlerta = (a = {}) => ({ ligado: a?.ligado === true, ganhoOuro: numOuNulo(a?.ganhoOuro), ganhoGemas: numOuNulo(a?.ganhoGemas), notaFinal: numOuNulo(a?.notaFinal) });
export const INTERVALO_PK_MS = 5_000;
export const INTERVALO_POR_CONTA_MS = 10_000;
const VALIDADE_PRECOS_PK = 60 * 60_000; // relê a espécie depois de 1 h
const PAGINAS_PK = 3; // até 90 vendas por espécie
const chavePk = (speciesId, shiny) => `${Number(speciesId)}:${shiny ? 1 : 0}`;
const valeAvaliar = (c) => c?.speciesId != null && Number(c.nivel) >= 50 && c.nota !== 'glitch' && Number(c.nota) >= 3.5;
const nomeMoeda = (m) => (m === 'orb' ? 'gemas' : 'de ouro');

const lerJson = async (armazem, chave, padrao) => {
  try {
    const c = await armazem.ler(chave);
    return c?.texto ? JSON.parse(c.texto) : padrao;
  } catch { return padrao; }
};

export class PrecosDePokemon {
  constructor(ctl) {
    this.ctl = ctl;
    this.cache = {};
    this.fila = [];
    this.emAndamento = null;
    this.seq = 0;
    this.ultimoEnvio = 0;
    this.motivo = null;
    this.semResposta = {};
    this.vez = 0;
    this.potencial = new VarreduraPotencial();
    this.ordem = 'nota';
    this.ultimaLeituraPorConta = new Map();
    this.mudou = { precos: false, vitrine: false };
    this.alerta = { ...ALERTA_PADRAO };
  }

  get jogo() { return this.ctl.caca.jogo; }
  get ligado() { return !!this.ctl.mercado.config?.ativo; }

  async carregar() {
    const a = this.ctl.armazem;
    this.cache = (await lerJson(a, CHAVES_PK.precos, {})) ?? {};
    try { this.potencial.carregar(await lerJson(a, CHAVES_PK.vitrine, null)); } catch { /* primeira vez */ }
    this.alerta = normalizarAlerta(await lerJson(a, CHAVES_PK.alerta, {}));
  }

  ligarEventos() {
    this.ctl.hub.on('mercadoHistorico', (e) => this.receberPrecos(e));
    this.ctl.hub.on('mercadoVitrine', (e) => this.receberVitrine(e));
  }

  async salvar() {
    const a = this.ctl.armazem;
    if (this.mudou.precos) { this.mudou.precos = false; try { await a.gravar(CHAVES_PK.precos, JSON.stringify(this.cache)); } catch { this.mudou.precos = true; } }
    if (this.mudou.vitrine) { this.mudou.vitrine = false; try { await a.gravar(CHAVES_PK.vitrine, JSON.stringify(this.potencial.paraSalvar())); } catch { this.mudou.vitrine = true; } }
  }

  // ---------- quem lê (uma conta por vez; cada uma no máximo a cada 10 s) ----------

  contas() {
    const p = this.ctl.principal?.();
    return [...this.ctl.hub.sessoes.values()].filter((s) => s.status === 'online').map((s) => s.nick).sort((a, b) => (b === p) - (a === p));
  }

  nickPronto(agora) {
    const prontas = this.contas().filter((n) => agora - (this.ultimaLeituraPorConta.get(n) ?? 0) >= INTERVALO_POR_CONTA_MS);
    return prontas.sort((a, b) => (this.ultimaLeituraPorConta.get(a) ?? 0) - (this.ultimaLeituraPorConta.get(b) ?? 0))[0] ?? null;
  }

  anotarLeitura(nick, agora) { this.ultimoEnvio = agora; this.ultimaLeituraPorConta.set(nick, agora); }

  // ---------- Tabela de Preços ----------

  notaDaFicha(f) {
    const mod = this.jogo?.mod;
    const esp = this.jogo?.especies?.get(Number(f?.speciesId));
    if (mod?.mistico?.ehLendarioOuMitico?.(Number(f?.speciesId))) return null;
    if (!mod?.nota?.notaDePokemon || !esp) return Number.isFinite(Number(f?.nota)) ? Number(f.nota) : null;
    try { const n = mod.nota.notaDePokemon(f, esp); return Number.isFinite(n) ? n : null; } catch { return null; }
  }

  precoValido(k) { const c = this.cache[k]; return !!c && this.ctl.agora() - c.em < VALIDADE_PRECOS_PK; }
  naFila(k) { return this.emAndamento?.k === k || this.fila.some((x) => x.k === k); }

  pedirPrecos(speciesId, shiny, { naFrente = false } = {}) {
    const k = chavePk(speciesId, shiny);
    if (this.precoValido(k) || this.naFila(k) || this.fila.length >= (naFrente ? 60 : 40)) return;
    if (this.ctl.agora() - (this.semResposta[k] ?? 0) < 10 * 60_000) return;
    const nome = this.jogo?.especies?.get(Number(speciesId))?.name;
    if (!nome || nome.length < 2) return;
    const t = { k, speciesId: Number(speciesId), shiny: !!shiny, nome: nome.slice(0, 40), pagina: 0, amostras: [], falhas: 0, vitrine: naFrente };
    if (!naFrente) { this.fila.push(t); return; }
    const i = this.fila.findIndex((x) => !x.vitrine);
    this.fila.splice(i < 0 ? this.fila.length : i, 0, t);
  }

  receberPrecos({ seq, linhas, temMais }) {
    const t = this.emAndamento;
    if (!t || (seq != null && t.seq !== seq)) return;
    this.emAndamento = null;
    const amostras = t.amostras.concat(amostrasDaTabela(linhas, { speciesId: t.speciesId, shiny: t.shiny, notaDe: (f) => this.notaDaFicha(f) }));
    if (temMais && t.pagina + 1 < PAGINAS_PK && amostras.length < 90) {
      this.fila.unshift({ ...t, pagina: t.pagina + 1, amostras });
      return;
    }
    this.cache[t.k] = { em: this.ctl.agora(), nome: t.nome, amostras: amostras.slice(0, 120) };
    const chaves = Object.keys(this.cache);
    if (chaves.length > 300) for (const k of chaves.sort((a, b) => this.cache[a].em - this.cache[b].em).slice(0, chaves.length - 300)) delete this.cache[k];
    this.mudou.precos = true;
    this.ctl.emit('precosPk', { k: t.k });
  }

  // ---------- vitrine de pokémon à venda ----------

  receberVitrine(e) {
    const mod = this.jogo?.mod;
    const especies = this.jogo?.especies;
    if (!this.potencial.receber(e, (a) => notaNaEvolucaoFinal(a.ficha, { mod, especies }), this.ctl.agora())) return;
    this.mudou.vitrine = true;
    this.ctl.emit('vitrine', {});
  }

  posicoesNaFila() {
    const m = new Map();
    if (this.emAndamento) m.set(this.emAndamento.k, 0);
    this.fila.forEach((x, i) => { if (!m.has(x.k)) m.set(x.k, i + 1); });
    return m;
  }

  anuncioComGanho(x, filas) {
    const k = chavePk(x.speciesId, x.shiny);
    const c = this.cache[k];
    const av = c ? avaliarPokemon({ nota: x.notaAtual, nivel: x.nivel, shiny: x.shiny }, c.amostras, { mod: this.jogo?.mod }) : null;
    const minhas = new Set([...this.ctl.hub.sessoes.keys()].map((n) => n.toLowerCase()));
    return { ...x, outland: ehOutland(x.speciesId), daCasa: !!x.vendedor && minhas.has(String(x.vendedor).toLowerCase()), ...ganhoDoAnuncio(x, av), precoLido: !!c, filaPos: c ? null : filas.get(k) ?? null };
  }

  vitrine(n = 60) {
    const filas = this.posicoesNaFila();
    const lista = ordenarVitrine([...this.potencial.anuncios.values()].map((x) => this.anuncioComGanho(x, filas)), this.ordem).slice(0, n);
    return { ok: true, lista, resumo: this.potencial.resumo(), filtro: this.potencial.filtro, ordem: this.ordem, ligado: this.ligado, motivo: this.potencial.motivo ?? this.motivo ?? null };
  }

  /** Aviso de pokémon da vitrine (por ganho na revenda ou nota na forma final). Desligado até você ligar. */
  async salvarAlerta(alerta) {
    this.alerta = normalizarAlerta(alerta);
    try { await this.ctl.armazem.gravar(CHAVES_PK.alerta, JSON.stringify(this.alerta)); } catch (e) { this.ctl.log(`Mercado: não gravou o aviso da vitrine (${e.message})`); }
    return this.alerta;
  }

  condicoes() {
    if (!this.alerta.ligado || !this.ligado) return [];
    const filas = this.posicoesNaFila();
    return condicoesDaVitrine([...this.potencial.anuncios.values()].map((x) => this.anuncioComGanho(x, filas)).filter((x) => !x.daCasa), this.alerta);
  }

  /** Um anúncio da vitrine pelo id (para a compra aberta por um aviso). */
  anuncio(id) {
    const x = this.potencial.anuncios.get(id) ?? this.potencial.anuncios.get(Number(id));
    return x ? this.anuncioComGanho(x, this.posicoesNaFila()) : null;
  }

  mudarOrdem(ordem) { if (ORDENS_VITRINE.includes(ordem)) this.ordem = ordem; return this.vitrine(); }

  /** "Ler agora": outra leitura da vitrine, já, com o filtro escolhido. */
  lerVitrine(filtro) {
    if (!this.ligado) return { ok: false, motivo: 'ligue "Ler os preços sozinho" primeiro' };
    if (!this.jogo?.especies) return { ok: false, motivo: 'o catálogo do jogo ainda está carregando' };
    if (!this.contas().length) return { ok: false, motivo: 'nenhuma conta online' };
    const agora = this.ctl.agora();
    const msg = this.potencial.reiniciar(normalizarFiltro(filtro), agora);
    this.mudou.vitrine = true;
    const nick = this.nickPronto(agora);
    if (nick && agora - this.ultimoEnvio >= INTERVALO_PK_MS && !this.emAndamento) this.varrerVitrine(nick, agora, msg);
    else this.potencial.esperando = null;
    this.ctl.log('Mercado: lendo a vitrine de pokémon');
    return { ok: true, filtro: this.potencial.filtro };
  }

  varrerVitrine(nick, agora, msgPronta = null) {
    const msg = msgPronta ?? this.potencial.proximoPedido(agora);
    if (!msg) return;
    this.anotarLeitura(nick, agora);
    const d = this.ctl.hub.comando(nick, msg);
    if (!d.ok) { this.potencial.esperando = null; this.potencial.motivo = d.motivo; return; }
    this.potencial.motivo = null;
  }

  /** Comprar um anúncio da vitrine: só do seu toque em Confirmar. */
  comprarAnuncio(nick, anuncioId) {
    const m = this.ctl.mercado;
    const motivo = m.conferirConta(nick);
    if (motivo) return { ok: false, motivo };
    const a = this.potencial.anuncios.get(anuncioId) ?? this.potencial.anuncios.get(Number(anuncioId));
    if (!a) return { ok: false, motivo: 'o anúncio não está mais na lista: leia a vitrine de novo' };
    if (a.vendedor && String(a.vendedor).toLowerCase() === nick.toLowerCase()) return { ok: false, motivo: 'o anúncio é desta mesma conta' };
    const p = pedidoDoAnuncio(a, { gemasLiberadas: m.gemas, saldo: m.saldoDe(nick, a.moeda), agora: this.ctl.agora() });
    if (!p.ok) return p;
    this.ctl.hub.guardiao.autorizar(nick, 'market.comprar');
    const d = this.ctl.hub.comando(nick, p.msg);
    if (!d.ok) return d;
    const daCasa = !!a.vendedor && [...this.ctl.hub.sessoes.keys()].some((n) => n.toLowerCase() === String(a.vendedor).toLowerCase());
    const descricao = `${a.shiny ? 'Shiny ' : ''}${a.nome ?? 'pokémon'}${a.nivel ? ` nível ${a.nivel}` : ''}`;
    m.compras.anotar({ nick, tipo: 'anuncio', descricao, moeda: a.moeda, valor: p.total, qtd: 1, anuncioId: a.id, vendedor: a.vendedor, daCasa });
    m.mudou.compras = true;
    this.ctl.log(`${nick}: compra no Mercado enviada: ${descricao} por ${p.total.toLocaleString('pt-BR')} ${nomeMoeda(a.moeda)}${daCasa ? ' (vendedor é conta sua)' : ''}`);
    return { ok: true, descricao, total: p.total, moeda: a.moeda };
  }

  // ---------- Precificar meus pokémon ----------

  catalogo() { return catalogoDeItens(this.ctl.caca.catalogos([...this.ctl.hub.sessoes.keys()][0])); }
  linhaDoItem(nome) {
    const id = [...this.catalogo().entries()].find(([, i]) => i.nome === nome)?.[0];
    return id != null ? (this.ctl.mercado.precos?.linhas ?? []).find((l) => l.itemId === id) ?? null : null;
  }

  precoDoDisco(nome) {
    const l = nome ? this.linhaDoItem(nome) : null;
    if (!l) return null;
    const um = (media, vendidos, min) => (media > 0 && vendidos >= 3 ? Math.round(media) : min > PRECO_PISO ? min : null);
    return { gold: um(l.mediaGold, l.vendidosGold, l.minGold), orb: um(l.mediaOrb, l.vendidosOrb, l.minOrb) };
  }

  precoDaPedra(nome) { const l = nome ? this.linhaDoItem(nome) : null; return l?.minGold > 2 ? l.minGold : null; }

  destinosDaCaptura(c) {
    const mod = this.jogo?.mod;
    const especies = this.jogo?.especies;
    const esp = especies?.get(Number(c.speciesId));
    if (!esp) return [];
    const buscar = (id) => especies.get(Number(id));
    const brutos = mod?.ramificadas?.destinosDeEvolucao ? mod.ramificadas.destinosDeEvolucao(esp, buscar) : (esp.evolvesToId ? [{ pokeId: esp.evolvesToId, nivel: esp.evolveLevel, especie: buscar(esp.evolvesToId) }] : []);
    const pedras = this.ctl.caca.catalogos([...this.ctl.hub.sessoes.keys()][0])?.itens?.pedrasEvolucao ?? {};
    return brutos.filter((d) => d?.especie).map((d) => {
      const tipo = mod?.ramificadas?.tipoDaPedraDeEvolucao?.(esp, d.especie) ?? esp.type1;
      return { speciesId: Number(d.pokeId), nome: d.especie.name, nivel: Number(d.nivel) || 0, pedra: pedras?.[tipo]?.nome ?? null, tipo: 'evolucao' };
    });
  }

  valorDaEvolucao(c, atual) {
    const mod = this.jogo?.mod;
    const destinos = this.destinosDaCaptura(c).map((d) => {
      const espD = this.jogo.especies.get(d.speciesId);
      let nota = null;
      try { nota = c.ivs && espD && mod?.nota?.notaDePokemon ? mod.nota.notaDePokemon({ ivs: c.ivs, quality: c.qualidade, potencia: c.potencia, shiny: !!c.shiny }, espD) : null; } catch { nota = null; }
      return { ...d, pk: { nota, nivel: c.nivel, shiny: c.shiny } };
    }).filter((d) => d.pk.nota != null);
    const avaliar = (id, pk) => { const cc = this.cache[chavePk(id, pk.shiny)]; return cc ? avaliarPokemon(pk, cc.amostras) : null; };
    return opcoesDeEvolucao({ pk: c, atual, destinos, avaliar, precoPedra: (n) => this.precoDaPedra(n) });
  }

  precificarConta(nick) {
    const conta = this.ctl.hub.sessoes.get(nick)?.conta;
    if (!conta) return { ok: false, erro: 'Essa conta ainda não mandou os dados dela. Espere ela ficar online.' };
    const mod = this.jogo?.mod;
    const especies = this.jogo?.especies;
    if (!especies) return { ok: false, erro: 'O catálogo do jogo ainda está carregando. Tente de novo em alguns segundos.' };
    const travados = new Set((conta.automation?.pokemonTravado ?? []).map(Number)); // na Coleção: destrave no jogo antes de anunciar
    const fora = { lendario: 0, inicial: 0, nivel: 0, nota: 0 };
    const aptos = [];
    for (const p of Array.isArray(conta.pokemons) ? conta.pokemons : []) {
      const speciesId = Number(p.speciesId);
      if (mod?.mistico?.ehLendarioOuMitico?.(speciesId)) { fora.lendario++; continue; }
      if (p.starter) { fora.inicial++; continue; }
      if (!(Number(p.level) >= 50)) { fora.nivel++; continue; }
      const nota = this.notaDaFicha({ ...p, speciesId });
      if (!(nota >= 3.5)) { fora.nota++; continue; }
      aptos.push({ p, speciesId, nota });
    }
    aptos.sort((a, b) => b.nota - a.nota);
    if (this.ligado) for (const x of aptos.slice(0, 40)) this.pedirPrecos(x.speciesId, x.p.shiny, { naFrente: true });
    const filas = this.posicoesNaFila();
    const bloco = (av, moeda, extras) => (av ? { ...av, sugestao: sugestaoDeAnuncio(av, moeda, mod), comExtras: extras?.[moeda] != null ? av.valor + extras[moeda] : null } : null);
    const linhas = aptos.slice(0, 80).map(({ p, speciesId, nota }) => {
      const extras = extrasDoPokemon(p);
      const k = chavePk(speciesId, p.shiny);
      const c = this.cache[k];
      const av = c ? avaliarPokemon({ nota, nivel: p.level, shiny: !!p.shiny, extras }, c.amostras, { mod }) : null;
      const valorExtras = valorDosExtras(extras, (n) => this.precoDoDisco(n));
      const somar = av?.vendasComExtras ? null : valorExtras;
      let evolucao = null;
      try {
        if (av) {
          const melhor = this.valorDaEvolucao({ speciesId, nivel: Number(p.level), nota, shiny: !!p.shiny, ivs: p.ivs, qualidade: p.quality, potencia: p.potencia }, av).find((e) => e.lucro > 0 && e.nivelOk);
          if (melhor) evolucao = { nome: melhor.nome, lucro: melhor.lucro, pedra: melhor.pedra ?? null };
        }
      } catch { /* sem evolução */ }
      return {
        id: p.id, nome: p.nome ?? especies.get(speciesId)?.name ?? `#${speciesId}`, speciesId, shiny: !!p.shiny, nivel: Number(p.level) || null, nota,
        papel: p.id === conta.activeId ? 'ativo' : p.slot != null ? 'equipe' : travados.has(Number(p.id)) ? 'colecao' : null,
        precoLido: !!c, filaPos: c ? null : filas.get(k) ?? null,
        gold: bloco(av?.gold, 'gold', somar), orb: bloco(av?.orb, 'orb', somar),
        raridade: av?.raridade ?? null, vendas: av?.vendas ?? 0, extrasValor: valorExtras, evolucao,
      };
    });
    linhas.sort((a, b) => (b.gold?.valor ?? -1) - (a.gold?.valor ?? -1) || (b.orb?.valor ?? -1) - (a.orb?.valor ?? -1) || b.nota - a.nota);
    return { ok: true, nick, linhas, total: aptos.length, fora, ligado: this.ligado, fila: this.fila.length + (this.emAndamento ? 1 : 0) };
  }

  // ---------- Tendências ----------

  tendencias(moeda) {
    const m = moeda === 'orb' ? 'orb' : 'gold';
    const agora = this.ctl.agora();
    const linhas = [];
    for (const [k, c] of Object.entries(this.cache)) {
      const [sid, sh] = k.split(':');
      const t = tendenciaDaEspecie(c.amostras, { moeda: m, agora });
      if (!t.vendas) continue;
      linhas.push({ k, speciesId: Number(sid), shiny: sh === '1', nome: this.jogo?.especies?.get(Number(sid))?.name ?? c.nome ?? `#${sid}`, lidoEm: c.em, ...t });
    }
    linhas.sort((a, b) => b.vendas - a.vendas);
    return { ok: true, moeda: m, linhas, especiesLidas: Object.keys(this.cache).length, ligado: this.ligado };
  }

  // ---------- a rodada (a cada 2 s, como o hub) ----------

  rodada() {
    if (!this.ligado || !this.jogo?.especies) return;
    const agora = this.ctl.agora();
    if (agora - (this.varridoEm ?? 0) > 60_000) {
      this.varridoEm = agora;
      for (const s of this.ctl.hub.sessoes.values()) {
        for (const c of (s.capturas ?? []).slice(0, 100)) {
          const nota = notaDaCaptura(c, { mod: this.jogo.mod, especies: this.jogo.especies });
          if (!valeAvaliar({ ...c, nota })) continue;
          this.pedirPrecos(c.speciesId, c.shiny);
        }
      }
      if (this.potencial.anuncios.size) {
        const lista = ordenarVitrine([...this.potencial.anuncios.values()], this.ordem).slice(0, 150);
        for (const e of especiesParaPrecos(lista, { pular: (k) => this.precoValido(k) || this.naFila(k), max: 25 })) this.pedirPrecos(e.speciesId, e.shiny, { naFrente: true });
      }
    }
    const t = this.emAndamento;
    if (t && agora - t.enviadoEm < 20_000) return;
    if (t) {
      this.emAndamento = null;
      if (++t.falhas < 2) this.fila.push(t);
      else this.semResposta[t.k] = agora;
    }
    if (agora - this.ultimoEnvio < INTERVALO_PK_MS) return;
    const nick = this.nickPronto(agora);
    if (!nick) return;
    if (this.potencial.prioridade) {
      this.vez = (this.vez + 1) % 3;
      if (!(this.fila.length > 0 && this.vez === 0)) { this.varrerVitrine(nick, agora); return; }
    }
    const prox = this.fila.shift();
    if (!prox) { this.varrerVitrine(nick, agora); return; }
    const msg = { t: 'market.historicoGlobal', pagina: prox.pagina, seq: ++this.seq, tipo: 'pokemon', busca: prox.nome, ...(prox.shiny ? { soShiny: 1 } : {}) };
    this.anotarLeitura(nick, agora);
    const d = this.ctl.hub.comando(nick, msg);
    if (!d.ok) { this.fila.unshift(prox); this.motivo = d.motivo; return; }
    this.motivo = null;
    this.emAndamento = { ...prox, seq: msg.seq, enviadoEm: agora };
  }
}
