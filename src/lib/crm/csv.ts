export function toCSV(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v == null) return "";
    let s = String(v);
    // Mitigação de CSV/Excel formula injection (OWASP): um valor salvo que já
    // começa com =, +, - ou @ (ex.: observação/cargo importado ou editado
    // manualmente contendo "=HYPERLINK(...)") seria interpretado como fórmula
    // ao abrir a exportação no Excel/Sheets. O prefixo de aspas simples é a
    // mitigação padrão — neutraliza a fórmula sem alterar o valor armazenado
    // no banco (só o arquivo exportado).
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    s = s.replace(/"/g, '""');
    return /[",\n;]/.test(s) ? `"${s}"` : s;
  };
  const head = headers.join(",");
  const body = rows.map((r) => headers.map((h) => esc(r[h])).join(",")).join("\n");
  return `${head}\n${body}`;
}

/**
 * Slug de nome de empresa para nome de arquivo de exportação (ex.:
 * "contatos-{slug}-{data}.csv") — minúsculas, sem acento, só letras/números/
 * hífen, nunca vazio (cai em "empresa" quando o nome não sobra nenhum
 * caractere válido, ex.: nome só com símbolos).
 */
export function slugifyNomeEmpresa(nome: string): string {
  const slug = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "empresa";
}

export function downloadCSV(filename: string, csv: string) {
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Limites de importação (achado da auditoria de segurança: nenhum arquivo
// tinha limite de tamanho/linhas antes — um CSV de centenas de MB (acidental
// ou malicioso) era lido inteiro em memória e percorrido de forma síncrona,
// travando a aba). Generosos o bastante para o uso comercial atual (a base
// tem ~3 mil contatos hoje) sem abrir espaço para um arquivo patológico.
export const CSV_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const CSV_MAX_LINHAS = 20_000;

/** Valida o arquivo ANTES de ler o conteúdo — retorna a mensagem de erro, ou `null` se ok. */
export function validarTamanhoArquivoCSV(file: File): string | null {
  if (file.size === 0) return "Arquivo vazio.";
  if (file.size > CSV_MAX_BYTES) {
    return `Arquivo muito grande (${(file.size / (1024 * 1024)).toFixed(1)} MB) — o limite é ${CSV_MAX_BYTES / (1024 * 1024)} MB.`;
  }
  return null;
}

/** Valida a quantidade de linhas APÓS o parse — retorna a mensagem de erro, ou `null` se ok. */
export function validarLinhasCSV(linhas: number): string | null {
  if (linhas === 0)
    return "Nenhuma linha de dados encontrada no arquivo (só o cabeçalho, ou arquivo malformado).";
  if (linhas > CSV_MAX_LINHAS) {
    return `Arquivo com ${linhas.toLocaleString("pt-BR")} linhas — o limite por importação é ${CSV_MAX_LINHAS.toLocaleString("pt-BR")}. Divida o arquivo em partes menores.`;
  }
  return null;
}

export function parseCSV(text: string): Record<string, string>[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const parseLine = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cur += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { out.push(cur); cur = ""; }
        else cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => {
    const cells = parseLine(l);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = (cells[i] ?? "").trim(); });
    return row;
  });
}
