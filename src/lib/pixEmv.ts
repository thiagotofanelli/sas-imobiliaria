function emvField(id: string, value: string): string {
  const clean = value;
  const len = String(Buffer.byteLength(clean, 'utf8')).padStart(2, '0');
  return `${id}${len}${clean}`;
}

function sanitizeAscii(text: string, maxLen: number): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizePixKey(key: string, keyType?: string | null): string {
  const trimmed = key.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (keyType === 'PHONE') {
    if (trimmed.startsWith('+')) return `+${digits}`;
    return digits.startsWith('55') && digits.length >= 12 ? `+${digits}` : `+55${digits}`;
  }
  if (keyType === 'CPF' || keyType === 'CNPJ') {
    return digits || trimmed;
  }
  return trimmed;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildPixEmvPayload(params: {
  pixKey: string;
  pixKeyType?: string | null;
  merchantName: string;
  merchantCity?: string | null;
  amountCents?: number;
  txid?: string;
}): string {
  const normalizedKey = normalizePixKey(params.pixKey, params.pixKeyType);
  if (!normalizedKey) return '';

  const gui = emvField('00', 'br.gov.bcb.pix');
  const keyField = emvField('01', normalizedKey.slice(0, 77));
  const merchantAccountInfo = emvField('26', `${gui}${keyField}`);

  const merchantName = sanitizeAscii(params.merchantName || 'IMOBILIARIA', 25) || 'IMOBILIARIA';
  const merchantCity = sanitizeAscii(params.merchantCity || 'BRASIL', 15) || 'BRASIL';
  const txidClean =
    (params.txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';

  const parts: string[] = [
    emvField('00', '01'), // Payload Format Indicator
    merchantAccountInfo,
    emvField('52', '0000'), // Merchant Category Code
    emvField('53', '986'), // Currency BRL
  ];

  if (params.amountCents && params.amountCents > 0) {
    parts.push(emvField('54', (params.amountCents / 100).toFixed(2)));
  }

  parts.push(emvField('58', 'BR'));
  parts.push(emvField('59', merchantName));
  parts.push(emvField('60', merchantCity));
  parts.push(emvField('62', emvField('05', txidClean)));

  const base = `${parts.join('')}6304`;
  return `${base}${crc16Ccitt(base)}`;
}
