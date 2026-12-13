import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { MOSTRAR_VIDEO_PADRAO, escolherQualidadeKick, scriptQualidadeKick } from '../nucleo/lives-leves.js';

const KICK = ['1080p60', '720p60', '480p30', '360p30', '160p30'];

test('lives sem imagem é o padrão da 1.1.1', () => {
  assert.equal(MOSTRAR_VIDEO_PADRAO, false);
});

test('qualidade da Kick: a pedida quando existe', () => {
  assert.equal(escolherQualidadeKick(KICK, '160p'), '160p30');
  assert.equal(escolherQualidadeKick(KICK, '360p'), '360p30');
  assert.equal(escolherQualidadeKick(KICK, '720p'), '720p60');
  assert.equal(escolherQualidadeKick(['160p60', '160p30'], '160p'), '160p30'); // menos quadros primeiro
});

test('qualidade da Kick: sem a pedida, a maior abaixo dela; se nenhuma, a menor', () => {
  assert.equal(escolherQualidadeKick(['1080p60', '720p60', '360p30'], '480p'), '360p30');
  assert.equal(escolherQualidadeKick(['1080p60', '720p60', '480p30'], '160p'), '480p30');
});

test('qualidade da Kick: Auto (máxima), lista vazia ou estranha deixam a Kick decidir', () => {
  assert.equal(escolherQualidadeKick(KICK, 'maxima'), null);
  assert.equal(escolherQualidadeKick([], '160p'), null);
  assert.equal(escolherQualidadeKick(['source', 'audio_only'], '160p'), null);
  assert.equal(escolherQualidadeKick(null, '160p'), null);
});

// Página falsa do player da Kick: <video> com a árvore da React e o player IVS guardado num gancho.
function paginaFalsa({ comPlayer = true, nomes = KICK, auto = true } = {}) {
  const chamadas = [];
  let atual = null;
  let modoAuto = auto;
  const player = {
    getQualities: () => nomes.map((name) => ({ name })),
    getQuality: () => atual,
    isAutoQualityMode: () => modoAuto,
    setAutoQualityMode: (v) => { modoAuto = v; chamadas.push(['auto', v]); },
    setQuality: (q) => { atual = q; chamadas.push(['qualidade', q?.name]); },
  };
  const ganchos = { memoizedState: { algo: 1 }, next: { memoizedState: { current: comPlayer ? player : null }, next: null } };
  const pai = { memoizedState: ganchos, return: null, child: null, sibling: null };
  const fibra = { memoizedState: null, return: pai, child: null, sibling: null };
  const video = { __reactFiber$x1: fibra };
  return { contexto: vm.createContext({ document: { querySelector: (s) => (s === 'video' ? video : null) } }), chamadas };
}

test('script da Kick: acha o player pela React e põe 160p fora do automático', () => {
  const { contexto, chamadas } = paginaFalsa();
  const r = vm.runInContext(scriptQualidadeKick('160p'), contexto);
  assert.equal(r.ok, true);
  assert.equal(r.aplicada, '160p30');
  assert.deepEqual(chamadas, [['auto', false], ['qualidade', '160p30']]);
  // De novo: já está, não mexe.
  const r2 = vm.runInContext(scriptQualidadeKick('160p'), contexto);
  assert.equal(r2.jaEstava, true);
  assert.equal(chamadas.length, 2);
});

test('script da Kick: Auto volta ao automático da Kick', () => {
  const { contexto, chamadas } = paginaFalsa({ auto: false });
  const r = vm.runInContext(scriptQualidadeKick('maxima'), contexto);
  assert.equal(r.auto, true);
  assert.deepEqual(chamadas, [['auto', true]]);
});

test('script da Kick: sem player ou sem vídeo, só avisa (não mexe em nada)', () => {
  const sem = paginaFalsa({ comPlayer: false });
  const r = vm.runInContext(scriptQualidadeKick('160p'), sem.contexto);
  assert.equal(r.ok, false);
  assert.equal(sem.chamadas.length, 0);
  const vazio = vm.createContext({ document: { querySelector: () => null } });
  assert.equal(vm.runInContext(scriptQualidadeKick('160p'), vazio).ok, false);
});
