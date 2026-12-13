import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vigia, condicoesDoHub, normalizarPrefs } from '../nucleo/avisos.js';

const MIN = 60_000;

test('conta: queda curta não avisa; queda longa avisa uma vez e avisa a volta', () => {
  const v = new Vigia();
  const cond = (status) => condicoesDoHub({ contas: [{ nick: 'T', status, motivo: 'caiu' }] });
  assert.deepEqual(v.verificar(cond('online'), 0), []);
  assert.deepEqual(v.verificar(cond('reconectando'), 1 * MIN), []);
  assert.deepEqual(v.verificar(cond('online'), 2 * MIN), []); // voltou antes dos 3 min: nada
  assert.deepEqual(v.verificar(cond('reconectando'), 3 * MIN), []);
  const a = v.verificar(cond('reconectando'), 6 * MIN);
  assert.equal(a.length, 1);
  assert.match(a[0].titulo, /fora do ar/);
  assert.deepEqual(v.verificar(cond('reconectando'), 7 * MIN), []); // não repete
  const volta = v.verificar(cond('online'), 8 * MIN);
  assert.equal(volta.length, 1);
  assert.match(volta[0].titulo, /voltou/);
});

test('conta aberta em outro lugar avisa na hora; tela do jogo aberta (pausada) não avisa', () => {
  const v = new Vigia();
  assert.equal(v.verificar(condicoesDoHub({ contas: [{ nick: 'T', status: 'pausada' }] }), 0).length, 0);
  assert.equal(v.verificar(condicoesDoHub({ contas: [{ nick: 'T', status: 'pausada' }] }), 60 * MIN).length, 0);
  assert.equal(v.verificar(condicoesDoHub({ contas: [{ nick: 'T', status: 'aberta-em-outro-lugar' }] }), 61 * MIN).length, 1);
});

test('estoque: avisa abaixo de 30 min e só rearma acima de 1 h (sem ficar piscando)', () => {
  const v = new Vigia();
  const cond = (h, auto = false) => condicoesDoHub({ extras: { T: { estoque: { pocoes: { horasRestantes: h }, bolas: { horasRestantes: 10 }, autoPocao: auto } } } });
  assert.equal(v.verificar(cond(0.4), 0).length, 1);
  assert.equal(v.verificar(cond(0.6), 1).length, 0); // entre 0,5 e 1 h: não rearma
  assert.equal(v.verificar(cond(0.4), 2).length, 0);
  assert.equal(v.verificar(cond(1.5), 3).length, 0); // rearmou
  assert.equal(v.verificar(cond(0.3), 4).length, 1);
  assert.equal(new Vigia().verificar(cond(0.2, true), 0).length, 0); // reabastecer ligado: não avisa
});

test('bônus de live: avisa quando fica pronto e de novo quando muda o que está pronto', () => {
  const v = new Vigia();
  const live = (prontos) => ({ plataforma: 'twitch', escolha: { canal: 'auto' }, canal: 'x', resgate: ['xp', 'captura', 'shiny'].map((t) => ({ tipo: t, pronto: prontos.includes(t) })) });
  assert.equal(v.verificar(condicoesDoHub({ lives: [live([])] }), 0).length, 0);
  const a = v.verificar(condicoesDoHub({ lives: [live(['xp'])] }), 1);
  assert.equal(a.length, 1);
  assert.match(a[0].texto, /XP/);
  assert.equal(v.verificar(condicoesDoHub({ lives: [live(['xp'])] }), 2).length, 0);
  assert.equal(v.verificar(condicoesDoHub({ lives: [live(['xp', 'shiny'])] }), 3).length, 1);
  // bônus ativo (já resgatado) não conta como pronto
  const ativo = { plataforma: 'kick', canal: 'y', resgate: [{ tipo: 'xp', pronto: true, ativoAte: 5 }] };
  assert.equal(new Vigia().verificar(condicoesDoHub({ lives: [ativo] }), 0).length, 0);
});

test('live sem substituta avisa depois de 5 min; desligada não avisa', () => {
  const v = new Vigia();
  const c = condicoesDoHub({ lives: [{ plataforma: 'kick', escolha: { canal: 'auto' }, canal: null }, { plataforma: 'kick', escolha: { canal: 'off' }, canal: null }] });
  assert.equal(v.verificar(c, 0).length, 0);
  const a = v.verificar(c, 5 * MIN);
  assert.equal(a.length, 1);
  assert.match(a[0].titulo, /lugar 1/);
});

test('avisados do disco não repetem ao reabrir; somem quando a condição some', () => {
  const extras = { T: { relogios: [{ grupo: 'Chocadeira', nome: '1 slot livre', livre: true }] } };
  const v1 = new Vigia();
  assert.equal(v1.verificar(condicoesDoHub({ extras }), 0).length, 1);
  const v2 = new Vigia({ avisados: v1.avisados });
  assert.equal(v2.verificar(condicoesDoHub({ extras: {} }), 1).length, 0); // 1ª rodada sem estado: guarda
  assert.equal(v2.verificar(condicoesDoHub({ extras }), 2).length, 0); // ainda avisado
  v2.verificar(condicoesDoHub({ extras: { T: { relogios: [] } } }), 3); // pôs o ovo
  assert.equal(v2.verificar(condicoesDoHub({ extras }), 4).length, 1); // vagou de novo: avisa
});

test('evento acabando e preferências', () => {
  const v = new Vigia();
  const ev = (falta) => condicoesDoHub({ agora: 0, extras: { T: { relogios: [{ grupo: 'Evento', nome: 'Evento', ate: falta, detalhe: 'XP treinador +150%' }] } } });
  assert.equal(v.verificar(ev(60 * MIN), 0).length, 0);
  assert.equal(v.verificar(ev(10 * MIN), 1).length, 1);
  const p = normalizarPrefs({ avisos: { tipos: { bonus: false } }, bandeja: { abrirComWindows: true } });
  assert.equal(p.avisos.tipos.bonus, false);
  assert.equal(p.avisos.tipos.conta, true);
  assert.equal(p.bandeja.fecharParaBandeja, true);
  assert.equal(p.bandeja.abrirComWindows, true);
});

test('Lives: aviso quando uma conta secundária aparece vinculada (vinculo secundaria)', async () => {
  const { condicoesDoHub } = await import('../nucleo/avisos.js');
  const contas = [
    { nick: 'Principal', status: 'online', principal: true, vinculos: { twitch: true, kick: true } },
    { nick: 'Reserva', status: 'online', principal: false, vinculos: { twitch: false, kick: true } },
  ];
  const v = condicoesDoHub({ contas }).filter((x) => x.chave.startsWith('vinculo:'));
  assert.deepEqual(v.filter((x) => x.ativo).map((x) => x.chave), ['vinculo:Reserva:kick']);
  assert.equal(v.find((x) => x.ativo).tipo, 'lives');
});

test('Estoque: aviso de revives acabando com o revive automático do jogo ligado (revives acabando)', async () => {
  const { condicoesDoHub } = await import('../nucleo/avisos.js');
  const extras = (qtd, reabRevive = false) => ({ A: { estoque: { revives: { qtd }, reviveNoJogo: true, reabRevive } } });
  const ativo = (ex) => condicoesDoHub({ contas: [{ nick: 'A', status: 'online' }], extras: ex }).find((x) => x.chave === 'estoque:A:revives')?.ativo;
  assert.equal(ativo(extras(0)), true);
  assert.equal(ativo(extras(5)), true);
  assert.equal(ativo(extras(30)), false);
  assert.equal(ativo(extras(0, true)), false, 'reabastecer cuida');
});
