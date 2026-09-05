# Teste local do CRM apontando para o CRM EC Projetos

> Só depois que a API REST do destino estiver respondendo normalmente — ver
> "⚠️ Bloqueio encontrado" em `resultado-validacao-crm-ec-projetos.md`. Este
> guia não altera o Lovable/produção — é só para rodar o CRM na sua
> máquina, temporariamente, contra o Supabase novo (CRM EC Projetos).

## 0. Pré-requisito: confirmar que a API está respondendo

Antes de tudo, confirme que o destino não está mais com o problema de
schema cache descrito na validação:

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" "https://biwzcyeziuggvnsvyyks.supabase.co/rest/v1/empresas?select=id&limit=1" -H "apikey: <publishable key do destino>"
```

Se retornar `200`, siga para o passo 1. Se retornar `404`, o bloqueio ainda
não foi resolvido — não adianta continuar, o app vai ficar em "Erro ao
carregar" em todas as telas.

## 1. Criar `.env.local` manualmente (nunca versionado)

`.env.local` já está no `.gitignore`. Editar (ou criar) o arquivo na raiz do
projeto com:

```env
VITE_SUPABASE_URL=https://biwzcyeziuggvnsvyyks.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable/anon key do projeto CRM EC Projetos>
```

A chave publicável/anon fica em: painel do Supabase → projeto
"CRM EC Projetos" → Project Settings → API → chave publicável/anon
(**nunca** a `secret`/`service_role`).

**Guardar os valores atuais de `.env.local` (origem) em algum lugar seguro
fora do repositório antes de sobrescrever**, para poder voltar rapidamente.

## 2. Instalar dependências, se necessário

```powershell
npm install
```

## 3. Rodar o CRM localmente

```powershell
npm run dev
```

Abrir a URL local mostrada no terminal (geralmente `http://localhost:8080`
ou a próxima porta livre).

## 4. Confirmar a conexão certa

Abrir o console do navegador (F12) — deve aparecer o host
`biwzcyeziuggvnsvyyks.supabase.co` (ver `src/lib/supabase-env-check.ts`). Se
aparecer qualquer outro host, `.env.local` não foi salvo corretamente ou o
servidor de dev precisa ser reiniciado.

## 5. Testar os módulos principais

- [ ] **Dashboard** — carrega, KPIs aparecem (45 empresas, 2.866 contatos),
      nenhum card em "Erro". Card "Atividades de hoje" aparece em destaque.
- [ ] **Empresas** — lista carrega; filtros e views (sem-abordagem,
      sem-contatos, conversa-ativa etc.) calculam corretamente.
- [ ] **Contatos** — lista carrega com os 2.866 registros esperados;
      paginação server-side funciona (`.range()`); view "Atividades de
      hoje" carrega.
- [ ] **Filtros** (Contatos, Empresas, Tarefas, Oportunidades, Negócios,
      Interações) — cada filtro retorna o subconjunto esperado.
- [ ] **Edição inline** (Contatos, Empresas) — grava e reflete na tela
      (testar status, prioridade, área, senioridade, follow-up).
- [ ] **Página individual do Contato** — cabeçalho, card "Próxima ação
      comercial", dados principais editáveis, mensagens sugeridas com
      botão "Copiar" funcionando.
- [ ] **Página individual da Empresa** — cabeçalho, cards de indicadores,
      card "Próxima ação comercial", grupos de contatos com "Exibir mais"/
      "Mostrar menos".
- [ ] **Negócios** — lista, formulário, vínculo com contatos (N:N).
- [ ] **Mensagens sugeridas** — idioma detectado corretamente (português/
      espanhol/inglês conforme país do contato), botão copiar funcionando.
- [ ] **Interações** — lista, registro de nova interação.
- [ ] **Tarefas** — lista, criação, conclusão.
- [ ] **Modelos** — lista de modelos de mensagem.
- [ ] **Configurações** — listas editáveis (`config_listas`).
- [ ] **Importar/Exportar** — exportação gera CSV completo do CRM EC
      Projetos.

## 6. Erros esperados se algo não estiver certo

- Erro de "schema cache"/tabela não encontrada em qualquer tela → o
  bloqueio de API REST (passo 0) ainda não foi resolvido, não é um bug do
  CRM.
- Contagens diferentes do esperado → conferir
  `resultado-validacao-crm-ec-projetos.md` e rodar a validação de novo.

## 7. Voltar para o Supabase antigo localmente

1. Restaurar `.env.local` com os valores anteriores (`mineops-crm`),
   guardados fora do repositório.
2. Reiniciar `npm run dev`.
3. Confirmar no console que o host voltou a ser
   `fhsjmfpivwlvamuiwqqd.supabase.co`.

## O que este teste local NÃO faz

- Não altera o Lovable nem a versão publicada do CRM.
- Não troca nenhuma variável de produção.
- É só a sua máquina, temporariamente, apontando para outro banco —
  reversível a qualquer momento restaurando `.env.local`.
- Não atualiza a extensão Chrome — isso é uma etapa manual separada, só
  depois do corte de produção confirmado (Supabase URL, publishable key,
  `host_permissions` em `manifest.json`, e `DEFAULT_SUPABASE_URL` em
  `background.js`/`options.js`).
