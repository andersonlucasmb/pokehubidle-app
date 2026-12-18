// Guardião: todo comando para o servidor passa por aqui antes de sair.
// Bloqueia o que a tela oficial não manda, o que fura limite do jogo e excesso de comandos.

export const MAX_CONTAS = 4; // Termos do PokeIdle, seção 5: até 4 contas por pessoa.

// Comandos de jogo liberados nesta fase, com a forma que a tela oficial usa.
// hello e ping são da própria sessão e não passam por aqui.
const MOEDAS = new Set(['gold', 'orb']);
const inteiroPositivo = (v) => Number.isSafeInteger(v) && v > 0;
const quantidade = (v) => Number.isSafeInteger(v) && v > 0 && v <= 1_000_000; // o teto do "Comprar em quantidade" do jogo
const so = (m, chaves) => Object.keys(m).every((k) => chaves.includes(k));

const VALIDADORES = {
  'hunt.select': (m) => typeof m.slug === 'string' && /^[\w-]{1,80}$/.test(m.slug),
  'auto.set': (m) => {
    // a tela manda sempre o conjunto inteiro das automações (shared/auto-set.mjs): só esses campos, com o tipo certo
    const ids = (v) => Array.isArray(v) && v.length <= 20 && v.every((id) => Number.isInteger(id) && id > 0);
    const campos = ['t', 'autoBallAteCapturar', 'autoBallSemParar', 'autoBall', 'ballIds', 'autoRevive', 'reviveIds', 'autoPotion', 'potionIds', 'hpLimiar', 'autoVoltarHunt', 'pvpAutoFila'];
    return ['autoBallSemParar', 'autoBallAteCapturar', 'autoRevive', 'autoPotion'].every((k) => typeof m[k] === 'boolean') &&
      ids(m.ballIds) && Object.keys(m).every((k) => campos.includes(k)) &&
      ['autoBall', 'autoVoltarHunt', 'pvpAutoFila'].every((k) => m[k] === undefined || typeof m[k] === 'boolean') &&
      ['reviveIds', 'potionIds'].every((k) => m[k] === undefined || ids(m[k])) &&
      (m.hpLimiar === undefined || (typeof m.hpLimiar === 'number' && m.hpLimiar >= 0.1 && m.hpLimiar <= 1));
  },
  // Leitura do mercado (a mesma que a tela oficial faz ao abrir o mercado): só consulta, sem campos extras.
  'market.itens': (m) => Object.keys(m).every((k) => k === 't'),
  // Vender ao NPC um pokémon do Depot: o botão "Vender" do card no Market → Vender. Só um por pedido;
  // o "Vender todo o Depot" (shop.sellAllPokemons) nunca passa.
  'shop.sellPokemon': (m) => Number.isInteger(m.pokemonId) && m.pokemonId > 0 && Object.keys(m).every((k) => ['t', 'pokemonId'].includes(k)),
  // Colocar ovo da bolsa numa chocadeira livre: o botão "Chocar aqui" da tela oficial. Só isso: comprar
  // chocadeira e acender a lâmpada custam diamantes e não passam.
  'chocadeira.colocar': (m) => Number.isInteger(m.slot) && m.slot >= 0 && m.slot <= 5 && ['p2', 'p3', 'p4', 'shiny'].includes(m.ovo) &&
    Object.keys(m).every((k) => ['t', 'slot', 'ovo'].includes(k)),
  // Resgatar o prêmio do dia do Passe de Batalha (grátis): o botão "Resgatar" da janela do Passe. Comprar o
  // Passe Premium (passe.comprarVip) custa diamantes e não passa.
  'passe.resgatar': (m) => Object.keys(m).every((k) => k === 't'),
  // Curar o time no Centro Pokémon (grátis): o mesmo botão "Curar equipe" da tela oficial.
  'centro.curar': (m) => Object.keys(m).every((k) => k === 't'),
  // Tabela de Preços de pokémon (só leitura, a mesma que a tela oficial pede ao abrir "Preços"): até 5 páginas.
  'market.historicoGlobal': (m) =>
    m.tipo === 'pokemon' && typeof m.busca === 'string' && m.busca.length >= 2 && m.busca.length <= 40 &&
    Number.isInteger(m.pagina) && m.pagina >= 0 && m.pagina <= 4 && Number.isInteger(m.seq) && m.seq > 0 &&
    (m.soShiny === undefined || m.soShiny === 1) &&
    Object.keys(m).every((k) => ['t', 'tipo', 'busca', 'pagina', 'seq', 'soShiny'].includes(k)),
  // Vitrine de pokémon do mercado (só leitura, a mesma que a tela oficial pede ao abrir "Pokémon" no mercado),
  // com os campos e filtros que a tela manda; nunca compra nem anuncia.
  'market.listar': (m) => {
    const faixas = ['nivelMin', 'nivelMax', 'potenciaMin', 'potenciaMax', 'qualidadeMin', 'qualidadeMax', 'notaMin', 'notaMax', 'precoMin', 'precoMax',
      'ivHpMin', 'ivHpMax', 'ivAtkMin', 'ivAtkMax', 'ivDefMin', 'ivDefMax', 'ivSpAtkMin', 'ivSpAtkMax', 'ivSpDefMin', 'ivSpDefMax', 'ivSpdMin', 'ivSpdMax'];
    const bools = ['tiposUnidos', 'soShiny', 'soP5', 'soMega', 'soLendario', 'soTmElemental', 'soTmAoe', 'semOutland'];
    const criterios = ['nota', 'iv', 'qualidade', 'potencia', 'nivel', 'refino', 'ivHp', 'ivAtk', 'ivDef', 'ivSpAtk', 'ivSpDef', 'ivSpd'];
    const chaves = ['t', 'tipo', 'moeda', 'busca', 'ordem', 'criterios', 'elementos', 'categoria', 'pagina', 'especieId', ...bools, ...faixas];
    return m.tipo === 'pokemon' && ['', 'gold', 'orb'].includes(m.moeda) && typeof m.busca === 'string' && m.busca.length <= 40 &&
      ['recentes', 'baratos', 'caros'].includes(m.ordem) && m.categoria === '' &&
      Array.isArray(m.criterios) && m.criterios.length <= 6 && m.criterios.every((c) => criterios.includes(c)) &&
      Array.isArray(m.elementos) && m.elementos.length <= 18 && m.elementos.every((e) => typeof e === 'string' && /^[A-Z]{1,12}$/.test(e)) &&
      bools.every((k) => typeof m[k] === 'boolean') &&
      faixas.every((k) => typeof m[k] === 'string' && /^(\d{1,20}(\.\d{1,2})?)?$/.test(m[k])) &&
      Number.isInteger(m.pagina) && m.pagina >= 0 && m.pagina <= 999 && Number.isInteger(m.especieId) && m.especieId >= 0 &&
      Object.keys(m).every((k) => chaves.includes(k));
  },
  // Torre Eterna: só a consulta que a janela da Torre faz ao abrir (entrada do dia, virada às 18h). Entrar,
  // escolher e sair da Torre (torre.entrar, torre.escolher, torre.sair) custam Boss Token ou mudam a subida: não passam.
  'torre.info': (m) => Object.keys(m).every((k) => k === 't'),
  // Treinadores online: a mesma consulta que a janela do jogo faz ao abrir (pessoas únicas e o recorde). Só leitura.
  'online.unicos': (m) => Object.keys(m).every((k) => k === 't'),
  // Guerra de Guilds: só a consulta do painel (inscritas, força e o corte das 64). Inscrever e escalar não passam.
  'guild.pvp.info': (m) => (m.forca === undefined || m.forca === 1) && Object.keys(m).every((k) => ['t', 'forca'].includes(k)),
  // Loja de ouro da tela oficial: poções/revives são kind 'item', bolas são kind 'ball'; até 9.999 por compra.
  'shop.buy': (m) =>
    (m.kind === 'item' || m.kind === 'ball') && Number.isInteger(m.id) && m.id > 0 && Number.isInteger(m.qty) && m.qty > 0 && m.qty <= 9999,
  // Mercado da Comunidade, compra. Os mesmos pedidos da tela oficial: a cotação do "Comprar em quantidade"
  // (market.cotarLote, só leitura), a compra em quantidade com o teto de preço e de total que a cotação mostrou
  // (market.comprarLote) e a compra de um anúncio (market.comprar). As duas compras só passam com o seu clique
  // na tela do hub (autorizar) e, em Gemas, só com a opção ligada nas Preferências.
  'market.cotarLote': (m) => m.tipo === 'item' && inteiroPositivo(m.itemId) && MOEDAS.has(m.moeda) && quantidade(m.qtd) &&
    inteiroPositivo(m.seq) && so(m, ['t', 'tipo', 'itemId', 'moeda', 'qtd', 'seq']),
  'market.comprarLote': (m) => m.tipo === 'item' && inteiroPositivo(m.itemId) && MOEDAS.has(m.moeda) && quantidade(m.qtd) &&
    inteiroPositivo(m.precoMax) && inteiroPositivo(m.totalMax) && m.totalMax <= m.qtd * m.precoMax &&
    so(m, ['t', 'tipo', 'itemId', 'moeda', 'qtd', 'precoMax', 'totalMax']),
  'market.comprar': (m) => inteiroPositivo(m.id) && quantidade(m.qtd) && inteiroPositivo(m.preco) && MOEDAS.has(m.moeda) && m.sorteioUi === 1 &&
    so(m, ['t', 'id', 'qtd', 'preco', 'moeda', 'sorteioUi']),
  // Resgate de código do Discord (tag IDLE, convites): o mesmo pedido do comando /resgatar do chat do jogo.
  'convite.resgatar': (m) => typeof m.codigo === 'string' && /^[A-Z0-9]{10}$/.test(m.codigo) && so(m, ['t', 'codigo']),
};

