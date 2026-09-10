# MineOps LinkedIn Worker

Worker local (Node/TypeScript + Playwright) que executa a extração da
**LinkedIn Scr Extension** fora da janela do Chrome do usuário — headless,
sem depender de aba em foco. Pacote **separado** do CRM web de propósito:
Playwright nunca entra como dependência do build principal.

Arquitetura completa e decisões: ver a auditoria registrada na conversa do
Claude Code (branch `feature/linkedin-extensions-worker-architecture`).
Resumo:

- **Scr Extension** continua sendo a UI/controlador (popup, fila legada,
  CSV). Ganhou um **modo worker** opcional, via Chrome Native Messaging.
- **Este worker** é quem abre o navegador (Playwright, perfil dedicado) e
  faz a extração pesada em DOM quando o modo worker está ativo.
- **Modo legado** (janela do navegador do usuário, `content.js`/
  `scraper-core.js`) continua funcionando sem nenhuma mudança — é o
  fallback automático quando o worker não está instalado ou sem sessão.

## Por que um worker separado

Uma aba dentro do Chrome comum do usuário sofre _throttling_ de timers
quando não está em foco (política oficial do Chrome desde a versão 57) —
isso é uma limitação de plataforma, não um bug da extensão. Um processo de
navegador **separado** (Playwright, `--headless=new`) não compete pelo foco
da janela do usuário e por isso não sofre esse throttling. Ver também: [Chrome
background tabs](https://developer.chrome.com/blog/background_tabs),
[Playwright BrowserType.launchPersistentContext](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-persistent-context).

## Instalação

Pré-requisito: Node.js (o mesmo já usado pelo restante do repositório).

```bash
cd linkedin-worker
npm install
```

**Navegador usado: o Chrome real já instalado no sistema** (`channel:
"chrome"` no Playwright — confirmado em homologação real nesta tarefa,
funciona em modo headed e headless com perfil dedicado), não um Chromium
separado baixado pelo Playwright. Isso evita introduzir um segundo
navegador sem necessidade quando o usuário já tem Chrome instalado.
Ajustável via variável de ambiente `PLAYWRIGHT_CHANNEL` (ex.:
`PLAYWRIGHT_CHANNEL=chromium` num ambiente sem Chrome instalado — nesse
caso é preciso rodar `npx playwright install chromium` dentro de
`linkedin-worker/` antes).

## Primeiro login (obrigatório antes do modo headless funcionar)

O worker usa um **perfil de navegador dedicado**, separado do perfil normal
do Chrome do usuário — nunca lê, copia ou automatiza a sessão principal.

```bash
npm run login
```

Isso abre uma janela **visível** do Chromium na página de login do
LinkedIn. Faça login manualmente (usuário/senha/MFA, como sempre) e depois
**feche a janela**. A sessão fica salva no perfil dedicado
(`%APPDATA%\mineops-linkedin-worker\perfil-linkedin`) — as próximas
execuções podem rodar headless.

Sempre que o LinkedIn invalidar a sessão (expiração, checkpoint, logout em
outro lugar), repita este passo — nunca é automatizado.

## Registrar o Native Messaging Host (Windows)

**Não incluído automaticamente** — precisa de autorização e execução manual
do usuário (ver `native-messaging/install-windows.ps1`).

1. Carregue a "LinkedIn Scr Extension" em `chrome://extensions` (modo
   desenvolvedor) e copie o **ID da extensão** mostrado ali (32 letras).
2. Rode, num PowerShell comum (sem precisar de administrador — usa só
   `HKCU`):

   ```powershell
   cd linkedin-worker\native-messaging
   .\install-windows.ps1 -ExtensionId "<ID copiado>"
   ```

3. Recarregue a extensão. O popup deve passar a mostrar "Worker local
   disponível".

Para desfazer:

```powershell
cd linkedin-worker\native-messaging
.\uninstall-windows.ps1
```

(Idempotente — rodar de novo, ou rodar sem nunca ter instalado, nunca é
erro.)

## Operação normal

Uma vez instalado e com sessão válida, o popup da Scr Extension mostra a
opção "Usar worker local" habilitada. Marcar essa opção e clicar em
"Iniciar coleta" envia o job para o worker; a coleta acontece sem nenhuma
janela visível. O CSV automático por empresa e o modo legado continuam
funcionando exatamente como antes.

## Fallback / troubleshooting

| Situação no popup                           | O que fazer                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Worker local não encontrado"               | Native Messaging Host não está registrado — rode `install-windows.ps1` (acima) ou continue no modo legado (checkbox desmarcado, sempre disponível). |
| "sem sessão do LinkedIn" / "sessão expirou" | Rode `npm run login` de novo.                                                                                                                       |
| Job fica "falhou" repetidamente             | Veja `%APPDATA%\mineops-linkedin-worker\worker.log` (nunca contém senha/token/cookie).                                                              |
| Quer voltar 100% ao modo antigo             | Desmarque "Usar worker local" no popup, ou rode `uninstall-windows.ps1` — nada no modo legado depende do worker.                                    |

### Login via Google ("Não foi possível fazer login... este navegador pode não ser seguro")

Achado real (homologação de 2026-08-19): se a conta do LinkedIn usa **"Continuar
com o Google"**, o próprio Google recusa o login dentro da janela do worker —
ele detecta a flag de automação que o Playwright sempre injeta no Chrome,
**independente de quem está digitando**. Isso não é um bug deste projeto e
**não deve ser contornado** (desligar essa flag seria exatamente a evasão
anti-bot que esta arquitetura proíbe).

- Se a conta também tiver login direto por **e-mail e senha** do LinkedIn
  (não pelo botão do Google), use esse caminho na mesma janela — não passa
  pela tela de bloqueio do Google.
- Se a conta só existir via Google, o login automatizado neste perfil
  dedicado não é possível hoje — limite real da combinação Playwright +
  verificação de automação do Google, documentado aqui em vez de escondido.

## Logs

`%APPDATA%\mineops-linkedin-worker\worker.log` — um evento estruturado por
linha (JSON), nunca token/senha/cookie/header de autenticação. `stdout`
deste processo é reservado para o protocolo Native Messaging — nunca use
`console.log` no código do worker.

## Reverter completamente

1. Desmarcar "Usar worker local" no popup (volta a usar só o modo legado
   imediatamente).
2. `native-messaging\uninstall-windows.ps1` (remove o registro do host).
3. Apagar `%APPDATA%\mineops-linkedin-worker\` (remove sessão, fila e logs
   — opcional, só se quiser limpar todo o rastro local).
4. `npm uninstall` não é necessário — o pacote `linkedin-worker/` é
   independente e pode simplesmente ser ignorado/apagado sem afetar o CRM
   web nem as extensões.

## Testes

```bash
npm test        # node:test via tsx — nenhum navegador real é aberto
npm run typecheck
```

Nenhum teste automatizado faz login real, abre o Chromium de verdade ou
acessa o LinkedIn — toda a lógica de extração/fila/protocolo é testada com
páginas e portas fake (ver `src/*.test.ts`).
