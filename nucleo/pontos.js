// Contas puras dos pontos de canal (sem Electron, para dar para testar).

export function lerSaldo(texto) {
  if (texto == null) return null;
  const t = String(texto).trim().toLowerCase().replace(/\s+/g, ' ');
  const m = t.match(/(\d+(?:[.,]\d+)*)\s*(mil|k|m)?/);
  if (!m) return null;
  let base = m[1];
  const sufixo = m[2];
  if (sufixo) {
    base = base.replace(',', '.');
    const n = Number.parseFloat(base);
    return Math.round(n * (sufixo === 'm' ? 1_000_000 : 1000));
  }
  return Number.parseInt(base.replace(/[.,]/g, ''), 10);
}

// Pontos por hora na última hora medida (ou desde o começo, se tiver menos de 1 h).
export function pontosPorHora(amostras) {
  return ritmoDaLive(amostras)?.pontosH ?? null;
}

// O mesmo ritmo com o tamanho da janela medida (até 1 h): para saber se já dá para comparar com o esperado.
export function ritmoDaLive(amostras) {
  if (!Array.isArray(amostras) || amostras.length < 2) return null;
  const ultima = amostras.at(-1);
  const base = amostras.find((a) => ultima.em - a.em <= 3_600_000) ?? amostras[0];
  const horas = (ultima.em - base.em) / 3_600_000;
  if (horas < 5 / 60) return null;
  // Soma só as subidas: um resgate no meio derruba o saldo, mas não apaga o que foi ganho.
  const janela = amostras.filter((a) => a.em >= base.em);
  let ganho = 0;
  for (let i = 1; i < janela.length; i++) ganho += Math.max(0, janela[i].saldo - janela[i - 1].saldo);
  return { pontosH: Math.round(ganho / horas), horas };
}


// Leituras gravadas ([em, saldo]) das últimas 3 h, só o trecho contínuo mais recente: um buraco maior que
// `maxBuraco` (hub fechado) corta ali, para o ritmo não ser diluído pelo tempo em que ninguém assistia.
export function amostrasRecentes(historico, { agora = Date.now(), maxBuraco = 20 * 60_000, janela = 3 * 3_600_000 } = {}) {
  const h = Array.isArray(historico) ? historico : [];
  const saida = [];
  let depois = agora;
  for (let i = h.length - 1; i >= 0; i--) {
    const [em, saldo] = h[i] ?? [];
    if (!Number.isFinite(em) || !Number.isFinite(saldo) || depois - em > maxBuraco || agora - em > janela) break;
    saida.unshift({ em, saldo });
    depois = em;
  }
  return saida;
}