// Pedidos que gastam ou resgatam: só saem logo depois de um clique seu na tela do hub, nunca de uma automação.
export const PRECISAM_DE_CLIQUE = new Set(['market.comprar', 'market.comprarLote', 'convite.resgatar']);
export const COMPRAS_NO_MERCADO = new Set(['market.comprar', 'market.comprarLote']);
const VALIDADE_DO_CLIQUE_MS = 15_000;

export class Guardiao {
  constructor({ comandosPorMinuto = 10, agora = () => Date.now() } = {}) {
    this.comandosPorMinuto = comandosPorMinuto;
    this.agora = agora;
    this.parado = false;
    this.historico = new Map(); // nick -> [instantes]
    this.registro = []; // últimas decisões, para o painel
    this.gemasLiberadas = false; // compras em Gemas no Mercado da Comunidade (Preferências; desligado por padrão)
    this.cliques = new Map(); // `${nick}|${tipo}` -> até quando vale o clique da tela
  }

  // A tela do hub autoriza UM pedido daquele tipo naquela conta (vale 15 s): é o seu clique em Comprar ou Resgatar.
  autorizar(nick, tipo) {
    if (!PRECISAM_DE_CLIQUE.has(tipo)) return false;
    this.cliques.set(`${nick}|${tipo}`, this.agora() + VALIDADE_DO_CLIQUE_MS);
    return true;
  }

