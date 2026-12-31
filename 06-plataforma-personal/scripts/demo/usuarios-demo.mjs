// Cria/atualiza os usuários fictícios de demonstração no Supabase de DESENVOLVIMENTO.
// Uso: node scripts/demo/usuarios-demo.mjs
// Idempotente: pode rodar a cada etapa nova para acrescentar dados de demonstração.
// Senhas: nunca ficam no código. Contas novas recebem uma senha gerada, mostrada uma vez no terminal.
import fs from "node:fs";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const s = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function cpf() {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const dv = (a, p) => { const r = (a.reduce((t, d, i) => t + d * (p - i), 0) * 10) % 11; return r === 10 ? 0 : r; };
  n.push(dv(n, 10)); n.push(dv(n, 11));
  return n.join("");
}
const ok = (r, o) => { if (r.error) throw new Error(`${o}: ${r.error.message}`); return r.data; };

async function garantirUsuario(email, nome, papeis) {
  const { data } = await s.auth.admin.listUsers({ perPage: 1000 });
  let u = data.users.find((x) => x.email === email);
  let senha = null;
  if (!u) {
    senha = "Demo-" + crypto.randomBytes(5).toString("base64url") + "7";
    u = ok(await s.auth.admin.createUser({ email, password: senha, email_confirm: true }), "criar " + email).user;
  }
  const conta = ok(await s.from("contas").select("id").eq("id", u.id), "ler conta");
  if (!conta.length) ok(await s.from("contas").insert({ id: u.id, nome, cpf: cpf(), aceite_termos_em: new Date().toISOString() }), "conta");
  for (const papel of papeis) ok(await s.from("papeis").upsert({ conta_id: u.id, papel }), "papel " + papel);
  return { id: u.id, email, senha };
}

async function semDados(tabela, id) {
  return ok(await s.from(tabela).select("id").eq("personal_id", id), tabela).length === 0;
}

