// Relógios da conta: tudo no estado do jogo que tem hora para acabar ou ficar pronto.
// Chocadeira (shared/chocadeira.mjs: { total, ovos: [{ slot, ovo, inicio, fim, luz }] }), boosts da loja,
// VIP, Boost da Guild, evento, bônus das lives, dia sazonal, a arena de boss e a entrada do dia da Torre Eterna.

import { proximoMarcoDaTorre, relogioDaGuerra, relogioDaSemanaTorre, relogioDaTorre, relogioDoTimeDaGuerra } from './torre-guerra.js';

const NOMES_BOOST = { xp: 'XP Boost', pokexp: 'XP Boost Pokémon', captura: 'Capture Boost', shiny: 'Shiny Boost', loot: 'Loot Boost' };
const NOMES_BONUS_LIVE = { xp: 'XP', captura: 'Captura', shiny: 'Shiny' };
const OVOS_PADRAO = {
  p2: { nome: 'Mystery Egg P2' }, p3: { nome: 'Mystery Egg P3' }, p4: { nome: 'Mystery Egg P4' }, shiny: { nome: 'Shiny Egg' },
};

const n = (v) => Number(v) || 0;

/**
 * Lista de relógios: [{ grupo, nome, ate, pronto, detalhe }]. `ovos`: Map ou objeto id -> { nome } (do jogo).
 * Pronto = já pode recolher (ovo). Relógios vencidos de bônus não entram.
 */
export function relogiosDaConta(conta, { ovos = OVOS_PADRAO, torre = null, guerra = null, modTorre = null } = {}, agora = Date.now()) {
  const c = conta ?? {};
  const lista = [];
  const nomeOvo = (id) => (ovos instanceof Map ? ovos.get(id)?.nome : ovos[id]?.nome) ?? `Ovo ${id}`;

  // Chocadeira
  const choc = c.chocadeira && typeof c.chocadeira === 'object' ? c.chocadeira : null;
  if (choc) {
    const total = Math.max(1, Math.floor(n(choc.total)) || 1);
    const ocupados = new Set();
    for (const o of Array.isArray(choc.ovos) ? choc.ovos : []) {
      const fim = n(o.fim);
      if (!fim) continue;
      ocupados.add(n(o.slot));
      lista.push({ grupo: 'Chocadeira', nome: nomeOvo(String(o.ovo)), ate: fim, pronto: fim <= agora, detalhe: `slot ${n(o.slot) + 1}${o.luz ? ', com luz' : ''}` });
    }
    const livres = total - ocupados.size;
    if (livres > 0) lista.push({ grupo: 'Chocadeira', nome: `${livres} ${livres === 1 ? 'slot livre' : 'slots livres'}`, ate: null, pronto: false, detalhe: `de ${total}`, livre: true });
  }

  // Boosts da loja e VIP
  const loja = c.loja ?? {};
  for (const [chave, ate] of Object.entries(loja.boosts ?? {})) {
    if (n(ate) > agora) lista.push({ grupo: 'Boosts', nome: NOMES_BOOST[chave] ?? chave, ate: n(ate), pronto: false });
  }
  if (n(loja.vipAte) > agora) lista.push({ grupo: 'Boosts', nome: 'VIP', ate: n(loja.vipAte), pronto: false });
  // Passe Premium: produto separado do VIP (libera a trilha Premium do Passe de Batalha).
  if (n(c.passe?.vipAte) > agora) lista.push({ grupo: 'Boosts', nome: 'Passe Premium', ate: n(c.passe.vipAte), pronto: false });
  if (n(c.guild?.boostAte) > agora) lista.push({ grupo: 'Guild', nome: 'Boost da Guild', ate: n(c.guild.boostAte), pronto: false });
  if (n(c.guildBonusPct) > 0) lista.push({ grupo: 'Guild', nome: `Ranking da guild +${n(c.guildBonusPct)}%`, ate: null, pronto: false });

  // Evento
  const ev = c.evento;
  if (ev && n(ev.terminaEm) > agora) {
    const pcts = [n(ev.xpTreinadorPct) && `XP treinador +${n(ev.xpTreinadorPct)}%`, n(ev.xpPokemonPct) && n(ev.xpPokemonPct) !== n(ev.xpTreinadorPct) && `XP pokémon +${n(ev.xpPokemonPct)}%`].filter(Boolean);
    lista.push({ grupo: 'Evento', nome: ev.nome ?? 'Evento', ate: n(ev.terminaEm), pronto: false, detalhe: pcts.join(', ') });
  }

  // Bônus das lives
  for (const [p, rotulo] of [['twitch', 'Twitch'], ['kick', 'Kick']]) {
    const live = c[p];
    for (const [tipo, ate] of Object.entries(live?.bonus ?? live?.bonusAte ?? {})) {
      if (n(ate) > agora) lista.push({ grupo: 'Lives', nome: `${rotulo}: ${NOMES_BONUS_LIVE[tipo] ?? tipo} +${n(live.pct)}%`, ate: n(ate), pronto: false });
    }
  }

  // Dia sazonal
  const ds = c.diaSazonal;
  if (ds?.tipo && (!n(ds.fim) || n(ds.fim) > agora)) lista.push({ grupo: 'Dia sazonal', nome: `Tipo do dia: ${ds.tipo}`, ate: n(ds.fim) || null, pronto: false, tipoDoDia: ds.tipo });

  // Boss
  if (c.boss?.arena) lista.push({ grupo: 'Boss', nome: `Na arena${c.boss.arena.key ? `: ${c.boss.arena.key}` : ''}`, ate: null, pronto: false });
  const vitorias = Object.entries(c.boss?.vitorias ?? {}).filter(([, v]) => n(v) > 0);
  if (vitorias.length) lista.push({ grupo: 'Boss', nome: 'Vitórias', ate: null, pronto: false, detalhe: vitorias.map(([k, v]) => `${k} ${n(v)}`).join(', ') });

  // Torre Eterna: entrada do dia (consultada pelo hub com torre.info; renova às 18:00 de Brasília)
  const rt = relogioDaTorre(torre, agora);
  if (rt) lista.push({ grupo: 'Torre', ...rt });
  // fim da semana do ranking com o prêmio da posição de agora, e o próximo título (prêmios e títulos do próprio jogo)
  for (const r of [relogioDaSemanaTorre(torre, agora, modTorre), proximoMarcoDaTorre(torre, modTorre)]) if (r) lista.push({ grupo: 'Torre', ...r });
  // Guerra de Guilds: a próxima (só leitura; o hub nunca inscreve nem escala a guild)
  const rg = relogioDaGuerra(guerra, agora);
  if (rg) lista.push({ grupo: 'Guild', ...rg });
  const rt15 = relogioDoTimeDaGuerra(guerra);
  if (rt15) lista.push({ grupo: 'Guild', ...rt15 });

  // Prontos primeiro, depois o que acaba antes.
  return lista.sort((a, b) => (b.pronto - a.pronto) || ((a.ate ?? Infinity) - (b.ate ?? Infinity)));
}
