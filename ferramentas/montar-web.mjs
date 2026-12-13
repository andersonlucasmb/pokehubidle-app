// Monta a pasta www/ que vai dentro do app: as telas (web/), o núcleo (nucleo/) e a ponte do Android
// (adaptadores/android/), sem empacotador.
// A WebView do Android roda módulos ES direto, do mesmo jeito que o Node.

import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const www = join(raiz, 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
cpSync(join(raiz, 'web'), www, { recursive: true });
cpSync(join(raiz, 'nucleo'), join(www, 'nucleo'), { recursive: true });
cpSync(join(raiz, 'adaptadores', 'android'), join(www, 'adaptadores', 'android'), { recursive: true });
const versao = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')).version;
writeFileSync(join(www, 'versao.js'), `export const VERSAO = '${versao}';\n`);
console.log(`www/ montada (versão ${versao})`);
