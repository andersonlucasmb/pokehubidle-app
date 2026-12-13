// Conexão com o jogo no Node e no Electron: o pacote ws, com o Origin e o User-Agent do jogo.
// Importar este arquivo registra a conexão padrão das sessões.

import WebSocket from 'ws';
import { definirSocketPadrao } from '../../nucleo/sessao.js';

export function socketNode(url, { origem, userAgent } = {}) {
  return new WebSocket(url, { headers: { Origin: origem, ...(userAgent ? { 'User-Agent': userAgent } : {}) } });
}

definirSocketPadrao(socketNode);
