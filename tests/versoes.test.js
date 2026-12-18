// Versões do app: toda versão do package.json tem Novidades, a leitura da última versão no GitHub só aceita
// a página do projeto, e o app só fala com o GitHub por esse endereço exato.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOVIDADES_APP, PAGINA_VERSOES, ULTIMA_VERSAO, compararVersoes, haVersaoNova, lerUltimaVersao, novidadesDoApp } from '../nucleo/app/versoes.js';

const versao = JSON.parse(readFileSync('package.json', 'utf8')).version;

test('a versão do package.json está nas Novidades, e a lista vai da mais nova para a mais velha', () => {
  assert.ok(NOVIDADES_APP.some((n) => n.versao === versao), `falta ${versao} em NOVIDADES_APP`);
  for (let i = 1; i < NOVIDADES_APP.length; i++) assert.equal(compararVersoes(NOVIDADES_APP[i - 1].versao, NOVIDADES_APP[i].versao), 1);
});

test('Novidades aparecem uma vez depois de atualizar; na primeira instalação, não', () => {
  assert.deepEqual(novidadesDoApp(null, '1.0.0').mostrar, []);
  const n = novidadesDoApp('0.8.0', '1.0.0');
  assert.deepEqual(n.mostrar.map((x) => x.versao), ['1.0.0', '0.10.0', '0.9.0']);
  assert.equal(n.gravar, '1.0.0');
  assert.deepEqual(novidadesDoApp('1.0.0', '1.0.0').mostrar, []);
});

test('última versão do GitHub: tag v1.2.3, e o link só pode ser a página do projeto', () => {
  assert.deepEqual(lerUltimaVersao({ tag_name: 'v1.2.3', html_url: `${PAGINA_VERSOES}/tag/v1.2.3` }), { versao: '1.2.3', url: `${PAGINA_VERSOES}/tag/v1.2.3`, apk: null, apkMB: null, publicadaEm: null });
  // 2.1: o APK da versão para baixar direto, só da própria página de versões.
  const comApk = lerUltimaVersao({ tag_name: 'v2.1.0', html_url: `${PAGINA_VERSOES}/tag/v2.1.0`, published_at: '2026-12-18T10:00:00Z', assets: [
    { name: 'SHA256SUMS.txt', browser_download_url: `${PAGINA_VERSOES}/download/v2.1.0/SHA256SUMS.txt` },
    { name: 'PokeHubIdle-2.1.0.apk', size: 9_437_184, browser_download_url: `${PAGINA_VERSOES}/download/v2.1.0/PokeHubIdle-2.1.0.apk` },
  ] });
  assert.equal(comApk.apk, `${PAGINA_VERSOES}/download/v2.1.0/PokeHubIdle-2.1.0.apk`);
  assert.equal(comApk.apkMB, 9);
  assert.equal(comApk.publicadaEm, Date.UTC(2026, 11, 18, 10));
  assert.equal(lerUltimaVersao({ tag_name: 'v2.1.0', assets: [{ name: 'PokeHubIdle-2.1.0.apk', browser_download_url: 'https://exemplo.com/x.apk' }] }).apk, null, 'endereço de fora não vale');
  assert.equal(lerUltimaVersao({ tag_name: 'v1.2.3', html_url: 'https://exemplo.com/apk' }).url, PAGINA_VERSOES);
  assert.equal(lerUltimaVersao({ tag_name: 'qualquer' }), null);
  assert.equal(haVersaoNova('1.0.0', { versao: '1.0.1' }), true);
  assert.equal(haVersaoNova('1.0.0', { versao: '1.0.0' }), false);
  assert.equal(haVersaoNova('1.0.0', null), false);
});

test('Android: o GitHub só pelo endereço exato da última versão, e só a página de versões abre', () => {
  const java = readFileSync('android/app/src/main/java/io/pokehubidle/app/PokeHubPlugin.java', 'utf8');
  assert.ok(java.includes(ULTIMA_VERSAO));
  assert.ok(java.includes(PAGINA_VERSOES));
  assert.match(java, /url\.equals\(ULTIMA_VERSAO\)/);
});
