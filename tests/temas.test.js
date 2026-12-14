// Os seis temas (os mesmos do hub do PC): todo par de texto e fundo que as telas do app usam lê bem
// (WCAG 2.1: 4,5 para texto, 3 para título grande, 7 para o visor), e o seletor de Ajustes tem os seis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lum = (hex) => {
  const h = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const vars = (bloco) => Object.fromEntries([...bloco.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]));

const css = readFileSync('web/tema.css', 'utf8');
const base = vars(css.match(/^:root\s*{([^}]*)}/m)[1]);
const blocos = Object.fromEntries([...css.matchAll(/:root\[data-tema="([\w-]+)"\]\s*{([^}]*)}/g)].map((m) => [m[1], { ...base, ...vars(m[2]) }]));
const TEMAS = { pokeidle: base, ...blocos };

// [texto, fundo, mínimo, onde aparece no app]
const PARES = [
  ['texto', 'petroleo-fundo', 4.5, 'texto nos cartões'],
  ['texto-suave', 'petroleo-fundo', 4.5, 'linhas secundárias dos cartões'],
  ['texto', 'petroleo', 4.5, 'resumo no topo (madeira)'],
  ['texto', 'petroleo-claro', 4.5, 'teclas, campos e chips'],
  ['texto-suave', 'petroleo-claro', 4.5, 'abas não escolhidas'],
  ['tinta', 'lcd', 7, 'números do visor'],
  ['tinta-suave', 'lcd', 4.5, 'rótulos do visor'],
  ['ganho-lcd', 'lcd', 4.5, 'ouro por hora no visor'],
  ['ambar', 'petroleo-fundo', 4.5, 'nomes das contas e títulos dos cartões'],
  ['ambar', 'petroleo', 3, 'título PokeHubIdle no topo'],
  ['sobre-ambar', 'ambar', 4.5, 'aba escolhida e botão Conectar'],
  ['sobre-primario', 'primario-a', 4.5, 'botão principal (cima)'],
  ['sobre-primario', 'primario-b', 4.5, 'botão principal (baixo)'],
  ['verde', 'petroleo-fundo', 4.5, 'online e valores bons'],
  ['verde', 'petroleo-claro', 4.5, 'chips verdes'],
  ['vermelho-texto', 'petroleo-claro', 4.5, 'conta caída e estoque acabando'],
];

test('o app tem os seis temas do hub, e o seletor e o tema.js também', () => {
  assert.deepEqual(Object.keys(TEMAS).sort(), ['atual', 'campeonato', 'mistica', 'pokebola', 'pokeidle', 'pokeidle-escuro']);
  const html = readFileSync('web/index.html', 'utf8');
  const js = readFileSync('web/tema.js', 'utf8');
  for (const t of Object.keys(TEMAS)) {
    assert.match(html, new RegExp(`data-tema="${t}"`), `seletor sem ${t}`);
    assert.match(js, new RegExp(`'${t}'`), `tema.js sem ${t}`);
  }
});

for (const [nome, t] of Object.entries(TEMAS)) {
  test(`tema ${nome}: texto legível em todo fundo`, () => {
    for (const [a, b, min, onde] of PARES) {
      assert.ok(t[a] && t[b], `${nome}: falta --${a} ou --${b}`);
      const c = contraste(t[a], t[b]);
      assert.ok(c >= min, `${nome}: ${onde} (--${a} sobre --${b}) tem ${c.toFixed(2)}, precisa ${min}`);
    }
  });
}
