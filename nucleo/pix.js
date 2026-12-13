// "Apoie o projeto": o código Pix (BR Code estático do Banco Central, sem valor fixo) da chave do autor.
// O QR da janela é a imagem deste mesmo texto; o botão "Copiar Pix copia e cola" copia o texto.

export const APOIO = Object.freeze({
  chave: 'andersonlucasmb@gmail.com', // chave Pix (e-mail)
  nome: 'ANDERSON LUCAS MOREIRA',
  cidade: 'TIANGUA',
});

const campo = (id, valor) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como o manual do BR Code pede no campo 63. */
export function crc16(texto) {
  let crc = 0xffff;
  for (const b of Buffer.from(texto, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Nome e cidade do BR Code: só letras sem acento, maiúsculas, no tamanho máximo do manual (25 e 15).
const limpo = (s, max) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().trim().slice(0, max);

/** O texto "Pix copia e cola" (estático, quem doa escolhe o valor). */
export function codigoPix({ chave, nome, cidade } = APOIO) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', chave);
  const corpo = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986') + campo('58', 'BR') +
    campo('59', limpo(nome, 25)) + campo('60', limpo(cidade, 15)) + campo('62', campo('05', '***')) + '6304';
  return corpo + crc16(corpo);
}
