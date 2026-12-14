// Texto da página de versões no GitHub: as Novidades da versão do package.json (as mesmas que o app mostra).
// Uso: node ferramentas/notas-da-versao.mjs [tag]  — com a tag, confere que ela é a versão do package.json.
import { readFileSync } from 'node:fs';
import { NOVIDADES_APP } from '../nucleo/app/versoes.js';

const versao = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const tag = process.argv[2];
if (tag && tag.replace(/^v/, '') !== versao) {
  console.error(`A tag ${tag} não é a versão do package.json (${versao}). Suba a versão antes de criar a tag.`);
  process.exit(1);
}
const n = NOVIDADES_APP.find((x) => x.versao === versao);
const linhas = [
  `## PokeHubIdle ${versao}`,
  '',
  ...(n ? n.itens.map((t) => `- ${t}`) : ['- Correções e melhorias.']),
  '',
  '### Como instalar',
  '',
  `1. Baixe o arquivo \`PokeHubIdle-${versao}.apk\` abaixo, no celular.`,
  '2. Abra o arquivo e confirme a instalação (o Android pode pedir para permitir instalar deste navegador).',
  '3. Por cima da versão anterior assinada, as contas e os ajustes continuam lá.',
  '',
  'Confira o SHA-256 do APK no arquivo `SHA256SUMS.txt`.',
];
console.log(linhas.join('\n'));
