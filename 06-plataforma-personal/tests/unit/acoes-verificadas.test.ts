// Verificação em duas etapas: toda Server Action exportada e toda rota do painel e do admin
// precisa checar a sessão no servidor (o proxy só cobre POST para URLs /painel e /admin; uma ação pode ser
// chamada pelo id a partir de qualquer rota). Este teste lê o código e falha se uma exportação não chama,
// direta ou indiretamente (por uma função do mesmo arquivo), uma das guardas abaixo.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const PASTAS = ["src/app/painel", "src/app/admin"];
/** Chamadas que garantem a sessão verificada (ou o admin verificado). */
const GUARDAS = new Set(["usuarioVerificado", "exigirConta", "exigirAdmin", "gravarNovaSenha"]);
/** Exceções conscientes: sair desta sessão funciona mesmo sem o código. */
const LIBERADAS = new Set(["src/app/painel/conta/actions.ts#sair"]);

function arquivos(pasta: string): string[] {
  const lista: string[] = [];
  for (const nome of readdirSync(pasta)) {
    const p = path.join(pasta, nome);
    if (statSync(p).isDirectory()) lista.push(...arquivos(p));
    else if (/\.(ts|tsx)$/.test(nome)) lista.push(p);
  }
  return lista;
}

function ehAcaoOuRota(caminho: string, texto: string): boolean {
  return /^\s*["']use server["']/.test(texto) || /[\\/]route\.ts$/.test(caminho);
}

/** Funções do arquivo (declaradas ou const = async () =>) e os nomes que cada uma chama. */
function chamadasPorFuncao(fonte: ts.SourceFile) {
  const funcoes = new Map<string, { exportada: boolean; chama: Set<string> }>();
  const coletar = (no: ts.Node, chama: Set<string>) => {
    const visitar = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const e = n.expression;
        if (ts.isIdentifier(e)) chama.add(e.text);
      }
      ts.forEachChild(n, visitar);
    };
    visitar(no);
  };
  for (const st of fonte.statements) {
    const exportada = !!ts.getModifiers(st as ts.HasModifiers)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(st) && st.name && st.body) {
      const chama = new Set<string>();
      coletar(st.body, chama);
      funcoes.set(st.name.text, { exportada, chama });
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) {
          const chama = new Set<string>();
          coletar(d.initializer, chama);
          funcoes.set(d.name.text, { exportada, chama });
        }
      }
    }
  }
  return funcoes;
}

function protegida(nome: string, funcoes: ReturnType<typeof chamadasPorFuncao>, vistas = new Set<string>()): boolean {
  if (vistas.has(nome)) return false;
  vistas.add(nome);
  const f = funcoes.get(nome);
  if (!f) return false;
  for (const c of f.chama) {
    if (GUARDAS.has(c)) return true;
    if (funcoes.has(c) && protegida(c, funcoes, vistas)) return true;
  }
  return false;
}

describe("toda ação e rota do painel e do admin checa a sessão verificada", () => {
  const alvos = PASTAS.flatMap((p) => arquivos(path.join(RAIZ, p)))
    .map((a) => ({ a, texto: readFileSync(a, "utf8") }))
    .filter(({ a, texto }) => ehAcaoOuRota(a, texto));

  it("encontra os arquivos de ações e rotas", () => {
    expect(alvos.length).toBeGreaterThan(15);
  });

  for (const { a, texto } of alvos) {
    const rel = path.relative(RAIZ, a).replace(/\\/g, "/");
    it(rel, () => {
      const fonte = ts.createSourceFile(a, texto, ts.ScriptTarget.Latest, true, a.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const funcoes = chamadasPorFuncao(fonte);
      const exportadas = [...funcoes].filter(([, f]) => f.exportada).map(([n]) => n);
      expect(exportadas.length).toBeGreaterThan(0);
      const sem = exportadas.filter((n) => !LIBERADAS.has(`${rel}#${n}`) && !protegida(n, funcoes));
      expect(sem, `sem checagem da sessão verificada em ${rel}`).toEqual([]);
    });
  }
});
