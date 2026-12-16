// Partes do hub que o app de celular usa: Atividade (os últimos avisos), detalhes da conta (caça ao vivo,
// bônus de XP, próximo nível, chances), Planejar a ausência, Meus pokémons para farm e as automações do
// próprio jogo (bola, poção e revive automáticos). As regras são as do hub (app/principal.js):
// a troca de hunt é sempre você quem faz; mudar automação só pelo seu toque, pelo mesmo comando da tela
// oficial (auto.set), passando pelo Guardião; bola automática só com VIP.

import { anotarAtividade, naoVistos, naoVistosPorConta, nickDoAviso, normalizarAtividade, verConta } from '../atividade.js';
import { conferirMudanca, estadoAutomacoes, pacoteAutoSet } from '../automacoes.js';
import { bonusDeXp, bonusNaoIdentificado, custosDaSessao, inventario, painelDaConta, xpDetalhado } from '../conta-extras.js';

export const CHAVE_ATIVIDADE = 'dados/atividade.json';

/** Planejar a ausência: quanto de cada bola, poção e revive a conta gasta em `horas` e quanto falta comprar. */
export function planoDaAusencia(estoque, custos, horas) {
  const h = Math.max(1, Math.min(72, Math.floor(Number(horas) || 0)));
  const precos = new Map((custos?.linhas ?? []).map((l) => [`${l.kind}:${l.id}`, l.preco]));
  const linhas = [
    ...(estoque?.bolas ?? []).map((b) => ({ ...b, kind: 'ball' })),
    ...(estoque?.pocoes ?? []).map((p) => ({ ...p, kind: 'item' })),
    ...(estoque?.revives ?? []).map((p) => ({ ...p, kind: 'item' })),
  ].filter((x) => x.gastoH > 0).map((x) => {
    const precisa = Math.ceil(x.gastoH * h);
    const falta = Math.max(0, precisa - (Number(x.qtd) || 0));
    const preco = precos.get(`${x.kind}:${x.id}`) ?? null;
    return { kind: x.kind, id: x.id, nome: x.nome, precisa, tem: Number(x.qtd) || 0, falta, custo: falta && preco ? falta * preco : 0 };
  });
  return { horas: h, linhas, custo: linhas.reduce((s, l) => s + l.custo, 0) };
}

const lerJson = async (armazem, chave, padrao) => {
  try {
    const c = await armazem.ler(chave);
    return c?.texto ? JSON.parse(c.texto) : padrao;
  } catch { return padrao; }
};

export class ExtrasDoApp {
  constructor(ctl) {
    this.ctl = ctl;
    this.at = normalizarAtividade(null);
    this.atMudou = false;
  }

  async carregar() {
    this.at = normalizarAtividade(await lerJson(this.ctl.armazem, CHAVE_ATIVIDADE, null));
  }

  // ---------- Atividade ----------

  anotar(aviso) {
    const nick = nickDoAviso(aviso, [...this.ctl.hub.sessoes.keys()]);
    const antes = this.at;
    this.at = anotarAtividade(this.at, { ...aviso, nick }, this.ctl.agora());
    if (this.at !== antes) { this.atMudou = true; this.ctl.emit('atividade', { novos: naoVistos(this.at) }); }
  }

  atividade(nick = null) { return { lista: nick ? this.at.lista.filter((x) => x.nick === nick) : this.at.lista, novos: naoVistos(this.at), porConta: naoVistosPorConta(this.at) }; }

  /** Os avisos daquela conta foram vistos: o número em cima dela zera. */
  verConta(nick) {
    this.at = verConta(this.at, nick, this.ctl.agora());
    this.atMudou = true;
    this.ctl.emit('atividade', { novos: naoVistos(this.at) });
  }

  marcarVista() {
    this.at = { ...this.at, vistoEm: this.ctl.agora() };
    this.atMudou = true;
    this.ctl.emit('atividade', { novos: 0 });
  }

  async salvar() {
    if (!this.atMudou) return;
    this.atMudou = false;
    try { await this.ctl.armazem.gravar(CHAVE_ATIVIDADE, JSON.stringify(this.at)); } catch (e) { this.atMudou = true; this.ctl.log(`Atividade: não gravou (${e.message})`); }
  }

  // ---------- detalhes da conta ----------

  bonus(s, cat, base) {
    const b = bonusDeXp(s.conta, { analyser: this.ctl.caca.jogo?.mod?.analyser, tiposBoost: cat.tiposBoost ?? [] }, this.ctl.agora());
    const extra = bonusNaoIdentificado({ medido: s.xpDaHuntAtual?.(), xpBase: base?.xp, bonusTreinador: b.treinador });
    return extra ? { treinador: b.treinador * extra.mult, pokemon: b.pokemon * extra.mult, itens: [...b.itens, extra] } : b;
  }

