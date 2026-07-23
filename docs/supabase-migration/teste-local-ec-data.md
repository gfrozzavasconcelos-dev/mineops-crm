# Teste local do CRM apontando para o EC Data

> Só depois que a importação real estiver feita e validada (ver
> `resultado-validacao-ec-data.md`). Este guia não altera o Lovable/produção
> — é só para rodar o CRM na sua máquina, temporariamente, contra o Supabase
> novo.

## 1. Criar `.env.local` manualmente (nunca versionado)

`.env.local` já está no `.gitignore`. Editar (ou criar) o arquivo na raiz do
projeto com:

```env
VITE_SUPABASE_URL=https://aqgesrlhzudwgozrmwpo.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable/anon key do projeto EC Data>
```

A chave publicável/anon do EC Data fica em: painel do Supabase → projeto
"EC Data" → Project Settings → API → chave publicável/anon (**nunca** a
`service_role`/`secret`).

**Não sobrescrever `.env.local` sem necessidade** — se ele já aponta para o
`mineops-crm` e você quiser alternar entre os dois, guarde os dois blocos de
variáveis em algum lugar seguro fora do repositório (gestor de senhas) para
poder trocar de volta rapidamente.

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

Abrir o console do navegador (F12) — deve aparecer:

```
[Supabase] Host conectado: aqgesrlhzudwgozrmwpo.supabase.co
```

(Implementado em `src/lib/supabase-env-check.ts`.) Se aparecer qualquer
outro host, `.env.local` não foi salvo corretamente ou o servidor de dev
precisa ser reiniciado.

## 5. Testar os módulos principais

- [ ] **Dashboard** — carrega, KPIs aparecem, nenhum card em "Erro".
- [ ] **Empresas** — lista carrega; abas (sem-abordagem, sem-contatos,
      conversa-ativa etc.) calculam corretamente.
- [ ] **Contatos** — lista carrega com os dados esperados.
- [ ] **Filtros** (Contatos, Empresas, Tarefas, Oportunidades, Negócios,
      Interações) — cada filtro retorna o subconjunto esperado.
- [ ] **Paginação server-side** (Contatos) — `.range()` funciona, contagem
      total bate com o Table Editor do EC Data.
- [ ] **Edição inline** (Contatos, Empresas) — grava e reflete na tela.
- [ ] **Páginas individuais** — Contato e Empresa carregam com os dados
      relacionados (interações, tarefas, oportunidades, negócios).
- [ ] **Negócios** — lista, formulário, vínculo com contatos (N:N).
- [ ] **Oportunidades** — Kanban carrega, mudança de etapa grava.
- [ ] **Interações** — lista, registro de nova interação.
- [ ] **Tarefas** — lista, criação, conclusão.
- [ ] **Modelos** — lista de modelos de mensagem.
- [ ] **Configurações** — listas editáveis (`config_listas`).
- [ ] **Importar/Exportar** — exportação gera CSV completo do EC Data.

## 6. Erros esperados se o schema não estiver pronto

Se aparecer erro de "schema cache"/tabela não encontrada em qualquer tela,
é sinal de que as 6 migrations (`supabase/migrations/*.sql`) ainda não foram
aplicadas no EC Data — não é um bug do CRM. Ver
`docs/supabase-migration/resultado-validacao-ec-data.md`, seção "Pré-requisito
ainda não confirmado".

## 7. Voltar para o Supabase antigo localmente

1. Restaurar `.env.local` com os valores anteriores
   (`VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` do `mineops-crm`),
   guardados fora do repositório.
2. Reiniciar `npm run dev`.
3. Confirmar no console que o host voltou a ser
   `fhsjmfpivwlvamuiwqqd.supabase.co`.

## O que este teste local NÃO faz

- Não altera o Lovable nem a versão publicada do CRM.
- Não troca nenhuma variável de produção.
- É só a sua máquina, temporariamente, apontando para outro banco — reversível
  a qualquer momento restaurando `.env.local`.
