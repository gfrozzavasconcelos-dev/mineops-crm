/**
 * Host de Chrome Native Messaging — framing exato confirmado na
 * documentação oficial (developer.chrome.com/docs/extensions/develop/
 * concepts/native-messaging, ago/2026): cada mensagem é JSON UTF-8
 * precedido por um cabeçalho de 32 bits (ordem nativa do processo — LE no
 * Windows) com o tamanho do corpo. Máximo 1MB host→extensão, 64MiB
 * extensão→host — dentro do pipe real mediado pelo Chrome o próprio
 * navegador já corta antes disso, mas `DecodificadorFrames` impõe o mesmo
 * teto localmente (achado de auditoria de segurança): sem isso, um
 * cabeçalho de 4 bytes apontando um corpo gigante (bug ou algo escrevendo
 * neste stdin fora do pipe real do Chrome) faria `Buffer.concat` acumular
 * indefinidamente esperando um corpo que nunca completa — exaustão de
 * memória local (DoS), nunca execução de código.
 *
 * A extensão NUNCA deve confiar cegamente no payload recebido daqui — do
 * lado do worker, o mesmo princípio vale ao contrário: toda mensagem
 * recebida passa por `validarComando` (protocol.ts) antes de tocar o
 * orquestrador.
 */
import { randomUUID } from "node:crypto";
import {
  COMANDOS,
  EVENTOS,
  montarMensagem,
  validarComando,
  type MensagemProtocolo,
} from "./protocol";
import type { Orquestrador } from "./orchestrator";
import type { Logger } from "./logger";

export type EscritorFrames = (buf: Buffer) => void;

export function codificarMensagem(msg: MensagemProtocolo): Buffer {
  const json = Buffer.from(JSON.stringify(msg), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  return Buffer.concat([header, json]);
}

/** Teto próprio do decodificador — mesmo valor documentado pelo Chrome para
 * extensão→host (ver comentário do arquivo). Qualquer cabeçalho declarando
 * um corpo maior é tratado como frame inválido, nunca acumulado. */
export const MAX_FRAME_BYTES = 64 * 1024 * 1024;

/** Decodificador incremental — stdin entrega chunks arbitrários, nunca uma
 * mensagem completa garantida por chunk. Acumula até ter o cabeçalho + o
 * corpo inteiro, então devolve as mensagens completas encontradas. */
export class DecodificadorFrames {
  private buffer = Buffer.alloc(0);

  alimentar(chunk: Buffer): unknown[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const mensagens: unknown[] = [];
    while (this.buffer.length >= 4) {
      const tamanho = this.buffer.readUInt32LE(0);
      if (tamanho > MAX_FRAME_BYTES) {
        // Cabeçalho aponta um corpo acima do teto do próprio protocolo —
        // descarta tudo que já foi acumulado (não há como saber onde
        // começaria a próxima mensagem válida dentro de um frame inválido)
        // e reporta como mensagem malformada, mesmo caminho de erro do
        // JSON.parse abaixo.
        this.buffer = Buffer.alloc(0);
        mensagens.push({ __erroParse: true, __erroFrameGigante: true, tamanhoDeclarado: tamanho });
        break;
      }
      if (this.buffer.length < 4 + tamanho) break;
      const corpo = this.buffer.subarray(4, 4 + tamanho).toString("utf8");
      this.buffer = this.buffer.subarray(4 + tamanho);
      try {
        mensagens.push(JSON.parse(corpo));
      } catch {
        mensagens.push({ __erroParse: true });
      }
    }
    return mensagens;
  }
}

export class NativeHost {
  constructor(
    private readonly orquestrador: Orquestrador,
    private readonly logger: Logger,
    private readonly escrever: EscritorFrames = (buf) => {
      process.stdout.write(buf);
    },
  ) {}

  enviar(type: string, payload?: Record<string, unknown>, id: string = randomUUID()): void {
    this.escrever(codificarMensagem(montarMensagem(type, id, payload)));
  }

  /** Ponto único chamado pelo loop de stdin (index.ts) e pelos testes —
   * nunca lança: qualquer erro interno vira um evento WORKER_ERROR. */
  async tratarMensagemCrua(raw: unknown): Promise<void> {
    const validado = validarComando(raw);
    if (!validado.ok) {
      this.enviar(EVENTOS.ERROR, { code: validado.code, message: validado.message });
      return;
    }
    const msg = validado.mensagem;
    try {
      await this.despachar(msg);
    } catch (err) {
      const mensagem = err instanceof Error ? err.message : String(err);
      this.logger.error({
        componente: "nativeHost",
        acao: "tratar_mensagem",
        status: "erro",
        mensagem,
      });
      this.enviar(
        EVENTOS.ERROR,
        { code: "INTERNAL_ERROR", message: "Erro interno do worker." },
        msg.id,
      );
    }
  }

  private async despachar(msg: MensagemProtocolo): Promise<void> {
    switch (msg.type) {
      case COMANDOS.PING:
        this.enviar(EVENTOS.PONG, {}, msg.id);
        return;

      case COMANDOS.GET_STATUS: {
        const status = await this.orquestrador.getStatus();
        this.enviar(EVENTOS.STATUS, status, msg.id);
        return;
      }

      case COMANDOS.START_JOB: {
        const payload = (msg.payload ?? {}) as { empresas?: unknown; keywords?: unknown };
        const empresas = Array.isArray(payload.empresas)
          ? payload.empresas.filter(
              (e): e is string => typeof e === "string" && e.trim().length > 0,
            )
          : [];
        const keywords = Array.isArray(payload.keywords)
          ? payload.keywords.filter(
              (k): k is string => typeof k === "string" && k.trim().length > 0,
            )
          : [];
        if (empresas.length === 0) {
          this.enviar(
            EVENTOS.ERROR,
            { code: "INVALID_PAYLOAD", message: "START_JOB exige ao menos 1 URL de empresa." },
            msg.id,
          );
          return;
        }
        const idsIniciados = await this.orquestrador.startJob({ empresas, keywords });
        this.enviar(EVENTOS.STATUS, { jobsIniciados: idsIniciados }, msg.id);
        return;
      }

      case COMANDOS.STOP_JOB:
        this.orquestrador.stopJob();
        this.enviar(EVENTOS.STATUS, await this.orquestrador.getStatus(), msg.id);
        return;

      case COMANDOS.CANCEL_JOB:
        this.orquestrador.cancelJob();
        this.enviar(EVENTOS.STATUS, await this.orquestrador.getStatus(), msg.id);
        return;

      case COMANDOS.OPEN_LOGIN:
        this.enviar(EVENTOS.LOGIN_OPENED, {}, msg.id);
        await this.orquestrador.abrirParaLogin();
        return;

      default:
        this.enviar(
          EVENTOS.ERROR,
          { code: "UNKNOWN_TYPE", message: `Comando não implementado: ${msg.type}` },
          msg.id,
        );
    }
  }
}