  detalhe(nick) {
    const { hub, caca } = this.ctl;
    const s = hub.sessoes.get(nick);
    if (!s?.conta) return { ok: false, motivo: 'a conta ainda não mandou o estado' };
    const agora = this.ctl.agora();
    const conta = s.conta;
    const m = s.metricas ?? {};
    const horas = s.msOnline(agora) / 3_600_000;
    const cat = caca.catalogos(nick);
    const base = caca.xpBaseDaHunt(nick, conta.huntSlug);
    const bonus = this.bonus(s, cat, base);
    const ritmo = s.resumo().ritmo;
    return {
      ok: true,
      nick,
      horas,
      ritmo,
      contagem: { abates: Number(m.abates) || 0, capturas: Number(m.capturas) || 0, shinies: Number(m.shinies) || 0, shiniesVistos: Number(m.shiniesVistos) || 0, desmaios: Number(m.desmaios) || 0 },
      xp: xpDetalhado({ conta, metricas: m, horas, xpBase: base?.xp ?? null, bonus }),
      painel: painelDaConta({ conta, ritmo, catalogos: cat, hunt: base, modInicial: caca.jogo?.mod?.inicial }),
      custos: custosDaSessao({ metricas: m, catalogos: cat, horas }),
      estoque: inventario(conta, cat, m, horas, agora),
      capturas: (s.capturas ?? []).slice(0, 5).map((c) => ({ em: c.em, nome: c.nome, nivel: c.nivel, shiny: c.shiny })),
    };
  }

  // ---------- Meus pokémons para farm ----------

  /** A melhor hunt liberada em XP/h e em ouro/h para o ativo, a equipe e os de maior nível (até 20). */
  async ranking(nick, aoProgresso = null) {
    const s = this.ctl.hub.sessoes.get(nick);
    if (!s?.conta) return { ok: false, erro: 'A conta ainda não mandou o estado do jogo.' };
    try {
      const r = await this.ctl.caca.ranking({
        nick, conta: s.conta, limite: 20,
        medidor: (slug, pk) => s.ritmoMedido(slug, pk), metricas: s.metricas,
        aoPokemon: (feitos, total) => aoProgresso?.(feitos, total),
        aoPasso: () => this.ctl.esperar(0),
      });
      if (r.erro) return { ok: false, erro: r.erro };
      return { ok: true, ...r };
    } catch (erro) {
      this.ctl.log(`Meus pokémons para farm: ${erro.message}`);
      return { ok: false, erro: `Não deu para calcular: ${erro.message}` };
    }
  }

  /** Chance de captura e de shiny na hunt de agora (carrega os dados do jogo na primeira vez). */
  async chances(nick) {
    const s = this.ctl.hub.sessoes.get(nick);
    if (!s?.conta) return { erro: 'A conta ainda não mandou o estado do jogo.' };
    try {
      return await this.ctl.caca.chancesAgora({ nick, conta: s.conta, metricas: s.metricas, agora: this.ctl.agora() });
    } catch (e) { return { erro: `Não deu para calcular: ${e.message}` }; }
  }

  ausencia(nick, horas) {
    const d = this.detalhe(nick);
    if (!d.ok) return d;
    return { ok: true, ...planoDaAusencia(d.estoque, d.custos, horas) };
  }

  // ---------- automações do jogo ----------

  catalogoDeAutomacoes(nick) {
    const cat = this.ctl.caca.catalogos(nick);
    return { catalogoBolas: cat.catalogoBolas ?? [], itens: [...(cat.itens?.itensDoJogo ?? []), ...(Array.isArray(cat.itens?.itensNossos) ? cat.itens.itensNossos : [])], agora: this.ctl.agora() };
  }

  automacoes(nick) {
    const s = this.ctl.hub.sessoes.get(nick);
    if (!s?.conta) return { ok: false, motivo: 'a conta ainda não mandou o estado' };
    return { ok: true, online: s.status === 'online', ...estadoAutomacoes(s.conta, this.catalogoDeAutomacoes(nick)) };
  }

  /** Só do seu toque. Confere o pedido, manda o auto.set inteiro (como a tela oficial) e espera o jogo aplicar. */
  async mudarAutomacoes(nick, pedido) {
    const s = this.ctl.hub.sessoes.get(nick);
    if (!s?.conta) return { ok: false, motivo: 'a conta ainda não mandou o estado' };
    const atual = estadoAutomacoes(s.conta, this.catalogoDeAutomacoes(nick));
    const validos = { bolas: new Set(atual.bolas.map((b) => b.id)), revives: new Set(atual.revive.itens.map((i) => i.id)), pocoes: new Set(atual.pocao.itens.map((i) => i.id)) };
    const c = conferirMudanca(pedido, { vip: atual.vip.ativo, validos });
    if (!c.ok) return c;
    const enviadoEm = this.ctl.agora();
    const d = this.ctl.hub.comando(nick, pacoteAutoSet(s.conta.automation, c.patch));
    if (!d.ok) return { ok: false, motivo: d.motivo === 'conta não está online' ? 'a conta não está online (com a tela do jogo aberta, mude por lá)' : d.motivo };
    for (let i = 0; i < 12; i++) {
      await this.ctl.esperar(400);
      const a = s.conta?.automation ?? {};
      if (Object.entries(c.patch).every(([k, v]) => JSON.stringify(a[k]) === JSON.stringify(v))) {
        this.ctl.log(`${nick}: automações do jogo mudadas pelo app (${Object.keys(c.patch).join(', ')})`);
        return { ok: true, ...this.automacoes(nick) };
      }
      if (s.ultimoAviso && s.ultimoAviso.em >= enviadoEm) return { ok: false, motivo: `o jogo recusou: ${s.ultimoAviso.texto || 'sem motivo informado'}` };
    }
    return { ok: true, pendente: true, ...this.automacoes(nick) };
  }
}
