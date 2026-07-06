const LIDERANCA = ["diretor","gerente","gerência","head","superintend","coordenador","líder","lider","chefe","supervisor"];
const AREAS_ALTA = ["opera","mina","planta","manuten","engenharia","projeto","capex","planejamento","melhoria","performance","confiabilidade","automa","logíst","logist","supply","serviços técnicos","servicos tecnicos"];
const DESCARTAR = ["rh","recursos humanos","jurídic","juridic","financeir","contab","comunica","marketing","esg","hse","meio ambiente","assistente","estagi","trainee","administrativ"];
const TECNICO = ["operador","técnico","tecnico"];

export type Prioridade = "Alta" | "Média" | "Baixa" | "Descartar";

export function classificarContato(cargo: string, area?: string | null): Prioridade {
  const c = (cargo || "").toLowerCase();
  const a = (area || "").toLowerCase();
  const texto = `${c} ${a}`;

  if (DESCARTAR.some((k) => texto.includes(k))) return "Descartar";

  const isLideranca = LIDERANCA.some((k) => c.includes(k));
  const isAreaAlta = AREAS_ALTA.some((k) => texto.includes(k));

  if (isLideranca && isAreaAlta) return "Alta";
  if (c.includes("especialista sênior") && isAreaAlta) return "Alta";
  if (isAreaAlta && !TECNICO.some((k) => c.includes(k))) return "Média";
  if (TECNICO.some((k) => c.includes(k))) return "Baixa";
  return "Média";
}
