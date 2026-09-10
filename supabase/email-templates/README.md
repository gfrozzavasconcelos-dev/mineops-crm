# Templates de e-mail do Supabase Auth

Fonte de verdade VERSIONADA dos templates de e-mail do projeto
`biwzcyeziuggvnsvyyks` (CRM EC Projetos). O Supabase não expõe uma forma de
aplicar isto via migration/CLI — precisa ser colado manualmente em
**Authentication > Emails** no dashboard, ou aplicado via
`PATCH /v1/projects/{ref}/config/auth` da Management API com um token que
tenha papel **Owner/Administrator** na organização (um token só-leitura/
Developer recebe 403 nesse endpoint — confirmado durante a tarefa de
recuperação de senha, 2026-08-26).

## Pendente de aplicação (requer permissão elevada)

| Campo (dashboard)             | Campo (API)                         | Valor                                                                                                                                                                                  |
| ----------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site URL                      | `site_url`                          | `https://crm.ecprojetos.com.br` (estava `http://localhost:3000` — causa raiz real do link de recuperação nunca funcionar em produção)                                                  |
| Redirect URLs                 | `uri_allow_list`                    | `https://crm.ecprojetos.com.br/redefinir-senha,http://localhost:8080/redefinir-senha` (estava **vazio** — o Supabase rejeita qualquer `redirectTo` fora desta lista e cai no Site URL) |
| Reset Password — Subject      | `mailer_subjects_recovery`          | `Redefinir senha — CRM EC Projetos` (estava "Reset your password", em inglês, sem identidade)                                                                                          |
| Reset Password — Message body | `mailer_templates_recovery_content` | conteúdo de [`recovery.html`](./recovery.html) nesta pasta                                                                                                                             |

Depois de aplicar, confirmar com:

```
curl -s "https://api.supabase.com/v1/projects/biwzcyeziuggvnsvyyks/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | \
  node -e "const j=JSON.parse(require('fs').readFileSync(0));console.log(j.site_url, j.uri_allow_list)"
```

## SMTP de produção — decisão: Resend

`smtp_host` está `null` — o projeto usa o mailer padrão do Supabase, com
`rate_limit_email_sent: 2` (2 e-mails/hora no projeto inteiro) e sem
domínio/remetente próprio. Inadequado para produção real (ver relatório da
tarefa). A empresa não tinha SMTP corporativo pronto — decisão (2026-08-26):
usar [Resend](https://resend.com) (provedor transacional, free tier
generoso, configuração SMTP simples).

**Passos (fora do alcance desta sessão — exigem conta própria da empresa):**

1. Criar conta em resend.com com um e-mail da própria EC Projetos.
2. Adicionar e verificar o domínio `ecprojetos.com.br` (Resend fornece os
   registros DNS — normalmente 1 TXT de verificação + registros SPF/DKIM/
   DMARC; adicionar no provedor de DNS onde o domínio está gerenciado).
3. Criar um remetente, ex.: `naoresponda@ecprojetos.com.br`.
4. Gerar as credenciais SMTP do Resend (host/porta/usuário/senha — o
   usuário SMTP costuma ser literalmente `resend`, a senha é a API key).

**Depois de ter as credenciais**, aplicar via o mesmo `PATCH` acima (junto
com Site URL/Redirect URLs, token com papel Owner/Administrator):

| Campo (API)        | Valor                                                                   |
| ------------------ | ----------------------------------------------------------------------- |
| `smtp_host`        | host SMTP do Resend                                                     |
| `smtp_port`        | porta SMTP do Resend (normalmente 587)                                  |
| `smtp_user`        | usuário SMTP do Resend                                                  |
| `smtp_pass`        | API key do Resend (secret — nunca versionar, nunca colar em log/commit) |
| `smtp_sender_name` | `CRM EC Projetos`                                                       |
| `smtp_admin_email` | `naoresponda@ecprojetos.com.br` (ou o remetente escolhido)              |

Depois de configurado, também vale revisar `rate_limit_email_sent` (o limite
de 2/hora é do mailer PADRÃO — com Custom SMTP configurado, aumentar para um
valor compatível com o uso real esperado).
