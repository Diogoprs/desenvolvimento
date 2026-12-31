import { describe, expect, it } from "vitest";
import { montarMeusDados, nomeArquivoMeusDados, type EntradaMeusDados } from "@/lib/conta/meus-dados";

const entrada = (e: Partial<EntradaMeusDados> = {}): EntradaMeusDados => ({
  agora: new Date("2026-12-13T02:00:00Z"), // 12/12 em São Paulo
  email: "ana@exemplo.test",
  conta: { id: "u1", nome: "Ana", cpf: "52998224725" },
  personal: {
    id: "u1", slug: "ana", bio: "Treinos", cref_numero: "123456-G", cref_uf: "SP", cref_status: "verificado", cref_motivo: null,
    cref_enviado_em: "2026-12-01T10:00:00Z", cref_foto_path: "u1/carteira.jpg", situacao_antes_encerramento: null,
  },
  fotos: [{ id: "f1", storage_path: "u1/a.webp", legenda: "Treino" }],
  tiposTreino: [], treinos: [{ id: "t1" }], academias: [{ id: "a1" }], alunos: [{ id: "al1", nome: "Maria" }],
  horarios: [{ id: "h1" }], bloqueios: [], series: [{ id: "s1", series_alunos: [{ aluno_id: "al1" }] }],
  aulas: [{ id: "au1", aula_alunos: [{ aluno_id: "al1" }] }], alteracoesAgenda: [],
  assinatura: { plano_id: "plano1", valido_ate: "2027-01-12" },
  cobrancas: [{ id: "pay_1", status: "PAGA" }], aceites: [{ documento: "termos", versao: 1 }],
  pedidos: [{ id: "p1", texto: "Oi", situacao: "aberto" }],
  urlFoto: (c) => `https://arquivos.test/portfolio/${c}`,
  ...e,
});

describe("Baixar meus dados", () => {
  it("traz todas as partes, com o e-mail e a URL das fotos", () => {
    const d = montarMeusDados(entrada());
    expect(Object.keys(d)).toEqual([
      "sobre", "conta", "perfil", "cref", "fotos", "tipos_de_treino", "treinos", "academias", "alunos", "agenda",
      "assinatura", "cobrancas", "aceites_dos_termos", "pedidos_ao_encarregado",
    ]);
    expect(d.conta).toMatchObject({ nome: "Ana", cpf: "52998224725", email: "ana@exemplo.test" });
    expect(d.fotos[0]).toMatchObject({ legenda: "Treino", url: "https://arquivos.test/portfolio/u1/a.webp" });
    expect(d.agenda.aulas[0]).toMatchObject({ aula_alunos: [{ aluno_id: "al1" }] });
    expect(d.alunos).toEqual([{ id: "al1", nome: "Maria" }]);
    expect(d.cobrancas).toHaveLength(1);
    expect(d.pedidos_ao_encarregado).toHaveLength(1);
    expect(d.sobre.gerado_em).toBe("2026-12-13T02:00:00.000Z");
  });

  it("CREF sem a foto da carteira (só diz se foi enviada) e sem senha em lugar nenhum", () => {
    const d = montarMeusDados(entrada());
    expect(d.cref).toEqual({
      cref_numero: "123456-G", cref_uf: "SP", cref_status: "verificado", cref_motivo: null,
      cref_enviado_em: "2026-12-01T10:00:00Z", foto_da_carteira_enviada: true,
    });
    const dados: Record<string, unknown> = { ...d };
    delete dados.sobre; // "sobre" explica que a senha não vem
    const texto = JSON.stringify(dados);
    expect(texto).not.toContain("carteira.jpg");
    expect(texto).not.toMatch(/senha|password/i);
    expect(d.perfil).not.toHaveProperty("cref_numero");
    expect(d.perfil).toMatchObject({ slug: "ana", bio: "Treinos" });
  });

  it("conta sem perfil de personal ainda gera o arquivo", () => {
    const d = montarMeusDados(entrada({ personal: null, assinatura: null }));
    expect(d.perfil).toBeNull();
    expect(d.cref).toBeNull();
    expect(d.assinatura).toBeNull();
  });

  it("nome do arquivo usa o dia em São Paulo", () => {
    expect(nomeArquivoMeusDados(new Date("2026-12-13T02:00:00Z"))).toBe("meus-dados-2026-12-12.json");
  });
});
