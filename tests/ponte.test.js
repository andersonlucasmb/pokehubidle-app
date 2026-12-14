// A ponte tem os mesmos métodos no Android (plugin Java), no PC (Electron) e no que as telas chamam.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('ponte: Android, PC e preload têm os mesmos métodos, e as telas só chamam o que existe', () => {
  const java = ler('android/app/src/main/java/io/pokehubidle/app/PokeHubPlugin.java');
  const doAndroid = new Set([...java.matchAll(/@PluginMethod\s+public void (\w+)\(/g)].map((m) => m[1]));
  const principal = ler('desktop/principal.mjs');
  const blocoPc = principal.slice(principal.indexOf('const metodos = {'), principal.indexOf('export const NOMES_DA_PONTE'));
  const doPc = new Set([...blocoPc.matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]));
  const preload = ler('desktop/preload.cjs');
  const doPreload = new Set(JSON.parse(preload.match(/const NOMES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"')));
  assert.deepEqual([...doPc].sort(), [...doAndroid].sort(), 'PC e Android');
  assert.deepEqual([...doPreload].sort(), [...doAndroid].sort(), 'preload e Android');
  const adaptador = ler('adaptadores/android/plataforma.js');
  const chamados = new Set([...adaptador.matchAll(/ponte\(\)\.(\w+)\(/g)].map((m) => m[1]).filter((n) => n !== 'addListener'));
  for (const n of chamados) assert.ok(doAndroid.has(n), `a tela chama ${n}, que o Android não tem`);
});
