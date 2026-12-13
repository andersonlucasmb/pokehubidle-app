/* global document */
// Etapa 1: carrega o núcleo dentro da WebView e mostra se cada parte abriu.
import { VERSAO } from './versao.js';

const lista = document.getElementById('conferencia');
const linha = (texto, ok) => {
  const li = document.createElement('li');
  li.textContent = `${ok ? '✓' : '✗'} ${texto}`;
  li.className = ok ? 'ok' : 'falha';
  lista.append(li);
};

document.getElementById('versao').textContent = `Versão ${VERSAO}`;

const partes = [
  ['Guardião das regras', './nucleo/guardiao.js', (m) => typeof m.Guardiao === 'function'],
  ['Conexão leve das contas', './nucleo/sessao.js', (m) => typeof m.Sessao === 'function'],
  ['Orquestrador das contas', './nucleo/hub.js', (m) => typeof m.Hub === 'function'],
  ['Onde caçar', './nucleo/hunt/motor.js', (m) => typeof m.ranquear === 'function'],
  ['Reabastecer', './nucleo/reabastecer.js', (m) => Object.keys(m).length > 0],
  ['Avisos', './nucleo/avisos.js', (m) => Object.keys(m).length > 0],
  ['Lembrete de VPN', './nucleo/vpn.js', (m) => typeof m.avaliarVpn === 'function'],
];

for (const [nome, caminho, conferir] of partes) {
  try {
    linha(nome, conferir(await import(caminho)));
  } catch (erro) {
    linha(`${nome}: ${erro.message}`, false);
  }
}
