// Medição do teste da noite: quanto o app gasta de bateria e de dados por hora, e quantas quedas
// as contas tiveram no período. A plataforma entrega a leitura do aparelho; aqui só se faz a conta.
//
// Amostra: { em, bateria (0–100), carregando, bytes (total do app desde que o aparelho ligou),
//            rede ('wifi' | 'celular' | 'nenhuma'), quedas: { nick: n } }
// A bateria só conta nos trechos fora da tomada; os dados de cada trecho vão para a rede do fim dele.

export const CHAVE_MEDICAO = 'medicao/atual.json';
const MAX_AMOSTRAS = 400;

export class Medidor {
  constructor({ armazem, agora = () => Date.now() }) {
    this.armazem = armazem;
    this.agora = agora;
    this.medicao = null; // { inicio, fim, amostras: [] }
  }

  async carregar() {
    try {
      const c = await this.armazem.ler(CHAVE_MEDICAO);
      this.medicao = c?.texto ? JSON.parse(c.texto) : null;
    } catch { this.medicao = null; }
    return this.medicao;
  }

  async salvar() {
    try { await this.armazem.gravar(CHAVE_MEDICAO, JSON.stringify(this.medicao)); } catch { /* sem armazém: fica na memória */ }
  }

  get medindo() { return !!this.medicao && !this.medicao.fim; }

  async comecar(amostra) {
    this.medicao = { inicio: this.agora(), fim: null, amostras: [{ ...amostra, em: amostra.em ?? this.agora() }] };
    await this.salvar();
    return this.resumo();
  }

  async anotar(amostra) {
    if (!this.medindo) return null;
    const lista = this.medicao.amostras;
    const ultima = lista.at(-1);
    const nova = { ...amostra, em: amostra.em ?? this.agora() };
    // Aparelho reiniciou (o contador de bytes voltou a zero): o trecho começa de novo a partir daqui.
    if (ultima && Number(nova.bytes) < Number(ultima.bytes)) nova.reinicio = true;
    lista.push(nova);
    if (lista.length > MAX_AMOSTRAS) lista.splice(1, lista.length - MAX_AMOSTRAS); // mantém a primeira
    await this.salvar();
    return this.resumo();
  }

  async parar(amostra) {
    if (!this.medindo) return this.resumo();
    if (amostra) await this.anotar(amostra);
    this.medicao.fim = this.agora();
    await this.salvar();
    return this.resumo();
  }

  resumo() {
    const m = this.medicao;
    if (!m?.amostras?.length) return null;
    const a = m.amostras;
    let msBateria = 0;
    let gastoBateria = 0;
    let carregou = false;
    const bytesPorRede = { wifi: 0, celular: 0, nenhuma: 0 };
    for (let i = 1; i < a.length; i++) {
      const x = a[i - 1];
      const y = a[i];
      if (y.reinicio) continue;
      const ms = Math.max(0, y.em - x.em);
      if (x.carregando || y.carregando) carregou = true;
      else if (Number.isFinite(x.bateria) && Number.isFinite(y.bateria)) {
        msBateria += ms;
        gastoBateria += Math.max(0, x.bateria - y.bateria);
      }
      const db = Math.max(0, Number(y.bytes) - Number(x.bytes));
      const rede = bytesPorRede[y.rede] != null ? y.rede : 'nenhuma';
      bytesPorRede[rede] += db;
    }
    const ultima = a.at(-1);
    const horas = Math.max(0, (ultima.em - a[0].em) / 3_600_000);
    const horasBateria = msBateria / 3_600_000;
    const mb = (b) => b / 1_048_576;
    const totalBytes = bytesPorRede.wifi + bytesPorRede.celular + bytesPorRede.nenhuma;
    const quedas = {};
    for (const [nick, n] of Object.entries(ultima.quedas ?? {})) {
      const antes = Number(a[0].quedas?.[nick]);
      quedas[nick] = Math.max(0, Number(n) - (Number.isFinite(antes) ? antes : 0));
    }
    return {
      medindo: !m.fim,
      inicio: m.inicio,
      fim: m.fim,
      horas,
      amostras: a.length,
      bateria: {
        inicio: a[0].bateria ?? null,
        agora: ultima.bateria ?? null,
        horasFora: horasBateria,
        // Com menos de 30 min fora da tomada o número ainda não diz nada.
        porHora: horasBateria >= 0.5 ? gastoBateria / horasBateria : null,
        carregou,
      },
      dados: {
        totalMB: mb(totalBytes),
        porHoraMB: horas >= 0.25 ? mb(totalBytes) / horas : null,
        celularMB: mb(bytesPorRede.celular),
        celularPorHoraMB: horas >= 0.25 ? mb(bytesPorRede.celular) / horas : null,
        wifiMB: mb(bytesPorRede.wifi),
      },
      quedas,
      redeAgora: ultima.rede ?? null,
    };
  }
}
