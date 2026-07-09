# Template de variáveis — teste local com o novo Supabase

> Só um template de referência. Nenhum valor real aqui. Copiar os nomes para
> `.env.local` (nunca para `.env` versionado) e preencher manualmente com os
> valores reais do projeto de teste — nunca commitar o resultado.

## Variáveis necessárias para teste local do CRM (`.env.local`)

```env
VITE_SUPABASE_URL=https://aqgesrlhzudwgozrmwpo.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable/anon key do EC Data>
```

(`client.ts` também aceita `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY`, sem o
prefixo `VITE_`, como fallback — ver `docs/configuracao-ambiente-lovable.md`.
Para uso local basta a forma com `VITE_`.)

## Variáveis necessárias para rodar os scripts de migração (só no terminal)

Usadas por `scripts/backup-supabase-data.ts` e
`scripts/import-to-new-supabase.ts` — nunca em arquivo, só exportadas na
sessão do terminal:

```powershell
# Origem (mineops-crm) — para rodar npm run backup:supabase
$env:OLD_SUPABASE_URL = "https://fhsjmfpivwlvamuiwqqd.supabase.co"
$env:OLD_SUPABASE_KEY = "<chave da origem — publicável/anon, local>"

# Destino (EC Data) — para rodar npm run migrate:new-supabase
$env:NEW_SUPABASE_URL = "https://aqgesrlhzudwgozrmwpo.supabase.co"
$env:NEW_SUPABASE_KEY = "<chave do destino — publicável/anon, local>"
```

Os dois scripts também aceitam `VITE_SUPABASE_URL`/
`VITE_SUPABASE_PUBLISHABLE_KEY` (via variável de ambiente ou `.env`/
`.env.local`) como fallback — **atenção**: se `OLD_SUPABASE_URL`/
`NEW_SUPABASE_URL` não estiverem definidas, os scripts caem nesse fallback
silenciosamente, que pode apontar para um projeto diferente do esperado se
`.env`/`.env.local` já tiverem credenciais de outra migração salvas.
**Sempre conferir o aviso de project ref impresso no início da execução.**

## Aviso

- **Nunca commitar `.env`, `.env.local` ou `.env.production` com valores
  reais.** Os três já estão no `.gitignore`.
- Usar sempre a chave **publicável/anon**, nunca a `service_role`/`secret`.
- Ao terminar o teste local, se o projeto de teste for descartado, lembrar de
  revogar/rotacionar a chave usada, se ela tiver sido compartilhada em algum
  canal (chat, e-mail) — nunca só "confiar" que ninguém mais vai usá-la.

## Orientação para atualizar a extensão Chrome

Depois de confirmado que o projeto novo é o definitivo (não durante o teste
local isolado), atualizar manualmente:

1. **Supabase URL** — em `chrome-extension/options.html`, abrir a extensão
   (`chrome://extensions` → MineOps CRM → Opções) e colar a nova URL no
   campo "Supabase URL".
2. **Supabase anon/publishable key** — colar a nova chave publicável no
   campo correspondente das opções (nunca a `service_role`).
3. **`host_permissions` no `manifest.json`** — só se o host mudar (novo
   project ref) — precisa ser editado no código-fonte da extensão e
   recarregado em `chrome://extensions`, não é configurável pela tela de
   opções.
4. **`DEFAULT_SUPABASE_URL` em `background.js`** — idem, editar no
   código-fonte (constante hardcoded, usada só como valor padrão do campo de
   opções).
5. **`DEFAULT_SUPABASE_URL` em `options.js`** — mesma constante, definida
   separadamente neste arquivo (achado na revisão desta tarefa — ver
   `MIGRACAO_SUPABASE.md` Seção 4.6) — precisa ser atualizada junto com a de
   `background.js`, senão as duas telas mostram URLs padrão diferentes.

Nenhuma dessas 5 atualizações foi feita nesta tarefa — só documentadas aqui
para quando a migração for de fato executada.
