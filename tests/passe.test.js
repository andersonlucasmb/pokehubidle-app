import test from 'node:test';
import assert from 'node:assert/strict';
import { PasseAuto, avisoDoResgate, situacaoDoPasse, textoDoPremio } from '../nucleo/passe-auto.js';
import { Guardiao } from '../nucleo/guardiao.js';
import { normalizarPrefs } from '../nucleo/avisos.js';

const DIA = 86_400_000;
const agora = Date.UTC(2026, 11, 8, 15); // 12:00 em Brasília
const hoje = Math.floor((agora - 3 * 3_600_000) / DIA);
// Módulo de mentira com a mesma forma do do jogo (os números aqui são inventados para o teste).
const mod = {
  PASSE_DIAS: 30, PASSE_NIVEL_MIN: 10,
  estadoDoPasse: ({ passe }) => ({ degrau: passe.ultimo === hoje ? passe.degrau : passe.degrau + 1, jaPegouHoje: passe.ultimo === hoje, quebrou: false, vipAtivo: false, vipPendenteHoje: !!passe.vipPendente, viradaEm: (hoje + 1) * DIA + 3 * 3_600_000, total: 9, ciclos: 0 }),
  degrauDaTrilha: (d) => ({ dia: d, free: [{ tipo: 'coins', qtd: 100 }], vip: [{ tipo: 'vip', dias: 2 }], bau: d === 7 }),
  TRILHA: [{ dia: 6 }, { dia: 7, bau: true }, { dia: 14, bau: true }, { dia: 30, bau: true }],
};

test('Passe: situação pelo módulo do jogo, com prêmio de hoje e próximos baús', () => {
  const s = situacaoDoPasse({ level: 50, passe: { ultimo: hoje - 1, degrau: 6 } }, mod, agora);
  assert.equal(s.degrau, 7);
  assert.equal(s.pendente, true);
  assert.equal(s.hoje.bau, true);
  assert.deepEqual(s.baus.map((b) => [b.dia, b.emDias]), [[7, 0], [14, 7], [30, 23]], 'baú de hoje conta enquanto não resgatou');
  const pego = situacaoDoPasse({ level: 50, passe: { ultimo: hoje, degrau: 7 } }, mod, agora);
  assert.equal(pego.pendente, false);
  assert.deepEqual(pego.baus.map((b) => b.dia), [14, 30]);
  assert.equal(situacaoDoPasse({ level: 9, passe: {} }, mod, agora).pendente, false, 'abaixo do nível 10 não resgata');
  assert.equal(situacaoDoPasse({ level: 50, passe: { ultimo: hoje, degrau: 7, vipPendente: true } }, mod, agora).pendente, true, 'Premium comprado depois do resgate do dia');
});

test('Passe: sem o módulo do jogo, decide pelo estado da conta (e um módulo com erro não derruba)', () => {
  const s = situacaoDoPasse({ level: 20, passe: { ultimo: hoje - 1, degrau: 3 } }, null, agora);
  assert.deepEqual([s.degrau, s.jaPegouHoje, s.pendente, s.hoje], [4, false, true, null]);
  assert.equal(situacaoDoPasse({ level: 20, passe: { ultimo: hoje - 5, degrau: 3 } }, null, agora).quebrou, true);
  assert.equal(situacaoDoPasse({ level: 20, passe: { ultimo: hoje, degrau: 3 } }, null, agora).pendente, false);
  const quebrado = { ...mod, estadoDoPasse: () => { throw new Error('x'); }, degrauDaTrilha: () => { throw new Error('y'); } };
  assert.equal(situacaoDoPasse({ level: 20, passe: { ultimo: hoje - 1, degrau: 3 } }, quebrado, agora).pendente, true);
});

test('Passe: espera sorteada, um pedido, confirmação e pausa depois de 3 recusas', () => {
  const p = new PasseAuto({ sortear: () => 0 }); // espera mínima: 1 min
  const conta = { level: 30, passe: { ultimo: hoje - 1, degrau: 2 } };
  assert.equal(p.passo('A', conta, { ligado: false, agora, mod }), null, 'desligado não faz nada');
  assert.equal(p.passo('A', conta, { ligado: true, agora, mod }), null, 'primeiro sorteia a espera');
  assert.equal(p.passo('A', conta, { ligado: true, agora: agora + 30_000, mod }), null);
  const r = p.passo('A', conta, { ligado: true, agora: agora + 61_000, mod });
  assert.deepEqual(r.enviar, { t: 'passe.resgatar' });
  assert.ok(r.log.includes('Dia 3'));
  assert.equal(p.passo('A', conta, { ligado: true, agora: agora + 70_000, mod }), null, 'esperando a confirmação');
  p.confirmar('A');
  assert.equal(p.passo('A', { level: 30, passe: { ultimo: hoje, degrau: 3 } }, { ligado: true, agora: agora + 80_000, mod }), null, 'resgatado: nada a fazer');
  // Recusas
  const q = new PasseAuto({ sortear: () => 0 });
  let t = agora;
  q.passo('B', conta, { ligado: true, agora: t, mod });
  let enviados = 0;
  let parou = null;
  for (let i = 0; i < 40 && !parou; i++) {
    t += 25_000;
    const x = q.passo('B', conta, { ligado: true, agora: t, mod });
    if (x?.enviar) enviados++;
    if (x?.parou) parou = x.parou;
  }
  assert.equal(enviados, 3);
  assert.ok(parou.includes('1 h'));
  assert.equal(q.passo('B', conta, { ligado: true, agora: t + 60_000, mod }), null, 'em pausa');
  assert.equal(q.passo('B', conta, { ligado: true, agora, mod, podeAgir: false }), null, 'tela do jogo aberta: não age');
});

