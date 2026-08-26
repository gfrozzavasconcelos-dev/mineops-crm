/**
 * Fundação compartilhada de identidade — este worker roda em Node/TypeScript
 * (sem a limitação de "script clássico sem bundler" que obriga as duas
 * extensões Chrome a manter um espelho manual sincronizado por
 * `scripts/sync-extension-*.ts`). Por isso, aqui a regra NUNCA é copiada: é
 * importada direto da fonte única (`src/lib/crm`). Qualquer mudança na regra
 * de identidade/dedupe do CRM já se aplica ao worker automaticamente, sem
 * gerar nem sincronizar nada.
 *
 * Este arquivo existe só para dar um ponto único de import dentro do worker
 * (extractor.ts/queue.ts nunca importam `../../src/lib/crm/*` diretamente) —
 * facilita trocar a origem no futuro sem tocar em múltiplos arquivos.
 */
export { normalizeLinkedinUrl, extrairSlugLinkedin } from "../../src/lib/crm/dedupe";
export {
  extrairAncoraAsciiSlug,
  calcularChaveComparacaoSlug,
  normalizarUrlLinkedin,
} from "../../src/lib/crm/linkedinIdentity";
