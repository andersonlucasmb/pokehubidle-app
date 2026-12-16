// Leituras do jogo que o hub só consulta (nunca muda nada): Torre Eterna, Guerra de Guilds e o aceite dos
// Termos de Uso. Sem Electron e sem rede, para dar para testar.
//  - Torre: a mesma consulta que a janela da Torre faz ao abrir ({ t: 'torre.info' }). Diz se a entrada do dia
//    já foi usada e quando ela renova (18:00 de Brasília). O hub NUNCA entra na Torre: entrar custa Boss Token.
//  - Guerra: a mesma consulta do painel da Guerra de Guilds ({ t: 'guild.pvp.info', forca: 1 }). Diz a posição
//    da sua guild entre as inscritas e se ela ficou fora do corte das 64.
//  - Termos: a conta precisa aceitar a versão nova no jogo. O hub só lê se falta o aceite e avisa; quem aceita
//    é você, na tela do jogo (o aceite declara 18 anos ou mais e não pode ser feito por programa).

export const INTERVALO_TORRE_MS = 10 * 60_000;
export const INTERVALO_GUERRA_MS = 30 * 60_000;
export const INTERVALO_TERMOS_MS = 6 * 3_600_000;
export const VAGAS_GUERRA_PADRAO = 64;

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Slug de um andar da Torre (torre_001 … torre_100). */
export const ehTorre = (slug) => typeof slug === 'string' && /^torre_\d{3}$/.test(slug);

/** Resposta { t: 'torre', info } limpa, como a tela oficial lê (torreInfoLimpa). */
export function limparTorre(m, agora = Date.now()) {
  const i = m?.info;
  if (!i || typeof i !== 'object') return null;
  const virada = n(i.proximaVirada);
  const hoje = i.hoje && typeof i.hoje === 'object' ? { alvo: n(i.hoje.alvo), andarMax: n(i.hoje.andarMax || i.hoje.andar) } : null;
  const rec = i.recordeSemana && n(i.recordeSemana.andar) > 0
    ? { andar: n(i.recordeSemana.andar), posicao: Number.isSafeInteger(Number(i.recordeSemana.posicao)) ? Number(i.recordeSemana.posicao) : null }
    : null;
  return {
    em: agora,
    ligada: !!i.ligada,
    usadaHoje: !!i.usadaHoje,
    ativa: !!i.ativa,
    proximaVirada: virada > 0 ? virada : null,
    tokens: Math.max(0, Math.floor(n(i.tokens))),
    hoje,
    recordeSemana: rec,
    // 1.1.4: campos que vieram no update do jogo (conferidos pelo nome no registro da 1.1.3)
    semana: inteiroOuNulo(i.semana),
    fimDaSemana: instante(i.fimDaSemana),
    marcos: andaresDosMarcos(i.marcos),
  };
}

const inteiroOuNulo = (v) => (v != null && v !== '' && Number.isSafeInteger(Number(v)) ? Number(v) : null);