test('Passe: o Guardião deixa só o resgate (comprar o Premium não passa)', () => {
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const ok = (m) => g.avaliar('Conta', m).ok;
  assert.equal(ok({ t: 'passe.resgatar' }), true);
  assert.equal(ok({ t: 'passe.resgatar', degrau: 3 }), false);
  assert.equal(ok({ t: 'passe.comprarVip' }), false);
});

test('Passe: textos dos prêmios, aviso do resgate e preferência desligada por padrão', () => {
  assert.equal(textoDoPremio({ tipo: 'coins', qtd: 250000 }), '250.000 de ouro');
  assert.equal(textoDoPremio({ tipo: 'bola', id: 4, qtd: 30 }, { nomeDaBola: () => 'Ultra Ball' }), 'Ultra Ball ×30');
  assert.equal(textoDoPremio({ tipo: 'boost', boost: 'shiny', horas: 3 }), 'Shiny Boost 3 h');
  assert.equal(textoDoPremio({ tipo: 'vip', dias: 3 }), '3 dias de VIP');
  const a = avisoDoResgate('Ana', { degrau: 30, premios: [{ trilha: 'free', tipo: 'coins', qtd: 5 }, { trilha: 'vip', tipo: 'vip', dias: 7 }], fechouCiclo: true });
  assert.equal(a.tipo, 'passe');
  assert.ok(a.titulo.includes('Dia 30'));
  assert.ok(a.texto.includes('7 dias de VIP (Premium)') && a.texto.includes('recomeça'));
  assert.equal(avisoDoResgate('Ana', {}), null);
  assert.equal(normalizarPrefs({}).passe.ligado, false);
  assert.equal(normalizarPrefs({ passe: { ligado: true } }).passe.ligado, true);
});

test('Passe Premium por conta: separado do VIP, até quando vale, até que dia cobre e aviso 24 h antes', async () => {
  const { condicoesDoPremium } = await import('../nucleo/passe-auto.js');
  const { relogiosDaConta } = await import('../nucleo/relogios.js');
  const { bonusDeXp } = await import('../nucleo/conta-extras.js');
  const { infoVip } = await import('../nucleo/automacoes.js');
  const ate = agora + 2 * DIA;
  const s = situacaoDoPasse({ level: 50, passe: { ultimo: hoje - 1, degrau: 2, vipAte: ate } }, { ...mod, estadoDoPasse: (p) => ({ ...mod.estadoDoPasse(p), vipAtivo: true, alcanceVip: 5 }) }, agora);
  assert.deepEqual([s.premium, s.premiumAte, s.premiumAteDia, s.premiumVenceuEm], [true, ate, 5, null]);
  const venceu = situacaoDoPasse({ level: 50, passe: { vipAte: agora - DIA } }, null, agora);
  assert.deepEqual([venceu.premium, venceu.premiumAte, venceu.premiumVenceuEm], [false, null, agora - DIA]);
  assert.equal(situacaoDoPasse({ level: 50, passe: {} }, null, agora).premium, false);
  // Passe Premium não é VIP: nem bônus de XP, nem bola automática, nem relógio de VIP
  const conta = { passe: { vipAte: ate }, loja: {} };
  assert.equal(infoVip(conta, agora).ativo, false);
  assert.ok(!bonusDeXp(conta, {}, agora).itens.some((i) => i.nome === 'VIP'));
  const r = relogiosDaConta(conta, {}, agora).map((x) => x.nome);
  assert.ok(r.includes('Passe Premium') && !r.includes('VIP'), r.join(','));
  // Aviso
  const c = condicoesDoPremium([{ nick: 'Ana', premiumAte: agora + 3_600_000 }, { nick: 'Bia', premiumAte: agora + 3 * DIA }, { nick: 'Cid', premiumAte: null }], agora);
  assert.deepEqual(c.map((x) => [x.chave.split(':')[1], x.ativo]), [['Ana', true], ['Bia', false]]);
  assert.ok(c[0].texto.includes('nunca compra'));
});
