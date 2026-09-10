/**
 * Log estruturado do worker — mesmo padrão já usado no Profile Extension
 * (mineops_crm_extension_logs): evento com campos operacionais fixos, nunca
 * texto livre com dado sensível embutido. Escreve em stdout como uma linha
 * JSON por evento (nunca em stderr — no protocolo de Native Messaging,
 * stdout é reservado para as mensagens do próprio protocolo; ver
 * nativeHost.ts, que redireciona este logger para um arquivo quando rodando
 * como host nativo).
 *
 * Nunca logar: token, senha, cookie, header de autenticação, credencial. Os
 * campos abaixo são deliberadamente a lista COMPLETA aceita — qualquer campo
 * novo precisa ser adicionado aqui explicitamente, nunca um `...extra` solto
 * que permitiria vazar algo sensível por descuido em uma chamada futura.
 */

export type NivelLog = "debug" | "info" | "warn" | "error";

export type CampoLogEvento = {
  componente: string;
  acao: string;
  jobId?: string | null;
  alvo?: string | null;
  status?: string | null;
  codigo?: string | null;
  duracaoMs?: number | null;
  tentativa?: number | null;
  mensagem?: string | null;
};

export type Sink = (linha: string) => void;

const CHAVES_PROIBIDAS = [
  "token",
  "senha",
  "password",
  "cookie",
  "authorization",
  "secret",
  "credential",
];

function contemChaveProibida(texto: string): boolean {
  const baixo = texto.toLowerCase();
  return CHAVES_PROIBIDAS.some((chave) => baixo.includes(chave));
}

export function criarLogger(sink: Sink = (linha) => process.stdout.write(linha + "\n")) {
  function registrar(nivel: NivelLog, campos: CampoLogEvento) {
    // Defesa em profundidade: mesmo não existindo hoje nenhum campo sensível
    // na lista aceita acima, qualquer valor de `alvo`/`mensagem` que pareça
    // conter uma dessas palavras é cortado antes de sair — nunca confia só na
    // disciplina de quem chama.
    const alvo =
      campos.alvo && !contemChaveProibida(campos.alvo)
        ? campos.alvo
        : campos.alvo
          ? "[redigido]"
          : null;
    const mensagem =
      campos.mensagem && !contemChaveProibida(campos.mensagem)
        ? campos.mensagem
        : campos.mensagem
          ? "[redigido]"
          : null;
    const evento = {
      timestamp: new Date().toISOString(),
      nivel,
      componente: campos.componente,
      acao: campos.acao,
      jobId: campos.jobId ?? null,
      alvo,
      status: campos.status ?? null,
      codigo: campos.codigo ?? null,
      duracaoMs: campos.duracaoMs ?? null,
      tentativa: campos.tentativa ?? null,
      mensagem,
    };
    sink(JSON.stringify(evento));
  }

  return {
    debug: (campos: CampoLogEvento) => registrar("debug", campos),
    info: (campos: CampoLogEvento) => registrar("info", campos),
    warn: (campos: CampoLogEvento) => registrar("warn", campos),
    error: (campos: CampoLogEvento) => registrar("error", campos),
  };
}

export type Logger = ReturnType<typeof criarLogger>;
