# EC Projetos — Assets da Tela de Login (CRM SIMUL8)

Pacote de assets visuais **separados** para reconstrução da tela de login no CRM
em **React / HTML / CSS**. O formulário (campos, botão, links, estados) **não**
é entregue como imagem — deve ser implementado em código. Aqui estão apenas os
elementos visuais decorativos, o logo oficial e a especificação de layout.

> A tela de referência (`reference/login-screen-reference.png`) é a versão
> **aprovada**. Nenhum asset foi redesenhado. Nenhum SVG contém raster embutido
> nem base64.

---

## 1. Estrutura de arquivos

```
ec-projetos-login-assets/
├── README.md
├── reference/
│   └── login-screen-reference.png        Prévia da tela aprovada (referência visual)
├── logo/                                  Logo oficial — NÃO redesenhar (raster PNG transparente)
│   ├── login-logo-symbol-ec-white.png     Símbolo EC branco (usado no chip do card)
│   ├── login-logo-symbol-ec.png           Símbolo EC azul (fundos claros)
│   ├── login-logo-ec-horizontal.png       Lockup horizontal cor
│   └── login-logo-ec-horizontal-white.png Lockup horizontal branco
├── graphism/                              Grafismo de fundo (SVG vetorial, transparente)
│   ├── login-bg-arcs-topleft.svg          Arcos concêntricos — canto superior esquerdo
│   ├── login-bg-network-bottomright.svg   Rede logística (nós + rotas) — canto inferior direito
│   ├── login-bg-baseline.svg              Linhas técnicas horizontais de apoio
│   └── login-pattern-dots.svg             Padrão pontilhado (tile 26×26, repetível)
└── icons/                                 Ícones de linha (SVG, stroke currentColor)
    ├── login-icon-mail.svg                Campo E-mail
    ├── login-icon-lock.svg                Campo Senha
    ├── login-icon-eye.svg                 Mostrar senha
    ├── login-icon-eye-off.svg             Ocultar senha
    ├── login-icon-arrow-right.svg         Botão Entrar
    └── login-icon-status-dot.svg          Ponto de status do rodapé
```

---

## 2. Assets — função, uso e dimensões

### Logo (PNG transparente — raster, marca oficial)

Não existe versão SVG oficial da marca no arquivo de identidade; portanto o logo
é entregue em **PNG transparente** (não vetorizar / não redesenhar).

| Arquivo                              | Função                   | Uso                                                | Fundo          | Representa marca | alt           |
| ------------------------------------ | ------------------------ | -------------------------------------------------- | -------------- | ---------------- | ------------- |
| `login-logo-symbol-ec-white.png`     | Símbolo EC branco        | Dentro do chip azul do card (26×26 px renderizado) | Azul `#08295B` | Sim              | `EC Projetos` |
| `login-logo-symbol-ec.png`           | Símbolo EC azul          | Alternativa em fundo claro                         | Claro          | Sim              | `EC Projetos` |
| `login-logo-ec-horizontal.png`       | Lockup horizontal        | Cabeçalhos / fundos claros                         | Claro          | Sim              | `EC Projetos` |
| `login-logo-ec-horizontal-white.png` | Lockup horizontal branco | Fundos escuros                                     | Escuro         | Sim              | `EC Projetos` |

### Grafismo de fundo (SVG — decorativo, `aria-hidden="true"`)

| Arquivo                            | Função                        | Posição na tela                                      | viewBox        | Opacidade              | Decorativo      |
| ---------------------------------- | ----------------------------- | ---------------------------------------------------- | -------------- | ---------------------- | --------------- |
| `login-bg-arcs-topleft.svg`        | 5 arcos concêntricos          | Canto sup. esq., deslocado `top:-140px; left:-150px` | `0 0 520 520`  | traço `#2879ED` @ 0.14 | Sim (alt vazio) |
| `login-bg-network-bottomright.svg` | Rede logística (rotas + nós)  | Canto inf. dir., `bottom:-70px; right:-80px`         | `0 0 560 520`  | rotas 0.16 / nós 0.32  | Sim (alt vazio) |
| `login-bg-baseline.svg`            | 2 linhas técnicas horizontais | Full-bleed, `preserveAspectRatio="none"`             | `0 0 1440 900` | `#08295B` @ 0.04       | Sim (alt vazio) |
| `login-pattern-dots.svg`           | Padrão de pontos              | Tile repetível no fundo                              | `0 0 26 26`    | `#2879ED` @ 0.16       | Sim (alt vazio) |

### Ícones (SVG — `stroke: currentColor`, 24×24, stroke 1.8, joins arredondados)

