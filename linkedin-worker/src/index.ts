/**
 * Ponto de entrada do worker. Dois modos:
 *
 *  - padrão (sem argumentos): loop de Chrome Native Messaging — lê frames
 *    de stdin, escreve frames em stdout. É o modo em que o Chrome inicia
 *    este processo (registrado pelo manifesto do host nativo).
 *  - `--login`: abre o navegador dedicado VISÍVEL para o usuário autenticar
 *    manualmente no LinkedIn, fora do fluxo de mensagens (conveniência para
 *    o primeiro login antes de instalar o Native Messaging Host — ver
 *    README.md "Primeiro login").
 */
import os from "node:os";
import path from "node:path";
import { criarLogger } from "./logger";
import { Orquestrador } from "./orchestrator";
import { NativeHost, DecodificadorFrames } from "./nativeHost";
import { abrirParaLogin } from "./browserSession";

const DIR_DADOS = process.env.APPDATA
  ? path.join(process.env.APPDATA, "mineops-linkedin-worker")
  : path.join(os.homedir(), ".mineops-linkedin-worker");

const USER_DATA_DIR = path.join(DIR_DADOS, "perfil-linkedin");
const FILA_ARQUIVO = path.join(DIR_DADOS, "fila.json");
const LOG_ARQUIVO = path.join(DIR_DADOS, "worker.log");

async function modoLogin(): Promise<void> {
  process.stdout.write(
    `Abrindo o navegador dedicado para login manual (perfil em: ${USER_DATA_DIR})...\n`,
  );
  const sessao = await abrirParaLogin(USER_DATA_DIR);
  const page = await sessao.context.newPage();
  await page.goto("https://www.linkedin.com/login");
  process.stdout.write(
    "Faça login normalmente na janela aberta. Feche a janela quando terminar.\n",
  );
}

async function modoNativeMessaging(): Promise<void> {
  // stdout é reservado para o protocolo (frames binários) — todo log vai
  // para um arquivo local, nunca para stdout/stderr deste processo.
  const fs = await import("node:fs");
  await fs.promises.mkdir(DIR_DADOS, { recursive: true });
  const streamLog = fs.createWriteStream(LOG_ARQUIVO, { flags: "a" });
  const logger = criarLogger((linha) => streamLog.write(linha + "\n"));

  // REFERÊNCIA CIRCULAR DELIBERADA: o Orquestrador (abaixo) captura `host` no
  // callback `onEvento`, e o NativeHost precisa do Orquestrador já construído
  // — um dos dois tem de ser declarado antes de existir. `const` é impossível
  // aqui: a atribuição só pode acontecer DEPOIS de criar o orquestrador.
  // `prefer-const` não enxerga essa restrição (vê só "atribuído uma vez").
  // eslint-disable-next-line prefer-const
  let host!: NativeHost;
  const orquestrador = new Orquestrador({
    userDataDir: USER_DATA_DIR,
    filaArquivo: FILA_ARQUIVO,
    logger,
    onEvento: (tipo, payload) => host.enviar(tipo, payload),
  });
  await orquestrador.iniciar();

  host = new NativeHost(orquestrador, logger);
  const decodificador = new DecodificadorFrames();

  process.stdin.on("data", (chunk: Buffer) => {
    for (const mensagem of decodificador.alimentar(chunk)) {
      void host.tratarMensagemCrua(mensagem);
    }
  });

  // Shutdown gracioso — sem isso, o processo morria na hora (stdin fechado
  // pelo Chrome, Ctrl+C, kill) e um job em andamento deixava a sessão
  // Playwright/Chrome dedicado órfã, ainda rodando headless (bug real
  // corrigido nesta auditoria). `encerrando` evita rodar o desligamento duas
  // vezes se dois sinais chegarem em sequência (ex.: stdin 'end' + SIGTERM).
  let encerrando = false;
  const desligar = async (motivo: string): Promise<void> => {
    if (encerrando) return;
    encerrando = true;
    logger.info({ componente: "index", acao: "shutdown", status: "iniciado", mensagem: motivo });
    try {
      await orquestrador.encerrar();
    } catch (err) {
      logger.error({
        componente: "index",
        acao: "shutdown",
        status: "erro",
        mensagem: err instanceof Error ? err.message : String(err),
      });
    }
    process.exit(0);
  };

  process.stdin.on("end", () => void desligar("stdin_end"));
  process.on("SIGINT", () => void desligar("SIGINT"));
  process.on("SIGTERM", () => void desligar("SIGTERM"));
}

const argv = process.argv.slice(2);
if (argv.includes("--login")) {
  modoLogin().catch((err) => {
    process.stderr.write(
      `Falha ao abrir o navegador para login: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exitCode = 1;
  });
} else {
  modoNativeMessaging().catch((err) => {
    process.stderr.write(
      `Falha ao iniciar o worker: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exitCode = 1;
  });
}
