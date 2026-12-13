// Voltar à hunt depois de desmaiar: quando o time é nocauteado e o jogo leva a conta para o Centro Pokémon,
// o hub espera o "Voltar à hunt ao morrer" do próprio jogo; se ele não voltar (por exemplo, sem poção nem
// revive na bolsa), cura o time na Enfermeira Joy (de graça, o mesmo botão "Curar equipe") e manda de volta
// para a mesma hunt em que estava. Sem Electron e sem rede: devolve o que fazer, quem envia é o principal.
//
// Freios: só depois de um nocaute (nunca quando você foi ao Centro por conta própria), no máximo
// `maxPorHora` voltas por hora, e para de voltar se o time cair `pararCom.n` vezes em `pararCom.ms`
// (cada desmaio custa XP do treinador; a hunt está pesada demais ou falta poção).

import { ehTorre } from './torre-guerra.js';

export const PADRAO = Object.freeze({
  esperaJogoMs: 20_000, // tempo para o automático do jogo voltar sozinho
  esperaCuraMs: 8_000, // espera a confirmação "curado" antes de mandar para a hunt
  esperaVoltaMs: 15_000, // espera o estado mostrar a conta de volta na hunt
  maxPorHora: 4,
  pararCom: { n: 3, ms: 30 * 60_000 },
});

export class VoltaAposDesmaio {
  constructor(opcoes = {}) {
    this.o = { ...PADRAO, ...opcoes, pararCom: { ...PADRAO.pararCom, ...(opcoes.pararCom ?? {}) } };
    this.contas = new Map();
  }

  estado(nick) {
    let e = this.contas.get(nick);
    if (!e) {
      e = { ultimaHunt: null, fase: 'nada', morreuEm: 0, curarEm: 0, curadoEm: 0, voltaEm: 0, tentativas: 0, nocautes: [], voltas: [], parado: null };
      this.contas.set(nick, e);
    }
    return e;
  }

  /** A cada estado do jogo: lembra a hunt em que a conta está caçando. */
  anotarEstado(nick, conta) {
    const e = this.estado(nick);
    // Na Torre Eterna a conta não está numa hunt: o hub não volta para lá (entrar na Torre custa Boss Token)
    // e, se a equipe cair lá dentro, a subida acaba e o hub não mexe.
    e.naTorre = ehTorre(conta?.huntSlug) || !!conta?.torre;
    if (conta?.huntSlug && !conta.noCentro && !e.naTorre) {
      e.ultimaHunt = conta.huntSlug;
      // De volta à hunt (pelo jogo, pelo hub ou por você): se tinha parado, libera para o próximo nocaute.
      if (e.parado && e.fase === 'nada') { e.parado = null; e.nocautes = []; }
    }
  }

  /** Eventos de batalha: nocaute (vai ao Centro por morte) e cura na Joy. */
  anotarEvento(nick, ev, agora = Date.now()) {
    const e = this.estado(nick);
    if (ev?.k === 'centro' && ev.motivo === 'morte' && e.naTorre) {
      e.fase = 'nada'; // caiu na Torre: a subida acabou; voltar para a hunt é com você
    } else if (ev?.k === 'centro' && ev.motivo === 'morte') {
      e.nocautes = [...e.nocautes.filter((t) => agora - t <= this.o.pararCom.ms), agora];
      e.fase = 'esperandoJogo';
      e.morreuEm = agora;
      e.tentativas = 0;
    } else if (ev?.k === 'centro') {
      // Foi ao Centro de outro jeito (você clicou, desistiu, vitória na arena): o hub não mexe.
      if (e.fase !== 'curando' && e.fase !== 'voltando') e.fase = 'nada';
    } else if (ev?.k === 'curado') {
      e.curadoEm = agora;
    }
  }

  /** Libera depois de parar (você voltou à hunt por conta própria ou religou). */
  liberar(nick) {
    const e = this.estado(nick);
    e.parado = null;
    e.nocautes = [];
    e.fase = 'nada';
  }

  /**
   * O que fazer agora com a conta. Devolve null, { enviar: msg, log }, { parou: motivo } ou { voltou: slug }.
   * `conta`: estado do jogo. `ligado`: preferência do hub. `podeAgir`: conta online e sem tela do jogo aberta.
   */
  passo(nick, conta, { agora = Date.now(), ligado = true, podeAgir = true } = {}) {
    const e = this.estado(nick);
    if (!ligado || e.fase === 'nada') return null;
    if (!conta) return null;
    // A conta saiu do Centro (o jogo voltou sozinho, ou você mexeu): terminou.
    if (!conta.noCentro) {
      const voltou = e.fase === 'voltando' && conta.huntSlug === e.ultimaHunt;
      const slug = conta.huntSlug;
      e.fase = 'nada';
      return voltou ? { voltou: slug } : null;
    }
    if (e.parado) return null;
    if (!podeAgir) return null;
    if (conta.boss?.arena || conta.mistico || conta.safari?.dentro || conta.casa?.dentro) { e.fase = 'nada'; return null; }
    if (e.fase === 'esperandoJogo') {
      if (agora - e.morreuEm < this.o.esperaJogoMs) return null;
      if (!e.ultimaHunt) { e.fase = 'nada'; return { parou: 'não sei em que hunt a conta estava' } }
      const nocautes = e.nocautes.filter((t) => agora - t <= this.o.pararCom.ms).length;
      if (nocautes >= this.o.pararCom.n) {
        e.parado = `${nocautes} nocautes em ${Math.round(this.o.pararCom.ms / 60_000)} min`;
        e.fase = 'nada';
        return { parou: e.parado };
      }
      e.voltas = e.voltas.filter((t) => agora - t <= 3_600_000);
      if (e.voltas.length >= this.o.maxPorHora) {
        e.parado = `${e.voltas.length} voltas na última hora`;
        e.fase = 'nada';
        return { parou: e.parado };
      }
      e.fase = 'curando';
      e.curarEm = agora;
      return { enviar: { t: 'centro.curar' }, log: 'curando o time no Centro Pokémon (grátis)' };
    }
    if (e.fase === 'curando') {
      if (e.curadoEm < e.curarEm && agora - e.curarEm < this.o.esperaCuraMs) return null;
      e.fase = 'voltando';
      e.voltaEm = agora;
      e.voltas.push(agora);
      return { enviar: { t: 'hunt.select', slug: e.ultimaHunt }, log: `voltando para a hunt ${e.ultimaHunt}` };
    }
    if (e.fase === 'voltando') {
      if (agora - e.voltaEm < this.o.esperaVoltaMs) return null;
      if (++e.tentativas <= 1) {
        e.voltaEm = agora;
        return { enviar: { t: 'hunt.select', slug: e.ultimaHunt }, log: `tentando de novo voltar para ${e.ultimaHunt}` };
      }
      e.fase = 'nada';
      return { parou: 'o jogo não voltou para a hunt' };
    }
    return null;
  }

  resumo(nick) {
    const e = this.contas.get(nick);
    return e ? { fase: e.fase, parado: e.parado, ultimaHunt: e.ultimaHunt, voltasNaHora: e.voltas.length } : null;
  }
}
