// A ponte do Android (plugin Java) tem tudo o que as telas chamam, e o app não tem mais versão de PC.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('ponte: as telas só chamam o que o Android tem', () => {
  const java = ler('android/app/src/main/java/io/pokehubidle/app/PokeHubPlugin.java');
  const doAndroid = new Set([...java.matchAll(/@PluginMethod\s+public void (\w+)\(/g)].map((m) => m[1]));
  const adaptador = ler('adaptadores/android/plataforma.js');
  const chamados = new Set([...adaptador.matchAll(/ponte\(\)\.(\w+)\(/g)].map((m) => m[1]).filter((n) => n !== 'addListener'));
  for (const n of chamados) assert.ok(doAndroid.has(n), `a tela chama ${n}, que o Android não tem`);
});

test('2.0: só celular (sem Electron, sem ponte de PC)', () => {
  assert.equal(existsSync(new URL('../desktop', import.meta.url)), false);
  const pkg = JSON.parse(ler('package.json'));
  assert.equal(pkg.devDependencies?.electron, undefined);
  assert.equal(pkg.main, undefined);
  const java = ler('android/app/src/main/java/io/pokehubidle/app/PokeHubPlugin.java');
  for (const n of ['monitor', 'flutuante', 'flutuanteDados', 'livesMemoria']) assert.ok(!java.includes(`public void ${n}(`), n);
  assert.ok(!/discord|telegram/i.test(java), 'o Android não fala mais com Discord nem Telegram');
  const plataforma = ler('adaptadores/android/plataforma.js');
  assert.ok(!/noPc|plataforma === 'pc'/.test(plataforma));
});
