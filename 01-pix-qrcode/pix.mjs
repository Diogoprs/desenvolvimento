// Pix copia e cola (BR Code), no padrão do Banco Central.
export function crc16(t) {
  let c = 0xffff;
  for (const b of new TextEncoder().encode(t)) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

const semAcento = (t, limite) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, limite).trim();
const campo = (id, v) => `${id}${String(v.length).padStart(2, '0')}${v}`;

// O identificador aparece no extrato de alguns bancos e ajuda a conferir o pagamento.
export function codigoPix({ chave, nome, cidade, valor, identificador = '***' }) {
  if (!(valor > 0)) throw new Error('O valor precisa ser maior que zero');
  if (identificador !== '***' && !/^[A-Za-z0-9]{1,25}$/.test(identificador)) throw new Error('Identificador: use até 25 letras e números');
  const t = campo('00', '01')
    + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave))
    + campo('52', '0000') + campo('53', '986') + campo('54', valor.toFixed(2)) + campo('58', 'BR')
    + campo('59', semAcento(nome, 25)) + campo('60', semAcento(cidade, 15))
    + campo('62', campo('05', identificador)) + '6304';
  return t + crc16(t);
}
