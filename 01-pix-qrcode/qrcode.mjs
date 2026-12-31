// Gera QR code (texto em bytes, correção M, versões 1 a 10) sem depender de outro serviço. Devolve um SVG.
const BLOCOS = [null, [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]], [18, [31, 31, 31, 31]], [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]], [26, [43, 43, 43, 43, 44]]];
const ALINHAMENTO = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = []; const LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const vezes = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function correcao(dados, n) {
  let gerador = [1];
  for (let i = 0; i < n; i++) { const g = [...gerador, 0]; gerador.forEach((c, j) => { g[j + 1] ^= vezes(c, EXP[i]); }); gerador = g; }
  const resto = [...dados, ...Array(n).fill(0)];
  for (let i = 0; i < dados.length; i++) { const f = resto[i]; if (f) gerador.forEach((c, j) => { resto[i + j] ^= vezes(c, f); }); }
  return resto.slice(dados.length);
}
function palavras(bytes, versao) {
  const [n, tamanhos] = BLOCOS[versao]; const total = tamanhos.reduce((a, b) => a + b);
  let bits = '0100' + bytes.length.toString(2).padStart(versao < 10 ? 8 : 16, '0') + [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length)); bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const dados = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; dados.length < total; i++) dados.push(i % 2 ? 0x11 : 0xec);
  let inicio = 0; const blocos = tamanhos.map((t) => dados.slice(inicio, (inicio += t))); const extras = blocos.map((b) => correcao(b, n));
  const intercalar = (l) => Array.from({ length: Math.max(...l.map((b) => b.length)) }, (_, i) => l.flatMap((b) => (i < b.length ? [b[i]] : []))).flat();
  return [...intercalar(blocos), ...intercalar(extras)];
}
const resto = (valor, gerador, bits) => { let v = valor << bits; const g = gerador.toString(2).length; while (v.toString(2).length >= g && v) v ^= gerador << (v.toString(2).length - g); return (valor << bits) | v; };
const MASCARAS = [(l, c) => (l + c) % 2, (l) => l % 2, (l, c) => c % 3, (l, c) => (l + c) % 3, (l, c) => (Math.floor(l / 2) + Math.floor(c / 3)) % 2, (l, c) => ((l * c) % 2) + ((l * c) % 3), (l, c) => (((l * c) % 2) + ((l * c) % 3)) % 2, (l, c) => (((l + c) % 2) + ((l * c) % 3)) % 2];

function montar(codigo, versao, mascara) {
  const n = 17 + 4 * versao; const m = Array.from({ length: n }, () => Array(n).fill(null));
  const por = (l, c, v) => { if (l >= 0 && c >= 0 && l < n && c < n) m[l][c] = v ? 1 : 0; };
  for (const [l0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let l = -1; l < 8; l++) for (let c = -1; c < 8; c++) { const d = Math.max(Math.abs(l - 3), Math.abs(c - 3)); por(l0 + l, c0 + c, d !== 2 && d < 4); }
  const centros = ALINHAMENTO[versao]; const fim = centros.at(-1);
  for (const a of centros) for (const b of centros) if (!((a === 6 && b === 6) || (a === 6 && b === fim) || (a === fim && b === 6))) for (let l = -2; l < 3; l++) for (let c = -2; c < 3; c++) por(a + l, b + c, Math.max(Math.abs(l), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) { m[6][i] = m[i][6] = (i + 1) % 2; }
  const formato = resto(mascara, 0x537, 10) ^ 0x5412; const f = (i) => (formato >> i) & 1; // correção M = 00
  for (let i = 0; i < 15; i++) {
    por(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, f(i));
    por(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, f(i));
  }
  m[n - 8][8] = 1;
  if (versao > 6) { const v = resto(versao, 0x1f25, 12); for (let i = 0; i < 18; i++) { const x = Math.floor(i / 3); const y = n - 11 + (i % 3); m[x][y] = m[y][x] = (v >> i) & 1; } }
  const bits = codigo.flatMap((b) => [...b.toString(2).padStart(8, '0')].map(Number)); let k = 0; let sobe = true;
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) for (const x of [c, c - 1]) { const l = sobe ? n - 1 - i : i; if (m[l][x] === null) m[l][x] = (bits[k++] ?? 0) ^ (MASCARAS[mascara](l, x) === 0 ? 1 : 0); }
    sobe = !sobe;
  }
  return m;
}
// Quanto menor, mais fácil de ler: evita faixas, blocos e desenhos parecidos com os cantos.
function dificuldade(m) {
  const n = m.length; let p = 0; const linhas = [...m, ...m[0].map((_, c) => m.map((l) => l[c]))].map((l) => l.join(''));
  for (const l of linhas) { for (const f of l.match(/0{5,}|1{5,}/g) ?? []) p += f.length - 2; for (let i = 0; i <= n - 11; i++) if (['10111010000', '00001011101'].includes(l.slice(i, i + 11))) p += 40; }
  for (let l = 1; l < n; l++) for (let c = 1; c < n; c++) if (m[l][c] === m[l - 1][c] && m[l][c] === m[l][c - 1] && m[l][c] === m[l - 1][c - 1]) p += 3;
  return p + 10 * Math.floor(Math.abs((m.flat().reduce((a, b) => a + b) * 20) / (n * n) - 10));
}
export function matriz(t) {
  const bytes = new TextEncoder().encode(t);
  const versao = BLOCOS.findIndex((b, v) => b && bytes.length + (v < 10 ? 2 : 3) <= b[1].reduce((x, y) => x + y));
  if (versao < 1) throw new Error('Texto longo demais para o QR code');
  const codigo = palavras(bytes, versao);
  return MASCARAS.map((_, i) => montar(codigo, versao, i)).reduce((a, b) => (dificuldade(b) < dificuldade(a) ? b : a));
}
export function qrSvg(t) {
  const m = matriz(t); const n = m.length + 8; // borda branca de 4 módulos, exigida para a leitura
  const d = m.flatMap((l, y) => l.map((v, x) => (v ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${d}"/></svg>`;
}
