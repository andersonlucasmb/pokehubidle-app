// Tradução do app (inglês e espanhol): toda frase tem as duas línguas, com os mesmos {n} e {*}.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function carregar() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const f of ['web/i18n-dicionario.js', 'web/i18n-app.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  return ctx.window.I18N_DICIONARIO;
}
const marcas = (t) => (String(t).match(/\{n\}|\{\*\}/g) ?? []).sort().join(',');

test('as frases do app existem em inglês e espanhol, com as mesmas marcas', () => {
  const d = carregar();
  const fonte = fs.readFileSync('web/i18n-app.js', 'utf8');
  const chaves = [...fonte.matchAll(/^\s*\['((?:[^'\\]|\\.)*)',/gm)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(chaves.length > 200);
  for (const k of chaves) {
    for (const l of ['en', 'es']) {
      assert.ok(d[l][k], `${l} sem "${k}"`);
      assert.equal(marcas(d[l][k]), marcas(k), `${l} "${k}"`);
    }
  }
});

test('a tela carrega a tradução antes do app e o seletor de idioma não se traduz', () => {
  const h = fs.readFileSync('web/index.html', 'utf8');
  const i = (s) => h.indexOf(s);
  assert.ok(i('i18n-dicionario.js') < i('i18n-app.js') && i('i18n-app.js') < i('i18n.js"') && i('i18n.js"') < i('src="app.js"'));
  assert.match(h, /<select id="idioma" translate="no">/);
  assert.match(h, /id="registro" class="registro" translate="no"/);
});
