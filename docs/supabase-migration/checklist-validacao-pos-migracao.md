# Checklist de validação pós-migração

> Rodar depois de restaurar dados no destino (ambiente de teste local
> primeiro, depois em produção após o corte). Ver
> `MIGRACAO_SUPABASE.md` Seções 13 e 14 para o detalhamento de cada item.

## Módulos do CRM

- [ ] **Dashboard** — carrega, KPIs corretos, sem card em "Erro".
- [ ] **Empresas** — lista carrega, abas/filtros calculados corretamente.
- [ ] **Contatos** — lista carrega com dados corretos.
- [ ] **Paginação server-side** (Contatos) — `.range()` funciona, contagem
      total bate com o Table Editor do Supabase.
- [ ] **Filtros** (Contatos, Empresas, Tarefas, Oportunidades, Negócios,
      Interações) — cada filtro retorna o subconjunto esperado.
- [ ] **Edição inline** (Contatos, Empresas) — grava e reflete
      imediatamente na tela.
- [ ] **Páginas individuais** — Contato (`/contatos/$id`) e Empresa
      (`/empresas/$id`) carregam com todos os dados relacionados
      (interações, tarefas, oportunidades, negócios vinculados).
- [ ] **Interações** — lista, registro de nova interação, vínculo com
      contato/empresa corretos.
- [ ] **Tarefas** — lista, criação, conclusão, vencimento calculado certo.
- [ ] **Oportunidades** — Kanban carrega, drag/mudança de etapa grava.
- [ ] **Negócios** — lista, formulário, vínculo com contatos (N:N) corretos.
- [ ] **Modelos** — lista de modelos de mensagem carrega e edita.
- [ ] **Configurações** — listas editáveis (`config_listas`) carregam e
      salvam.
- [ ] **Importar/Exportar** — exportação gera CSV completo; importação
      mostra prévia de dedup antes de gravar (nada grava sem confirmação).
- [ ] **Extensão Chrome** — depois de atualizar `manifest.json`/
      `background.js`/`options.js` e reconfigurar a chave: consulta um
      contato existente e atualiza status com sucesso confirmado.

## Performance e erros

- [ ] **Performance percebida** — tempo de carregamento do Dashboard e de
      Contatos comparável ou melhor que antes da migração (medir, não só
      "parece mais rápido").
- [ ] **Erros no console** — nenhum erro novo além do já conhecido
      (hydration mismatch do `data-tsd-source`, documentado em tarefas
      anteriores como artefato do dev tool do Lovable).
- [ ] **Erros de RLS** — nenhum erro `SUPABASE_FORBIDDEN_RLS`/401/403 em
      nenhuma tela, com a chave publicável/anon configurada.

## Build e deploy

- [ ] **Build** — `npm run build` passa sem erro.
- [ ] **Deploy** — publicação (Lovable Publish) bem-sucedida, com a
      confirmação de host correta no console
      (`[Supabase] Host conectado: ...`) depois de publicado.