/** Data em ms (aceita ms, segundos ou texto de data); null se não der para ler. */
function instante(v) {
  if (typeof v === 'string' && v && !/^\d+$/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  const x = Number(v);
  if (!Number.isFinite(x) || x <= 0) return null;
  if (x > 1e12) return x;
  if (x > 1e9) return x * 1000;
  return null;
}

/** Andares de marco que a conta já alcançou: lista de números, lista de { andar } ou { 20: …, 60: … }. */
function andaresDosMarcos(m) {
  let lista = [];
  if (Array.isArray(m)) lista = m.map((x) => (x && typeof x === 'object' ? x.andar : x));
  else if (m && typeof m === 'object') lista = Object.entries(m).filter(([, v]) => v).map(([k]) => k);
  else return null;
  return [...new Set(lista.map(Number).filter((x) => Number.isSafeInteger(x) && x >= 1 && x <= 100))].sort((a, b) => a - b);
}

/**
 * Fim da semana do ranking da Torre e o prêmio da posição atual. Os prêmios e os títulos vêm do próprio jogo
 * (shared/torre.mjs, guardado no jogo-cache); sem ele, não mostra prêmio. Só leitura: o hub nunca entra na Torre.
 */
export function relogioDaSemanaTorre(torre, agora = Date.now(), mod = null) {
  if (!torre?.ligada) return null;
  const fim = torre.fimDaSemana ?? (torre.semana != null && typeof mod?.fimDaSemanaTorre === 'function' ? instante(mod.fimDaSemanaTorre(torre.semana)) : null);
  if (!fim || fim <= agora) return null;
  const pos = torre.recordeSemana?.posicao;
  let detalhe = '';
  if (pos && typeof mod?.premioDaSemanaTorre === 'function') {
    const p = mod.premioDaSemanaTorre(pos);
    if (p?.diamantes) detalhe = p.selo ? `prêmio na posição de agora: ${p.diamantes} diamantes e o selo` : `prêmio na posição de agora: ${p.diamantes} diamantes`;
    else if (n(mod.PREMIADOS_SEMANA_TORRE) > 0) detalhe = `prêmio só até o ${n(mod.PREMIADOS_SEMANA_TORRE)}º lugar`;
  } else if (!torre.recordeSemana) detalhe = 'sem andar nesta semana ainda';
  return { nome: 'Torre: fecha o ranking da semana', ate: fim, pronto: false, detalhe };
}

/** O próximo título da Torre (andar de marco que a conta ainda não alcançou), pelos marcos do próprio jogo. */
export function proximoMarcoDaTorre(torre, mod = null) {
  if (!torre?.ligada || !Array.isArray(torre.marcos) || !mod?.MARCOS_TORRE) return null;
  const andares = (Array.isArray(mod.ANDARES_DE_MARCO) ? mod.ANDARES_DE_MARCO : Object.keys(mod.MARCOS_TORRE).map(Number).sort((a, b) => a - b));
  const proximo = andares.find((a) => !torre.marcos.includes(a));
  if (!proximo) return null;
  const chave = mod.MARCOS_TORRE[proximo]?.titulo;
  const titulo = (chave && mod.NOMES_TITULO_TORRE?.[chave]) || chave || '';
  return { nome: 'Torre: próximo título', ate: null, pronto: false, detalhe: titulo ? `andar ${proximo}: ${titulo}` : `andar ${proximo}` };
}

/** Pedir a informação da Torre de novo? (a cada 10 min, e logo depois da virada do dia) */
export function precisaPedirTorre(torre, agora = Date.now()) {
  if (!torre) return true;
  if (torre.proximaVirada && agora >= torre.proximaVirada) return true;
  return agora - n(torre.em) >= INTERVALO_TORRE_MS;
}

/** O relógio da Torre: { nome, ate, pronto, detalhe } ou null se a Torre está fechada/sem informação. */
export function relogioDaTorre(torre, agora = Date.now()) {
  if (!torre || !torre.ligada) return null;
  const virouDepois = torre.proximaVirada && agora >= torre.proximaVirada;
  if (torre.ativa) return { nome: 'Torre: subindo agora', ate: null, pronto: false, detalhe: torre.hoje?.alvo ? `alvo: andar ${torre.hoje.alvo}` : '' };
  if (torre.usadaHoje && !virouDepois) {
    return { nome: 'Torre: entrada de hoje usada', ate: torre.proximaVirada, pronto: false, detalhe: torre.hoje?.andarMax ? `chegou ao andar ${torre.hoje.andarMax}` : 'renova às 18:00 de Brasília' };
  }
  const rec = torre.recordeSemana;
  const detalhe = [`${torre.tokens} Boss Token${torre.tokens === 1 ? '' : 's'}`, rec ? `recorde da semana: andar ${rec.andar}${rec.posicao ? ` (${rec.posicao}º no ranking)` : ''}` : '', 'lá dentro nada cura: entre com o time cheio'].filter(Boolean).join(' · ');
  return { nome: 'Torre: entrada disponível', ate: null, pronto: true, detalhe };
}

/**
 * Resumo da Guerra de Guilds para a guild da conta. `pvp` é o `m.pvp` da resposta { t: 'guild' }.
 * Ordem igual à da tela oficial: Força ⚔ (maior primeiro), depois GP no dia, depois a guild mais antiga (id menor).
 */
export function resumoDaGuerra(pvp, guildId, agora = Date.now()) {
  if (!pvp || typeof pvp !== 'object' || guildId == null) return null;
  const vagas = n(pvp.vagas) || VAGAS_GUERRA_PADRAO;
  const registradas = Array.isArray(pvp.registradas) ? pvp.registradas : [];
  const comForca = registradas.some((g) => g?.forca != null);
  const ordem = comForca
    ? [...registradas].sort((a, b) => n(b.forca) - n(a.forca) || n(b.gp) - n(a.gp) || n(a.id) - n(b.id))
    : registradas;
  const i = ordem.findIndex((g) => g?.id === guildId);
  const inscrita = !!(pvp.minhaRegistrada || pvp.autoRegistro || i >= 0);
  const posicao = comForca && i >= 0 ? i + 1 : null;
  const ultima = pvp.ultima && typeof pvp.ultima === 'object' ? pvp.ultima : null;
  const placar = Array.isArray(ultima?.placar) ? ultima.placar : [];
  const minhaUltima = placar.find((g) => g?.id === guildId);
  return {
    em: agora,
    proximaEm: n(pvp.proximoEm) || null,
    vagas,
    // tamanho máximo do time da guild na guerra (campo maxTime, que veio no update do jogo)
    time: n(pvp.maxTime) > 0 ? Math.floor(n(pvp.maxTime)) : null,
    inscritas: registradas.length,
    inscrita,
    posicao,
    foraDoCorte: posicao != null && registradas.length > vagas && posicao > vagas,
    ultima: ultima ? {
      dia: ultima.dia ?? null,
      lutou: !!minhaUltima,
      pos: minhaUltima ? n(minhaUltima.pos) || null : null,
      total: placar.length,
      foraDoCorte: (Array.isArray(ultima.foraIds) ? ultima.foraIds : []).includes(guildId),
    } : null,
  };
}

export const precisaPedirGuerra = (g, agora = Date.now()) => !g || agora - n(g.em) >= INTERVALO_GUERRA_MS;

/** O relógio da próxima Guerra de Guilds (só leitura): quando é, se a guild está inscrita e a posição. */
export function relogioDaGuerra(g, agora = Date.now()) {
  if (!g?.proximaEm || g.proximaEm <= agora - 60_000) return null;
  const detalhe = [g.inscrita ? 'inscrita' : 'não inscrita', g.posicao ? `${g.posicao}º de ${g.inscritas} (corte: ${g.vagas})` : null,
    g.ultima?.lutou && g.ultima.pos ? `última: ${g.ultima.pos}º de ${g.ultima.total}` : null].filter(Boolean).join(' · ');
  return { nome: 'Guerra de Guilds', ate: g.proximaEm, pronto: false, alerta: !!g.foraDoCorte, detalhe };
}

/** O tamanho do time da guild na guerra, quando o jogo manda (só leitura: quem escala o time é você no jogo). */
export function relogioDoTimeDaGuerra(g) {
  if (!g?.time) return null;
  return { nome: 'Guerra: time da guild', ate: null, pronto: false, detalhe: `até ${g.time} no time` };
}

// Campos que o hub já usa em cada resposta. O resto (o jogo pode ter mandado coisa nova num update, como o time
// de 15 da guerra ou os prêmios da Torre) vai para o registro só pelo NOME, nunca pelo valor, para conferir.
export const CAMPOS_CONHECIDOS = Object.freeze({
  torre: ['ligada', 'usadaHoje', 'ativa', 'proximaVirada', 'tokens', 'hoje', 'recordeSemana', 'semana', 'fimDaSemana', 'marcos'],
  pvp: ['vagas', 'registradas', 'minhaRegistrada', 'autoRegistro', 'proximoEm', 'ultima', 'maxTime'],
  anuncio: ['id', 'tipo', 'estado', 'ficha', 'preco', 'moeda', 'qtd', 'vendedor', 'vendedorId', 'compravelEm'],
});
export const ROTULO_CAMPOS = Object.freeze({ torre: 'Torre Eterna', pvp: 'Guerra de Guilds', anuncio: 'vitrine do Mercado' });

/** Nomes dos campos de `obj` que o hub ainda não usa (no máximo 20, só nomes simples). */
export function camposNovos(obj, conhecidos = []) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  const sabidos = new Set(conhecidos);
  return Object.keys(obj).filter((k) => !sabidos.has(k) && /^[A-Za-z_][\w]{0,39}$/.test(k)).sort().slice(0, 20);
}

