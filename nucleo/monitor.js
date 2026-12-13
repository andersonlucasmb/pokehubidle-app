// Monitor: CPU e memória do PC e do hub, separado por parte (contas, Twitch, Kick e o próprio hub). Sem Electron:
// recebe as métricas do app.getAppMetrics() e quem é cada processo.

export const PARTES = [
  ['contas', 'Tela do jogo (Ver o jogo)'],
  ['twitch', 'Twitch'],
  ['kick', 'Kick'],
  ['hub', 'Hub (janela, conexões das contas e sistema)'],
];
export const AMOSTRAS_MAX = 60; // 5 min com uma leitura a cada 5 s

/**
 * metricas: [{ pid, type, cpu: { percentCPUUsage }, memory: { workingSetSize (KB) } }]
 * dono: Map(pid → 'contas' | 'twitch' | 'kick'); o resto é do hub. As contas jogam por conexão direta, sem
 * página, dentro do processo principal do hub: por isso "contas" é só a tela do jogo, quando está aberta.
 */
export function porParte(metricas, dono = new Map(), { nucleos = 1 } = {}) {
  const r = Object.fromEntries(PARTES.map(([p]) => [p, { mb: 0, cpu: 0 }]));
  for (const m of Array.isArray(metricas) ? metricas : []) {
    const parte = dono.get(m.pid) ?? 'hub';
    const alvo = r[parte] ?? r.hub;
    alvo.mb += (Number(m.memory?.workingSetSize) || 0) / 1024;
    // percentCPUUsage é de um núcleo; dividir pelos núcleos dá a fatia do PC inteiro.
    alvo.cpu += (Number(m.cpu?.percentCPUUsage) || 0) / Math.max(1, nucleos);
  }
  for (const v of Object.values(r)) { v.mb = Math.round(v.mb); v.cpu = Math.round(v.cpu * 10) / 10; }
  const total = { mb: Object.values(r).reduce((s, v) => s + v.mb, 0), cpu: Math.round(Object.values(r).reduce((s, v) => s + v.cpu, 0) * 10) / 10 };
  return { partes: r, total };
}

/** CPU do PC inteiro (%) entre duas leituras de os.cpus(). */
export function cpuDoSistema(antes, agora) {
  if (!Array.isArray(antes) || !Array.isArray(agora) || antes.length !== agora.length || !agora.length) return null;
  let ocioso = 0;
  let total = 0;
  for (let i = 0; i < agora.length; i++) {
    const a = antes[i].times;
    const b = agora[i].times;
    const t = (b.user - a.user) + (b.nice - a.nice) + (b.sys - a.sys) + (b.idle - a.idle) + (b.irq - a.irq);
    total += t;
    ocioso += b.idle - a.idle;
  }
  return total > 0 ? Math.round((1 - ocioso / total) * 1000) / 10 : null;
}

/** Junta uma leitura no histórico curto (para o gráfico). */
export function anotarAmostra(lista, amostra) {
  return [...(lista ?? []), amostra].slice(-AMOSTRAS_MAX);
}