async function main() {
  const resultado = [];

  // ADM (já existente; só garante o papel)
  resultado.push({ papel: "Administrador", ...(await garantirUsuario("adm@treinador-treinados.test", "Administrador", ["admin", "personal"])) });

  // PERSONAL de demonstração com perfil completo e publicado
  const p = await garantirUsuario("personal@treinador-treinados.test", "Carla Mendes", ["personal"]);
  const caminho = `${p.id}/perfil.png`;
  ok(await s.storage.from("avatares").upload(caminho, PNG_1X1, { contentType: "image/png", upsert: true }), "avatar");
  const fotoUrl = `${url}/storage/v1/object/public/avatares/${caminho}`;
  ok(await s.from("personais").upsert({
    id: p.id, slug: "carla-mendes", whatsapp: "11940000000", instagram: "carla.treinos",
    cep: "01310100", uf: "SP", cidade: "São Paulo", bairro: "Bela Vista", foto_url: fotoUrl,
    especialidades: ["Musculação", "Emagrecimento", "Funcional"],
    sobre: "Personal há 8 anos, apaixonada por ajudar iniciantes a criarem o hábito do treino.",
    como_treino: "Treinos curtos e intensos, com acompanhamento de evolução a cada mês.",
    atendimento: ["presencial", "online", "academia"], regiao: "Paulista, Bela Vista e Consolação",
    preco_aula: 120, preco_a_partir: true, duracao_padrao_min: 60, cancelamento_horas: 12,
    cref_numero: "123456-G", cref_uf: "SP", cref_status: "em_analise",
  }), "perfil personal");
  if (await semDados("tipos_treino", p.id)) ok(await s.from("tipos_treino").insert([
    { personal_id: p.id, nome: "Musculação", descricao: "Hipertrofia e força", duracao_min: 60, preco: 120 },
    { personal_id: p.id, nome: "Funcional", descricao: "Condicionamento e mobilidade", duracao_min: 45 },
  ]), "tipos");
  if (await semDados("treinos", p.id)) ok(await s.from("treinos").insert({
    personal_id: p.id, titulo: "Iniciante em casa", objetivo: "Emagrecimento", nivel: "iniciante",
    descricao: "3 vezes por semana, sem equipamentos.", rascunho: false,
    dias: [
      { nome: "Treino A", exercicios: [
        { nome: "Agachamento livre", series: 3, repeticoes: "15", tempo: null, descanso: "45s", obs: null },
        { nome: "Flexão de braço (joelhos)", series: 3, repeticoes: "10", tempo: null, descanso: "45s", obs: null },
      ] },
      { nome: "Treino B", exercicios: [
        { nome: "Prancha", series: 3, repeticoes: null, tempo: "30s", descanso: "30s", obs: "Abdômen firme" },
      ] },
    ],
  }), "treino");
  if (await semDados("academias", p.id)) ok(await s.from("academias").insert(
    { personal_id: p.id, nome: "Academia Paulista Fit", endereco: "Av. Paulista, 1000 - Bela Vista", cep: "01310100" },
  ), "academia");
  // Etapa 16c: a Carla fica com o cadastro ativo e a página no ar (situação do cadastro).
  ok(await s.from("personais").update({
    publicado: true, situacao_cadastro: "ativo", situacao_motivo: null, despublicado_admin: false,
    despublicado_motivo: null, despublicado_em: null, analise_pedida_em: null,
  }).eq("id", p.id), "publicar");
  resultado.push({ papel: "Personal", ...p, link: "/carla-mendes" });

  // ALUNO de demonstração (conta própria + vínculo como aluno da Carla)
  const a = await garantirUsuario("aluno@treinador-treinados.test", "Rafael Souza", ["aluno"]);
  if (await semDados("alunos", p.id)) ok(await s.from("alunos").insert([
    { personal_id: p.id, nome: "Rafael Souza", whatsapp: "11950000000", obs: "Treina seg/qua/sex de manhã", conta_id: a.id },
    { personal_id: p.id, nome: "Juliana Lima", whatsapp: "11960000000", obs: "Foco em corrida" },
    { personal_id: p.id, nome: "Marcos Pereira", whatsapp: "11970000000", obs: null },
  ]), "alunos");
  resultado.push({ papel: "Aluno", ...a });

  // CREF da Carla na fila do admin: foto da carteira + em análise, se ainda não decidido
  const cref = ok(await s.from("personais").select("cref_status, cref_foto_path").eq("id", p.id).single(), "ler cref");
  if (!cref.cref_foto_path && cref.cref_status !== "verificado") {
    const fotoCref = `${p.id}/${crypto.randomUUID()}.png`;
    ok(await s.storage.from("cref").upload(fotoCref, PNG_1X1, { contentType: "image/png" }), "foto cref");
    ok(await s.from("personais").update({
      cref_foto_path: fotoCref, cref_status: "em_analise", cref_motivo: null, cref_enviado_em: new Date().toISOString(),
    }).eq("id", p.id), "cref em análise");
  }

  // AGENDA da Carla: atendimento seg–sex 06–12 e 17–21, e algumas aulas nos próximos dias
  if (await semDados("horarios_atendimento", p.id)) ok(await s.from("horarios_atendimento").insert(
    [1, 2, 3, 4, 5].flatMap((d) => [
      { personal_id: p.id, dia_semana: d, inicio: "06:00", fim: "12:00" },
      { personal_id: p.id, dia_semana: d, inicio: "17:00", fim: "21:00" },
    ]),
  ), "horários");
  if (await semDados("aulas", p.id)) {
    const alunos = ok(await s.from("alunos").select("id, nome").eq("personal_id", p.id), "ler alunos");
    const rafael = alunos.find((x) => x.nome === "Rafael Souza");
    const juliana = alunos.find((x) => x.nome === "Juliana Lima");
    const marcos = alunos.find((x) => x.nome === "Marcos Pereira");
    // horário de São Paulo (UTC-3)
    const dia = (n, hh) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return `${d.toISOString().slice(0, 10)}T${hh}:00-03:00`; };
    const novas = [
      { n: 1, hh: "07:00", fim: "08:00", alunos: [rafael], local: "Academia Paulista Fit", vagas: 1 },
      { n: 1, hh: "18:00", fim: "19:00", alunos: [juliana, marcos], local: "Parque Trianon", vagas: 3 },
      { n: 2, hh: "07:00", fim: "08:00", alunos: [rafael], local: "Academia Paulista Fit", vagas: 1 },
      { n: 3, hh: "09:00", fim: "10:00", alunos: [juliana], local: "Online", vagas: 1 },
    ];
    for (const x of novas) {
      const aula = ok(await s.from("aulas").insert({
        personal_id: p.id, periodo: `[${dia(x.n, x.hh)},${dia(x.n, x.fim)})`, local: x.local, vagas: x.vagas,
      }).select("id").single(), "aula");
      ok(await s.from("aula_alunos").insert(x.alunos.filter(Boolean).map((al) => ({ aula_id: aula.id, aluno_id: al.id }))), "aula_alunos");
    }
  }

  for (const r of resultado) console.log(`${r.papel}: ${r.email}  senha: ${r.senha ?? "(já existia; mantida)"}`);
}

main().catch((e) => { console.error("ERRO", e.message); process.exit(1); });