| Arquivo                      | Função                  | Cor aplicada na tela        |
| ---------------------------- | ----------------------- | --------------------------- |
| `login-icon-mail.svg`        | Prefixo do campo E-mail | `#98A2B6`                   |
| `login-icon-lock.svg`        | Prefixo do campo Senha  | `#98A2B6`                   |
| `login-icon-eye.svg`         | Botão mostrar senha     | `#98A2B6` → hover `#2879ED` |
| `login-icon-eye-off.svg`     | Botão ocultar senha     | `#98A2B6` → hover `#2879ED` |
| `login-icon-arrow-right.svg` | Botão Entrar (18×18)    | `#FFFFFF` (currentColor)    |
| `login-icon-status-dot.svg`  | Ponto verde do rodapé   | `#2E8B57`                   |

> Todos os ícones herdam `currentColor` — defina a cor pelo `color` do container.
> São decorativos dentro do input: use `aria-hidden="true"` e mantenha o `<label>`
> como rótulo acessível real.

---

## 3. Especificação de layout

**Estrutura geral:** card único centralizado (horizontal e vertical) sobre fundo
claro institucional que ocupa `100vw × 100vh`. Não há split-screen nem painel
lateral. O grafismo é perceptível apenas nos cantos; o centro fica limpo.

- **Largura máxima do formulário (card):** `404px` (faixa recomendada 360–420 px).
- **Alinhamento:** `display:flex; align-items:center; justify-content:center`.
- **Padding do container:** `clamp(18px, 4vw, 56px)`.
- **Proporção área visual × formulário:** o formulário é o foco absoluto; o
  grafismo ocupa < ~15% da atenção visual (baixa opacidade, cantos).

### Fundo (100% CSS + SVG, sem raster pesado)

```css
background: radial-gradient(120% 120% at 50% 42%, #ffffff 0%, #f4f6fa 46%, #e9eef6 100%);
```

Camada de pontos (fade para o centro via mask):

```css
background-image: radial-gradient(rgba(40, 121, 237, 0.16) 1.3px, transparent 1.3px);
background-size: 26px 26px;
mask-image: radial-gradient(120% 110% at 50% 48%, transparent 30%, #000 78%);
```

> Alternativa: usar `graphism/login-pattern-dots.svg` como `background` repetível
> com o mesmo `mask-image`. Os SVGs de canto entram como `<img aria-hidden>` ou
> `background` absolutos, `pointer-events:none`.

---

## 4. Paleta de cores (HEX)

| Token                        | HEX       | Aplicação                            |
| ---------------------------- | --------- | ------------------------------------ |
| Navy institucional           | `#08295B` | Chip do logo, título do produto      |
| Navy escuro (gradiente chip) | `#103D87` | Topo do gradiente do chip            |
| Azul de ação (primário)      | `#2879ED` | Botão Entrar, links, foco, grafismo  |
| Azul hover                   | `#1F66D6` | Hover do botão                       |
| Azul press / link hover      | `#1A57BC` | Estado pressionado / hover de link   |
| Ciano acento                 | `#4FC3F7` | Reservado (grafismo/acento tech)     |
| Texto forte                  | `#0F1B33` | Título "Acessar CRM", texto do input |
| Texto médio                  | `#2F3346` | Labels                               |
| Texto secundário             | `#5B6172` | Subtítulo, eyebrow "EC PROJETOS"     |
| Texto rodapé                 | `#868CA0` | Rodapé "Ambiente interno"            |
| Ícone neutro                 | `#98A2B6` | Ícones dentro dos inputs             |
| Fundo app                    | `#F4F6FA` | Fundo base da viewport               |
| Fundo app (borda gradiente)  | `#E9EEF6` | Extremidade do radial-gradient       |
| Fundo input                  | `#F7F9FC` | Preenchimento dos campos             |
| Card                         | `#FFFFFF` | Fundo do card                        |
| Borda card                   | `#E3E8F0` | Hairline do card                     |
| Borda input                  | `#E1E7F0` | Borda dos campos                     |
| Divisor                      | `#EEF1F6` | Linha antes do rodapé                |
| Verde status                 | `#2E8B57` | Ponto do rodapé                      |

---

## 5. Tipografia

**Família única:** `Montserrat` (Google Fonts / self-host). Fallback:
`system-ui, sans-serif`.

