const ROTULO: Record<string, string> = {
  fotos: "fotos",
  alunos: "alunos",
  tipos_treino: "tipos de treino",
  treinos: "treinos",
  academias: "academias",
  alteracoes: "alterações de agenda neste mês",
};

/** Mostra quanto do plano já foi usado, por exemplo "3 de 10 fotos". */
export default function ContadorLimite({ item, usado, limite }: { item: string; usado: number; limite: number }) {
  return (
    <p data-testid={`contador-${item}`} className="font-medium">
      {usado} de {limite} {ROTULO[item] ?? item}
    </p>
  );
}
