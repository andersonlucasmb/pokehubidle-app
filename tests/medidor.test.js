import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { Medidor } from '../nucleo/app/medidor.js';

const H = 3_600_000;
const MB = 1_048_576;

test('medidor: bateria por hora só fora da tomada; dados por rede; quedas do período', async () => {
  const armazem = armazemNaMemoria();
  const m = new Medidor({ armazem, agora: () => 0 });
  await m.comecar({ em: 0, bateria: 90, carregando: false, bytes: 1000 * MB, rede: 'wifi', quedas: { Ana: 2, Bia: 0 } });
  await m.anotar({ em: 2 * H, bateria: 80, carregando: false, bytes: 1010 * MB, rede: 'wifi', quedas: { Ana: 2, Bia: 1 } });
  await m.anotar({ em: 3 * H, bateria: 95, carregando: true, bytes: 1013 * MB, rede: 'celular', quedas: { Ana: 3, Bia: 1 } });
  await m.anotar({ em: 4 * H, bateria: 93, carregando: false, bytes: 1015 * MB, rede: 'celular', quedas: { Ana: 3, Bia: 1 } });
  const r = m.resumo();
  assert.equal(r.horas, 4);
  // Fora da tomada: 0–2 h (10%); 2–3 h e 3–4 h têm carregando numa ponta e não contam.
  assert.equal(r.bateria.horasFora, 2);
  assert.equal(r.bateria.porHora, 5);
  assert.equal(r.bateria.carregou, true);
  assert.equal(r.dados.wifiMB, 10);
  assert.equal(r.dados.celularMB, 5);
  assert.equal(r.dados.porHoraMB, 15 / 4);
  assert.deepEqual(r.quedas, { Ana: 1, Bia: 1 });
  // Volta do armazém (o app foi fechado e aberto de novo).
  const outro = new Medidor({ armazem });
  await outro.carregar();
  assert.equal(outro.medindo, true);
  assert.equal(outro.resumo().bateria.porHora, 5);
});

test('medidor: aparelho reiniciado não vira gasto negativo; parar fecha a medição', async () => {
  let t = 0;
  const m = new Medidor({ armazem: armazemNaMemoria(), agora: () => t });
  await m.comecar({ em: 0, bateria: 100, carregando: false, bytes: 500 * MB, rede: 'wifi', quedas: {} });
  await m.anotar({ em: H, bateria: 96, carregando: false, bytes: 504 * MB, rede: 'wifi', quedas: {} });
  await m.anotar({ em: 2 * H, bateria: 92, carregando: false, bytes: 3 * MB, rede: 'wifi', quedas: {} });
  t = 3 * H;
  const r = await m.parar({ em: 3 * H, bateria: 88, carregando: false, bytes: 6 * MB, rede: 'wifi', quedas: {} });
  assert.equal(r.medindo, false);
  assert.equal(r.dados.totalMB, 7, '4 MB antes do reinício + 3 MB depois');
  assert.equal(r.bateria.horasFora, 2, 'o trecho do reinício não entra');
  assert.equal(m.medindo, false);
  assert.equal(await m.anotar({ em: 4 * H, bateria: 80, bytes: 9 * MB }), null, 'parada não anota mais');
});

test('medidor: pouco tempo ainda não dá número por hora', async () => {
  const m = new Medidor({ armazem: armazemNaMemoria() });
  await m.comecar({ em: 0, bateria: 50, carregando: false, bytes: 0, rede: 'celular', quedas: {} });
  await m.anotar({ em: 10 * 60_000, bateria: 50, carregando: false, bytes: MB, rede: 'celular', quedas: {} });
  const r = m.resumo();
  assert.equal(r.bateria.porHora, null);
  assert.equal(r.dados.porHoraMB, null);
  assert.equal(r.dados.celularMB, 1);
});