/** Aviso da guerra para o painel (ou null). */
export function avisoDaGuerra(g) {
  if (!g) return null;
  if (g.foraDoCorte && g.time) return `Guerra de Guilds: a sua guild está em ${g.posicao}º de ${g.inscritas} inscritas, abaixo do corte das ${g.vagas}. Escale os ${g.time} mais fortes em Guild → Guerra → Time da Guild.`;
  if (g.foraDoCorte) return `Guerra de Guilds: a sua guild está em ${g.posicao}º de ${g.inscritas} inscritas, abaixo do corte das ${g.vagas}. Escale os mais fortes em Guild → Guerra → Time da Guild.`;
  if (g.ultima?.foraDoCorte) return `Guerra de Guilds: na última guerra, a sua guild ficou fora do corte das ${g.vagas} e não lutou.`;
  return null;
}

/** Falta aceitar os Termos? `versaoDaConta` vem de /auth/conta; `versaoAtual` do shared/termos.mjs do jogo. */
export function termosPendentes(versaoDaConta, versaoAtual) {
  if (!versaoAtual) return false;
  if (versaoDaConta === undefined) return false; // ainda não lido
  return versaoDaConta !== versaoAtual;
}

export const precisaLerTermos = (t, agora = Date.now()) => !t || agora - n(t.em) >= INTERVALO_TERMOS_MS;