| Elemento                   | Peso | Tamanho | Line-height | Letter-spacing     | Cor       |
| -------------------------- | ---- | ------- | ----------- | ------------------ | --------- |
| Título "Acessar CRM"       | 800  | 26px    | 1.15        | -0.01em            | `#0F1B33` |
| Nome produto "CRM SIMUL8"  | 800  | 17px    | 1.1         | 0.02em             | `#08295B` |
| Eyebrow "EC PROJETOS"      | 600  | 11px    | 1.1         | 0.16em (UPPERCASE) | `#5B6172` |
| Subtítulo                  | 400  | 14px    | 1.5         | —                  | `#5B6172` |
| Label (E-mail / Senha)     | 600  | 12.5px  | —           | 0.01em             | `#2F3346` |
| Texto do input             | 400  | 14px    | —           | —                  | `#0F1B33` |
| Botão "Entrar"             | 700  | 15px    | —           | 0.01em             | `#FFFFFF` |
| Link "Esqueci minha senha" | 600  | 13px    | —           | —                  | `#2879ED` |
| Rodapé                     | 500  | 11.5px  | —           | 0.04em             | `#868CA0` |

---

## 6. Espaçamentos, bordas, raios e sombras

Base de escala: **4px**.

**Card**

- Padding: `44px 44px 34px`
- Raio: `18px`
- Borda: `1px solid #E3E8F0`
- Sombra: `0 1px 2px rgba(11,18,38,.04), 0 18px 44px -20px rgba(8,41,91,.28)`

**Chip do logo**

- Tamanho: `44×44px` · Raio: `11px`
- Gradiente: `linear-gradient(150deg,#103D87,#08295B)`
- Sombra: `0 6px 16px -8px rgba(8,41,91,.6)`

**Inputs**

- Altura: `48px` · Raio: `11px` · Borda: `1.5px solid #E1E7F0` · Fundo: `#F7F9FC`
- Padding: `0 15px 0 44px` (e-mail) · `0 46px 0 44px` (senha, espaço p/ toggle)
- **Foco:** borda `#2879ED`, fundo `#FFFFFF`, ring `0 0 0 4px rgba(40,121,237,.14)`

**Botão Entrar**

- Altura: `50px` · Raio: `11px` · Fundo: `#2879ED`
- Sombra: `0 10px 22px -12px rgba(40,121,237,.85)`
- Hover: `#1F66D6` · Press: `#1A57BC` + `translateY(1px)`

**Gaps verticais**

- Chip → título: `30px` · Título → subtítulo: `6px` · Subtítulo → 1º campo: `28px`
- Label → input: `7px` · Entre campos: `20px` · Senha → botão: `26px`
- Botão → link: `20px` · Link → divisor: `26px` (divisor `1px #EEF1F6`, pad-top `18px`)

**Toggle mostrar/ocultar senha**

- Botão `34×34px`, raio `8px`, posicionado `right:8px` (centralizado vertical)
- Hover: cor `#2879ED`, fundo `#EEF4FE`

---

## 7. Comportamento responsivo

**Desktop (1920×1080 / 1440×900):** card `404px` perfeitamente centralizado;
grafismo dos cantos totalmente visível; fundo `100vw × 100vh`.

**Notebook (1366×768):** card totalmente visível sem scroll vertical (altura do
card ~560px < viewport). Sem ajuste necessário.

**Tablet:** card centralizado, largura mantida (`max-width:404px`); reduzir a
intensidade/tamanho do grafismo de canto se necessário.

**Mobile (< 480px):**

- Card ocupa quase toda a largura: `width:100%`, margem lateral `16–24px`.
- Campos e botão em largura total (já são `width:100%`).
- Reduzir padding do card para ~`28px 22px`.
- Simplificar o fundo: manter apenas o `radial-gradient` (pode ocultar
  `login-bg-arcs-topleft.svg` e `login-bg-network-bottomright.svg`).
- **Sem scroll horizontal.**

**Elementos que podem ser ocultados/reduzidos em telas pequenas:**
`login-bg-arcs-topleft.svg`, `login-bg-network-bottomright.svg`,
`login-bg-baseline.svg` e o padrão de pontos — todos decorativos, `aria-hidden`.

---

## 8. O que implementar em React / HTML / CSS (NÃO é asset)

Construir em código, preservando toda a lógica de autenticação existente
(Supabase Auth, sessão, redirect, proteção de rotas, loading, erros, prevenção
de duplo envio, mostrar/ocultar senha):

- Campo E-mail e campo Senha (com os ícones SVG como prefixo).
- Botão mostrar/ocultar senha (troca `login-icon-eye` / `login-icon-eye-off`).
- Botão "Entrar" (+ estado loading/disabled).
- Link "Esqueci minha senha".
- Labels, mensagens de erro, estados de foco/hover/erro/loading.
- Rodapé "EC Projetos • Ambiente interno".

## 9. Notas de acessibilidade

- **Representam a marca:** todos os arquivos em `logo/` — usar `alt="EC Projetos"`.
- **Decorativos (alt vazio / `aria-hidden="true"`):** tudo em `graphism/` e todos
  os ícones em `icons/` (o rótulo acessível vem do `<label>` do campo).
- Contraste do texto sobre card branco atende AA. Ring de foco de 4px garante
  visibilidade do estado ativo.
