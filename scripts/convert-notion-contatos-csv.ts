/**
 * Conversão local, pontual, do CSV de importação de contatos exportado do
 * Notion (delimitado por ponto e vírgula) para o formato que
 * scripts/import-contatos.ts reconhece (delimitado por vírgula, cabeçalhos
 * oficiais). NÃO altera src/lib/crm/csv.ts — usa `toCSV` de lá, sem
 * modificá-lo, só para escrever a saída com a mesma regra de aspas/escape já
 * validada no projeto. O parser de entrada (delimitador `;`) é definido só
 * aqui, isolado, porque parseCSV (csv.ts) é fixo em `,`.
 *
 * Uso:
 *   npx tsx scripts/convert-notion-contatos-csv.ts <entrada.csv> <saida.csv>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { toCSV } from "../src/lib/crm/csv";

const [entrada, saida] = process.argv.slice(2);
if (!entrada || !saida) {
  console.error("Uso: npx tsx scripts/convert-notion-contatos-csv.ts <entrada.csv> <saida.csv>");
  process.exit(1);
}
if (!existsSync(entrada)) {
  console.error(`Arquivo não encontrado: ${entrada}`);
  process.exit(1);
}

/** Parser RFC4180 com delimitador configurável — nunca modifica parseCSV (csv.ts), que é fixo em vírgula. */
function parseCSVComDelimitador(text: string, delimitador: string): Record<string, string>[] {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === delimitador) {
          out.push(cur);
          cur = "";
        } else cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => {
    const cells = parseLine(l);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

// ---------------------------------------------------------------------------
// Mapeamento de cabeçalhos: só para os campos que scripts/import-contatos.ts
// de fato reconhece (Nome/Empresa/Cargo/LinkedIn — confirmado lendo
// COL_CANDIDATES no código, não presumido) mais o e-mail (preservado por
// instrução explícita, mesmo sem uso pelo importador hoje). País/Área/
// Responsável/Observações são renomeados só como informação legível para
// revisão humana — o importador não tem candidato de coluna para nenhum
// deles (não lê Área nem Responsável nem Observações de coluna alguma), então
// renomear não muda o comportamento do dry-run.
//
// A coluna de status é INTENCIONALMENTE OMITIDA (nem status_crm_sugerido nem
// status_origem são usados, nem renomeados para "Status"/"Status abordagem"/
// "Status da abordagem") — ver relatório, Seção 11: nenhuma das duas colunas
// de origem pode ser usada diretamente, e colocar qualquer uma delas sob um
// cabeçalho reconhecido faria o importador resolver *algum* status (mesmo que
// "Não conectado" por não reconhecer o valor) sem qualquer sinal de bloqueio.
// Omitir a coluna é uma das 3 opções autorizadas nesta etapa.
const RENOME_CABECALHOS: Record<string, string> = {
  nome: "Nome",
  email: "E-mail",
  cargo: "Cargo",
  empresa: "Empresa",
  pais: "País",
  linkedin: "LinkedIn",
  area_sugerida: "Área",
  responsavel: "Responsável",
  observacoes_importacao: "Observações",
};
const COLUNAS_OMITIDAS = new Set(["status_crm_sugerido", "status_origem", "revisao_obrigatoria"]);

const textoOriginal = readFileSync(entrada, "utf8");
const linhas = parseCSVComDelimitador(textoOriginal, ";");

const linhasConvertidas = linhas.map((linha) => {
  const nova: Record<string, string> = {};
  for (const [colOriginal, valor] of Object.entries(linha)) {
    if (COLUNAS_OMITIDAS.has(colOriginal)) continue;
    const novoNome = RENOME_CABECALHOS[colOriginal] ?? colOriginal;
    nova[novoNome] = valor;
  }
  return nova;
});

const csvConvertido = toCSV(linhasConvertidas);
writeFileSync(saida, csvConvertido, "utf8");

console.log(`Linhas de entrada: ${linhas.length}`);
console.log(
  `Cabeçalhos de entrada: ${linhas.length > 0 ? Object.keys(linhas[0]).join(";") : "(vazio)"}`,
);
console.log(
  `Cabeçalhos de saída: ${linhasConvertidas.length > 0 ? Object.keys(linhasConvertidas[0]).join(",") : "(vazio)"}`,
);
console.log(`Colunas omitidas (status/revisão): ${[...COLUNAS_OMITIDAS].join(", ")}`);
console.log(`Arquivo compatível escrito em: ${saida}`);