  usarClique(nick, tipo) {
    const chave = `${nick}|${tipo}`;
    const ate = this.cliques.get(chave);
    this.cliques.delete(chave);
    return ate != null && this.agora() <= ate;
  }

  // Confere se uma lista de contas cabe nas regras antes de qualquer conexão.
  conferirContas(contas) {
    const nicks = new Set(contas.map((c) => String(c.nick).toLowerCase()));
    if (nicks.size !== contas.length) return { ok: false, motivo: 'conta repetida no cadastro' };
    if (contas.length > MAX_CONTAS) return { ok: false, motivo: `mais de ${MAX_CONTAS} contas: proibido pelos Termos` };
    return { ok: true };
  }

  pararTudo(motivo = 'parada manual') {
    this.parado = true;
    this.anotar('*', 'PARAR', false, motivo);
  }

  liberar() {
    this.parado = false;
    this.anotar('*', 'LIBERAR', true, 'liberado manualmente');
  }

  // Decide se o comando pode sair. Devolve { ok, motivo }.
  avaliar(nick, msg) {
    const tipo = msg?.t;
    let decisao;
    if (this.parado) decisao = { ok: false, motivo: 'Parar tudo está ligado' };
    else if (!Object.hasOwn(VALIDADORES, tipo)) decisao = { ok: false, motivo: `comando fora da lista: ${tipo}` };
    else if (!VALIDADORES[tipo](msg)) decisao = { ok: false, motivo: `formato diferente do da tela: ${tipo}` };
    else if (COMPRAS_NO_MERCADO.has(tipo) && msg.moeda === 'orb' && !this.gemasLiberadas) decisao = { ok: false, motivo: 'compra em Gemas desligada nas Preferências' };
    else if (PRECISAM_DE_CLIQUE.has(tipo) && !this.usarClique(nick, tipo)) decisao = { ok: false, motivo: `${tipo} só sai com o seu clique na tela do hub` };
    else if (!this.dentroDoRitmo(nick)) decisao = { ok: false, motivo: 'limite de comandos por minuto' };
    else decisao = { ok: true, motivo: 'ok' };
    this.anotar(nick, tipo, decisao.ok, decisao.motivo);
    return decisao;
  }

  dentroDoRitmo(nick) {
    const agora = this.agora();
    const lista = (this.historico.get(nick) ?? []).filter((t) => agora - t < 60_000);
    if (lista.length >= this.comandosPorMinuto) {
      this.historico.set(nick, lista);
      return false;
    }
    lista.push(agora);
    this.historico.set(nick, lista);
    return true;
  }

  anotar(nick, tipo, ok, motivo) {
    this.registro.unshift({ em: new Date(this.agora()).toISOString(), nick, tipo, ok, motivo });
    if (this.registro.length > 100) this.registro.length = 100;
  }
}
