# %% [markdown]
# # Auditoria de Contatos — CRM SIMUL8 (EC Projetos)
#
# Script para **Google Colab** (também roda como script Python comum) que
# audita uma exportação de contatos do Notion/CRM: detecta duplicidades,
# inconsistências e problemas de qualidade, e gera uma base corrigida segura
# para uso posterior — **sem alterar automaticamente o CRM ou o Supabase**.
#
# - Não importa nada no Supabase.
# - Não altera o CRM.
# - Não altera RLS/autenticação.
# - Todas as saídas ficam disponíveis para download no próprio Colab; nenhum
#   dado real deve ser commitado neste repositório (ver
#   `notebooks/README_AUDITORIA_CONTATOS.md`).
#
# Cole este arquivo inteiro num notebook do Google Colab (cada bloco
# `# %%`/`# %% [markdown]` já é reconhecido como uma célula por ferramentas
# como Jupytext/VS Code — em Colab, basta colar tudo numa célula ou dividir
# manualmente pelos marcadores).

# %%
# `from __future__ import annotations` precisa ser a primeira instrução
# executável do arquivo (permite escrever "str | None" etc. em qualquer
# versão do Python >= 3.7, não só 3.10+ — importante porque não sabemos de
# antemão qual versão o Colab vai usar).
from __future__ import annotations

import sys

EM_COLAB = "google.colab" in sys.modules

# %% [markdown]
# ## 1. Instalação de dependências (só quando faltar)
#
# `pandas`/`numpy` já vêm instalados no Colab. `rapidfuzz` (fuzzy matching)
# e `openpyxl` (leitura/escrita de `.xlsx`) geralmente precisam ser
# instalados — usa `pip` via `subprocess` (funciona igual dentro e fora do
# Colab; não depende de comandos mágicos do IPython como `%pip`, que
# quebrariam a execução como script Python puro).

# %%
def _instalar_se_faltar(pacotes: list[str]) -> None:
    import importlib
    import subprocess

    faltando = []
    for pacote in pacotes:
        try:
            importlib.import_module(pacote)
        except ImportError:
            faltando.append(pacote)
    if not faltando:
        return
    print(f"Instalando dependências ausentes: {faltando}...")
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *faltando], check=True)


_instalar_se_faltar(["rapidfuzz", "openpyxl"])

# %% [markdown]
# ## 2. Imports

# %%
import io
import re
import unicodedata
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

try:
    from rapidfuzz import fuzz
except ImportError:
    fuzz = None  # tratado nas funções de fuzzy matching abaixo (aviso, não trava o script)

# %% [markdown]
# ## 3. Listas oficiais (régua do CRM)
#
# Mesma régua oficial já usada no CRM (`src/lib/crm/situacao.ts` e
# `CLAUDE.md`) — **não** um vocabulário próprio deste script. Os status
# antigos "Conexão aceita"/"Conectado" foram descontinuados no CRM e são
# tratados aqui como *aliases* que normalizam para "Convite enviado" (mesma
# regra do CRM), em vez de serem aceitos como status finais válidos —
# garante que este script sinalize a mesma inconsistência que o CRM já
# corrige na importação, em vez de validar um vocabulário desatualizado.

STATUS_OFICIAIS = [
    "Não abordado",
    "Convite enviado",
    "Mensagem enviada",
    "Respondeu",
    "E-mail enviado",
    "Apresentação enviada",
    "Follow-up necessário",
    "Reunião agendada",
    "Reunião realizada",
    "Oportunidade criada",
    "Sem interesse",
    "Sem fit",
    "Perdido",
    "Cliente",
]

PRIORIDADES_OFICIAIS = ["Alta", "Média", "Baixa", "Descartar"]

SENIORIDADES_OFICIAIS = [
    "C-Level",
    "VP",
    "Diretor",
    "Head",
    "Superintendente",
    "Gerente",
    "Coordenador",
    "Especialista",
    "Analista",
    "Supervisor",
    "Técnico",
    "Outro",
]

AREAS_OFICIAIS = [
    "Operações",
    "Planejamento",
    "Engenharia",
    "Projetos",
    "TI/Inovação",
    "Melhoria Contínua/Excelência Operacional",
]

# Colunas padrão que o script tenta reconhecer em qualquer exportação.
COLUNAS_PADRAO = [
    "nome",
    "empresa",
    "cargo",
    "linkedin",
    "email",
    "telefone",
    "status",
    "prioridade",
    "area",
    "senioridade",
    "responsavel",
    "pais",
    "idioma",
    "observacoes",
    "mensagem_sugerida",
]

# %% [markdown]
# ## 4. Funções de normalização de texto (base para tudo o resto)

# %%
def remover_acentos(texto: str) -> str:
    """Remove acentuação (NFD + filtro de combining marks), mantém o resto."""
    if texto is None:
        return ""
    nfkd = unicodedata.normalize("NFD", str(texto))
    return "".join(c for c in nfkd if not unicodedata.combining(c))


def limpar_espacos(texto: str) -> str:
    """Remove espaços duplicados e nas pontas."""
    if texto is None:
        return ""
    return re.sub(r"\s+", " ", str(texto)).strip()


def normalizar_texto(texto: str) -> str:
    """Chave de comparação: minúsculo, sem acento, sem espaço duplicado."""
    return remover_acentos(limpar_espacos(texto)).lower()


_CONECTIVOS_MINUSCULOS = {"de", "da", "do", "das", "dos", "e"}


def _titulo_pt(texto: str) -> str:
    """Title-case respeitando conectivos comuns em português (de/da/do/e)."""
    palavras = limpar_espacos(texto).split(" ")
    resultado = []
    for i, palavra in enumerate(palavras):
        chave = palavra.lower()
        if i > 0 and chave in _CONECTIVOS_MINUSCULOS:
            resultado.append(chave)
        else:
            resultado.append(palavra[:1].upper() + palavra[1:].lower() if palavra else palavra)
    return " ".join(resultado)


def normalizar_nome(nome: str) -> str:
    """Nome: espaços limpos + title-case (preserva acentos, só ajusta caixa)."""
    if not nome:
        return ""
    return _titulo_pt(limpar_espacos(nome))


def normalizar_empresa(empresa: str) -> str:
    """Empresa: espaços limpos + title-case leve (não mexe em siglas isoladas)."""
    if not empresa:
        return ""
    limpo = limpar_espacos(empresa)
    # Preserva tokens já totalmente maiúsculos com 2-5 letras (siglas: "CBMM", "EDP")
    palavras = limpo.split(" ")
    resultado = []
    for p in palavras:
        if p.isupper() and 2 <= len(p) <= 5:
            resultado.append(p)
        else:
            resultado.append(p[:1].upper() + p[1:].lower() if p else p)
    return " ".join(resultado)


def normalizar_email(email: str) -> str:
    """E-mail: minúsculo + sem espaços. Não valida formato agressivamente."""
    if not email:
        return ""
    return limpar_espacos(email).lower()


def normalizar_telefone(telefone: str) -> str:
    """Telefone: mantém dígitos e um '+' inicial opcional, remove o resto."""
    if not telefone:
        return ""
    bruto = str(telefone).strip()
    prefixo = "+" if bruto.startswith("+") else ""
    digitos = re.sub(r"\D", "", bruto)
    return f"{prefixo}{digitos}" if digitos else ""


_LINKEDIN_HOST_RE = re.compile(r"(^|\.)linkedin\.com$", re.IGNORECASE)
_LINKEDIN_PATH_RE = re.compile(r"^/in/([^/]+)/?$", re.IGNORECASE)


def normalizar_linkedin(url: str):
    """
    Normaliza URL do LinkedIn para "https://www.linkedin.com/in/<slug>".
    Retorna (url_normalizada_ou_None, valido: bool).

    Regras: só aceita perfil de pessoa (/in/<slug>), remove query/hash/barra
    final, força lowercase. Qualquer outra seção do LinkedIn (empresa, feed,
    jobs, sales, learning, grupos, buscas) ou texto que não seja uma URL do
    LinkedIn retorna (None, False) — mesma lógica de
    `chrome-extension/linkedin-utils.js` (normalizeLinkedinUrl), para manter
    as duas normalizações consistentes entre si.
    """
    if not url or not str(url).strip():
        return None, False

    bruto = limpar_espacos(url)
    # Aceita entradas sem esquema (ex.: "linkedin.com/in/fulano").
    if not re.match(r"^https?://", bruto, re.IGNORECASE):
        bruto = "https://" + bruto

    try:
        from urllib.parse import urlparse

        partes = urlparse(bruto)
    except Exception:
        return None, False

    if partes.scheme not in ("http", "https"):
        return None, False
    if not _LINKEDIN_HOST_RE.search(partes.netloc.lower()):
        return None, False

    m = _LINKEDIN_PATH_RE.match(partes.path)
    if not m or not m.group(1):
        return None, False

    slug = m.group(1).strip().lower()
    if not slug:
        return None, False

    return f"https://www.linkedin.com/in/{slug}", True


def _melhor_match_lista(valor: str, oficiais: list[str], aliases: dict[str, str] | None = None):
    """
    Casa `valor` (livre) contra uma lista oficial, por chave normalizada
    (sem acento/caixa). `aliases` mapeia chave-normalizada-de-alias -> valor
    oficial (ex.: "conexao aceita" -> "Convite enviado"). Retorna o valor
    oficial se encontrado, senão None.
    """
    if not valor or not str(valor).strip():
        return None
    chave = normalizar_texto(valor)
    if aliases and chave in aliases:
        return aliases[chave]
    for oficial in oficiais:
        if normalizar_texto(oficial) == chave:
            return oficial
    return None


_ALIASES_STATUS = {
    # Status antigos/descontinuados do CRM — normalizam para "Convite enviado"
    # (mesma regra de src/lib/crm/situacao.ts). "Em conversa" é resíduo do
    # modelo simplificado anterior, normaliza para "Respondeu".
    "conexao aceita": "Convite enviado",
    "conectado": "Convite enviado",
    "convite enviado/conectado": "Convite enviado",
    "convite aceito": "Convite enviado",
    "em conversa": "Respondeu",
    "nao iniciado": "Não abordado",
    "sem abordagem": "Não abordado",
}

_ALIASES_PRIORIDADE = {
    "high": "Alta",
    "medium": "Média",
    "medio": "Média",
    "low": "Baixa",
    "discard": "Descartar",
}

_ALIASES_SENIORIDADE = {
    "diretoria": "Diretor",
    "gerencia": "Gerente",
    "gerência": "Gerente",
    "coordenacao": "Coordenador",
    "coordenação": "Coordenador",
    "supervisao": "Supervisor",
    "supervisão": "Supervisor",
    "senior": "Especialista",
    "sr": "Especialista",
    "jr": "Analista",
    "junior": "Analista",
}

_ALIASES_AREA = {
    "ti": "TI/Inovação",
    "tecnologia": "TI/Inovação",
    "tecnologia da informacao": "TI/Inovação",
    "inovacao": "TI/Inovação",
    "melhoria continua": "Melhoria Contínua/Excelência Operacional",
    "excelencia operacional": "Melhoria Contínua/Excelência Operacional",
    "operacoes": "Operações",
    "engenharia de projetos": "Engenharia",
}


def normalizar_status(valor: str) -> str:
    """Retorna o status oficial correspondente, ou o valor original limpo se não reconhecido."""
    match = _melhor_match_lista(valor, STATUS_OFICIAIS, _ALIASES_STATUS)
    return match if match else limpar_espacos(valor)


def normalizar_prioridade(valor: str) -> str:
    match = _melhor_match_lista(valor, PRIORIDADES_OFICIAIS, _ALIASES_PRIORIDADE)
    return match if match else limpar_espacos(valor)


def normalizar_senioridade(valor: str) -> str:
    match = _melhor_match_lista(valor, SENIORIDADES_OFICIAIS, _ALIASES_SENIORIDADE)
    return match if match else limpar_espacos(valor)


def normalizar_area(valor: str) -> str:
    match = _melhor_match_lista(valor, AREAS_OFICIAIS, _ALIASES_AREA)
    return match if match else limpar_espacos(valor)


# %% [markdown]
# ## 5. Upload e leitura robusta do arquivo (Colab)

# %%
def _upload_arquivo_colab() -> tuple[str, bytes]:
    """Abre o seletor de upload do Colab e retorna (nome_arquivo, conteudo_bytes)."""
    from google.colab import files  # import local — só existe no Colab

    print("Selecione o arquivo exportado do Notion/CRM (.csv ou .xlsx)...")
    uploaded = files.upload()
    if not uploaded:
        raise RuntimeError("Nenhum arquivo foi enviado.")
    if len(uploaded) > 1:
        print(
            f"Aviso: {len(uploaded)} arquivos enviados — usando apenas o primeiro "
            "(rode esta célula de novo para processar outro arquivo)."
        )
    nome_arquivo = next(iter(uploaded.keys()))
    return nome_arquivo, uploaded[nome_arquivo]


def ler_planilha(nome_arquivo: str, conteudo: bytes) -> pd.DataFrame:
    """
    Leitura robusta de CSV/Excel:
    - Excel (.xlsx/.xls): via openpyxl.
    - CSV: tenta utf-8, utf-8-sig, latin1 (nessa ordem), com detecção de
      separador (vírgula, ponto-e-vírgula, tab).
    """
    extensao = nome_arquivo.lower().rsplit(".", 1)[-1] if "." in nome_arquivo else ""

    if extensao == "xlsx":
        df = pd.read_excel(io.BytesIO(conteudo), engine="openpyxl", dtype=str)
        print(f"Lido como Excel: {nome_arquivo}")
        return df
    if extensao == "xls":
        raise RuntimeError(
            "Arquivo .xls (formato binário antigo do Excel) não é suportado — "
            "reexporte como .xlsx ou .csv."
        )

    if extensao != "csv":
        print(f"Aviso: extensão '.{extensao}' não reconhecida — tentando ler como CSV.")

    ultimo_erro = None
    for encoding in ("utf-8", "utf-8-sig", "latin1"):
        try:
            texto = conteudo.decode(encoding)
            df = pd.read_csv(io.StringIO(texto), sep=None, engine="python", dtype=str)
            print(f"Lido como CSV (encoding={encoding}, separador detectado automaticamente).")
            return df
        except Exception as e:  # decode, parser ou sniffer de separador podem falhar de várias formas
            ultimo_erro = e
            continue
    raise RuntimeError(f"Não foi possível ler o CSV com nenhum encoding testado. Último erro: {ultimo_erro}")


def carregar_base(caminho_local: str | None = None) -> pd.DataFrame:
    """
    Ponto de entrada de upload: usa o seletor do Colab se disponível,
    senão pede um caminho de arquivo local (para rodar fora do Colab).
    """
    if EM_COLAB:
        nome_arquivo, conteudo = _upload_arquivo_colab()
    else:
        if not caminho_local:
            raise RuntimeError(
                "Fora do Colab: chame carregar_base(caminho_local='caminho/para/arquivo.csv')."
            )
        nome_arquivo = caminho_local
        with open(caminho_local, "rb") as f:
            conteudo = f.read()

    df = ler_planilha(nome_arquivo, conteudo)
    df.columns = [str(c) for c in df.columns]
    print(f"\nLinhas: {len(df)} | Colunas: {len(df.columns)}")
    print(f"Colunas originais: {list(df.columns)}")
    return df


# %% [markdown]
# ## 6. Mapeamento automático de colunas

# %%
EQUIVALENCIAS_COLUNAS: dict[str, list[str]] = {
    "nome": ["nome", "name", "contato", "pessoa", "full name", "nome completo"],
    "empresa": [
        "empresa", "company", "organizacao", "organização", "organization",
        "empresa atual", "current company",
    ],
    "cargo": [
        "cargo", "funcao", "função", "job title", "title", "position",
        "cargo atual", "role",
    ],
    "linkedin": [
        "linkedin", "linkedin_url", "perfil linkedin", "url_linkedin",
        "linkedin url", "link linkedin", "perfil do linkedin",
    ],
    "email": ["e-mail", "email", "mail", "e mail"],
    "telefone": ["telefone", "phone", "celular", "whatsapp", "telefone celular", "telefone/whatsapp"],
    "status": ["status", "status abordagem", "etapa", "status da abordagem", "stage"],
    "prioridade": ["prioridade", "priority"],
    "area": ["area", "área", "departamento", "department"],
    "senioridade": ["senioridade", "seniority", "nivel", "nível", "seniority level"],
    "responsavel": ["responsavel", "responsável", "owner", "responsible", "dono"],
    "pais": ["pais", "país", "country"],
    "idioma": ["idioma", "language", "idioma preferencial"],
    "observacoes": ["observacoes", "observações", "notes", "notas", "comentarios", "comentários"],
    "mensagem_sugerida": ["mensagem sugerida", "mensagem_sugerida", "suggested message", "mensagem"],
}

# Índice reverso: chave normalizada do cabeçalho -> coluna padrão.
_INDICE_EQUIVALENCIAS = {
    normalizar_texto(variante): padrao
    for padrao, variantes in EQUIVALENCIAS_COLUNAS.items()
    for variante in variantes
}


def mapear_colunas(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, str]]:
    """
    Renomeia colunas reconhecidas para o nome padrão (nome, empresa, ...).
    Colunas não reconhecidas são preservadas com o nome original (prefixo
    "extra__") para não perder informação da exportação.
    Retorna (df_mapeado, dict coluna_original -> coluna_padrao_ou_extra).
    """
    mapa: dict[str, str] = {}
    usados: set[str] = set()
    for coluna_original in df.columns:
        chave = normalizar_texto(coluna_original)
        padrao = _INDICE_EQUIVALENCIAS.get(chave)
        if padrao and padrao not in usados:
            mapa[coluna_original] = padrao
            usados.add(padrao)
        else:
            mapa[coluna_original] = f"extra__{coluna_original}"

    df_mapeado = df.rename(columns=mapa)

    # Garante que todas as colunas padrão existam, mesmo se ausentes na origem.
    for padrao in COLUNAS_PADRAO:
        if padrao not in df_mapeado.columns:
            df_mapeado[padrao] = ""

    print("Mapeamento de colunas (original -> padrão):")
    for original, destino in mapa.items():
        if not destino.startswith("extra__"):
            print(f"  {original!r} -> {destino!r}")
    nao_mapeadas = [o for o, d in mapa.items() if d.startswith("extra__")]
    if nao_mapeadas:
        print(f"Colunas não reconhecidas (preservadas como extra): {nao_mapeadas}")

    return df_mapeado, mapa


# %% [markdown]
# ## 7. Normalização da base inteira

# %%
def normalizar_base(df: pd.DataFrame) -> pd.DataFrame:
    """Aplica as funções de normalização em todas as colunas relevantes."""
    df = df.copy()
    for col in COLUNAS_PADRAO:
        df[col] = df[col].fillna("").astype(str).apply(limpar_espacos)

    df["nome"] = df["nome"].apply(normalizar_nome)
    df["empresa"] = df["empresa"].apply(normalizar_empresa)
    df["email"] = df["email"].apply(normalizar_email)
    df["telefone_normalizado"] = df["telefone"].apply(normalizar_telefone)
    df["status"] = df["status"].apply(normalizar_status)
    df["prioridade"] = df["prioridade"].apply(normalizar_prioridade)
    df["senioridade"] = df["senioridade"].apply(normalizar_senioridade)
    df["area"] = df["area"].apply(normalizar_area)

    linkedin_resultado = df["linkedin"].apply(normalizar_linkedin)
    df["linkedin_normalizado"] = linkedin_resultado.apply(lambda r: r[0] or "")
    df["linkedin_valido"] = linkedin_resultado.apply(lambda r: r[1])
    # Se havia texto mas não bateu no padrão de perfil, guarda o original para revisão.
    df["linkedin_original_invalido"] = df.apply(
        lambda r: r["linkedin"] if r["linkedin"] and not r["linkedin_valido"] else "", axis=1
    )

    df["nome_normalizado"] = df["nome"].apply(normalizar_texto)
    df["empresa_normalizada"] = df["empresa"].apply(normalizar_texto)
    df["email_normalizado"] = df["email"].apply(normalizar_texto)

    return df


# %% [markdown]
# ## 8. Flags de inconsistência

# %%
_NOMES_PLACEHOLDER = {"teste", "n/a", "na", "desconhecido", "sem nome", "-", "--", "???"}


def _nome_generico_ou_incompleto(nome: str) -> bool:
    if not nome:
        return True
    chave = normalizar_texto(nome)
    if chave in _NOMES_PLACEHOLDER:
        return True
    if len(chave) <= 2:
        return True
    if " " not in nome.strip():
        # só um "nome" (sem sobrenome) — provável dado incompleto
        return True
    return False


def calcular_flags(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()

    df["sem_nome"] = df["nome"] == ""
    df["sem_empresa"] = df["empresa"] == ""
    df["sem_cargo"] = df["cargo"] == ""
    df["sem_linkedin"] = df["linkedin"] == ""
    df["linkedin_invalido"] = (df["linkedin"] != "") & (~df["linkedin_valido"])
    df["sem_email"] = df["email"] == ""
    df["sem_email_e_sem_linkedin"] = df["sem_email"] & (df["sem_linkedin"] | df["linkedin_invalido"])

    df["sem_status"] = df["status"] == ""
    df["status_invalido"] = (df["status"] != "") & (~df["status"].isin(STATUS_OFICIAIS))

    df["sem_prioridade"] = df["prioridade"] == ""
    df["prioridade_invalida"] = (df["prioridade"] != "") & (~df["prioridade"].isin(PRIORIDADES_OFICIAIS))

    df["sem_area"] = df["area"] == ""
    df["area_invalida"] = (df["area"] != "") & (~df["area"].isin(AREAS_OFICIAIS))

    df["sem_senioridade"] = df["senioridade"] == ""
    df["senioridade_invalida"] = (df["senioridade"] != "") & (~df["senioridade"].isin(SENIORIDADES_OFICIAIS))

    df["nome_generico_ou_incompleto"] = df["nome"].apply(_nome_generico_ou_incompleto)

    # "Pouco acionável": nenhum canal de contato direto, OU dados insuficientes
    # para sequer avaliar prioridade comercial.
    df["contato_pouco_acionavel"] = df["sem_email_e_sem_linkedin"] | (df["sem_cargo"] & df["sem_area"])

    return df


# %% [markdown]
# ## 9. Duplicidades

# %%
@dataclass
class ResultadoDuplicidade:
    linkedin: pd.DataFrame = field(default_factory=pd.DataFrame)
    email: pd.DataFrame = field(default_factory=pd.DataFrame)
    nome_empresa: pd.DataFrame = field(default_factory=pd.DataFrame)
    fuzzy: pd.DataFrame = field(default_factory=pd.DataFrame)
    grupos_fortes: list[list[int]] = field(default_factory=list)  # índices do df, por cluster


def _grupos_por_coluna(df: pd.DataFrame, coluna: str) -> dict[str, list[int]]:
    grupos: dict[str, list[int]] = {}
    for idx, valor in df[coluna].items():
        if not valor:
            continue
        grupos.setdefault(valor, []).append(idx)
    return {chave: idxs for chave, idxs in grupos.items() if len(idxs) > 1}


class _UnionFind:
    def __init__(self, itens):
        self.pai = {i: i for i in itens}

    def find(self, i):
        while self.pai[i] != i:
            self.pai[i] = self.pai[self.pai[i]]
            i = self.pai[i]
        return i

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.pai[ra] = rb


def detectar_duplicidades(df: pd.DataFrame, limiar_provavel: int = 90, limiar_suspeito: int = 80) -> ResultadoDuplicidade:
    resultado = ResultadoDuplicidade()

    # --- A) LinkedIn forte ---------------------------------------------------
    grupos_linkedin = _grupos_por_coluna(df, "linkedin_normalizado")
    linhas_linkedin = []
    for chave, idxs in grupos_linkedin.items():
        for idx in idxs:
            linhas_linkedin.append({"linkedin_normalizado": chave, "indice_original": idx, "nome": df.loc[idx, "nome"], "empresa": df.loc[idx, "empresa"]})
    resultado.linkedin = pd.DataFrame(linhas_linkedin)

    # --- B) E-mail forte ------------------------------------------------------
    grupos_email = _grupos_por_coluna(df, "email_normalizado")
    linhas_email = []
    for chave, idxs in grupos_email.items():
        for idx in idxs:
            linhas_email.append({"email_normalizado": chave, "indice_original": idx, "nome": df.loc[idx, "nome"], "empresa": df.loc[idx, "empresa"]})
    resultado.email = pd.DataFrame(linhas_email)

    # --- C) Nome + Empresa (prováveis, não fortes) -----------------------------
    df["_chave_nome_empresa"] = df["nome_normalizado"] + "||" + df["empresa_normalizada"]
    grupos_nome_empresa: dict[str, list[int]] = {}
    for idx, chave in df["_chave_nome_empresa"].items():
        if not df.loc[idx, "nome_normalizado"] or not df.loc[idx, "empresa_normalizada"]:
            continue
        grupos_nome_empresa.setdefault(chave, []).append(idx)
    grupos_nome_empresa = {k: v for k, v in grupos_nome_empresa.items() if len(v) > 1}
    linhas_nome_empresa = []
    for chave, idxs in grupos_nome_empresa.items():
        for idx in idxs:
            linhas_nome_empresa.append({"chave": chave, "indice_original": idx, "nome": df.loc[idx, "nome"], "empresa": df.loc[idx, "empresa"]})
    resultado.nome_empresa = pd.DataFrame(linhas_nome_empresa)
    df.drop(columns=["_chave_nome_empresa"], inplace=True)

    # --- D) Fuzzy por nome dentro da mesma empresa -----------------------------
    linhas_fuzzy = []
    if fuzz is not None:
        for empresa_norm, grupo in df[df["empresa_normalizada"] != ""].groupby("empresa_normalizada"):
            indices = list(grupo.index)
            for i in range(len(indices)):
                for j in range(i + 1, len(indices)):
                    idx_a, idx_b = indices[i], indices[j]
                    nome_a, nome_b = df.loc[idx_a, "nome_normalizado"], df.loc[idx_b, "nome_normalizado"]
                    if not nome_a or not nome_b:
                        continue
                    score = fuzz.token_sort_ratio(nome_a, nome_b)
                    if score >= limiar_suspeito:
                        linhas_fuzzy.append(
                            {
                                "empresa": df.loc[idx_a, "empresa"],
                                "indice_a": idx_a,
                                "nome_a": df.loc[idx_a, "nome"],
                                "indice_b": idx_b,
                                "nome_b": df.loc[idx_b, "nome"],
                                "similaridade": score,
                                "classificacao": "provavel" if score >= limiar_provavel else "suspeito",
                            }
                        )
    else:
        print("Aviso: rapidfuzz não disponível — pulando detecção fuzzy de nomes (D).")
    resultado.fuzzy = pd.DataFrame(linhas_fuzzy)

    # --- E) Telefone (sinal adicional, não vira aba própria) -------------------
    grupos_telefone = _grupos_por_coluna(df, "telefone_normalizado")

    # --- Clusters fortes (União: LinkedIn OU E-mail, componentes conectados) ---
    uf = _UnionFind(df.index.tolist())
    for idxs in grupos_linkedin.values():
        for i in range(1, len(idxs)):
            uf.union(idxs[0], idxs[i])
    for idxs in grupos_email.values():
        for i in range(1, len(idxs)):
            uf.union(idxs[0], idxs[i])

    clusters: dict[int, list[int]] = {}
    for idx in df.index:
        raiz = uf.find(idx)
        clusters.setdefault(raiz, []).append(idx)
    resultado.grupos_fortes = [idxs for idxs in clusters.values() if len(idxs) > 1]

    # Flags de duplicidade no df (mutado in-place para simplificar o pipeline)
    idx_forte = {i for grupo in resultado.grupos_fortes for i in grupo}
    idx_provavel_nome_empresa = {i for idxs in grupos_nome_empresa.values() for i in idxs}
    idx_provavel_fuzzy = {r["indice_a"] for r in linhas_fuzzy if r["classificacao"] == "provavel"} | {
        r["indice_b"] for r in linhas_fuzzy if r["classificacao"] == "provavel"
    }
    idx_suspeito_fuzzy = {r["indice_a"] for r in linhas_fuzzy if r["classificacao"] == "suspeito"} | {
        r["indice_b"] for r in linhas_fuzzy if r["classificacao"] == "suspeito"
    }
    idx_provavel_telefone = {i for idxs in grupos_telefone.values() for i in idxs}

    df["duplicado_forte"] = df.index.isin(idx_forte)
    df["duplicado_provavel"] = df.index.isin(idx_provavel_nome_empresa | idx_provavel_fuzzy | idx_provavel_telefone) & ~df["duplicado_forte"]
    df["duplicado_suspeito"] = df.index.isin(idx_suspeito_fuzzy) & ~df["duplicado_forte"] & ~df["duplicado_provavel"]

    return resultado


# %% [markdown]
# ## 10. Empresas possivelmente duplicadas (nome de empresa parecido)

# %%
def detectar_empresas_duplicadas(df: pd.DataFrame, limiar: int = 90, limite_unicas: int = 2000) -> pd.DataFrame:
    """
    Compara nomes de empresa únicos par a par (fuzzy) para achar variações
    do mesmo nome (ex.: "Vale" vs "Vale S.A."). Custo O(n²) sobre empresas
    ÚNICAS (normalmente muito menor que o total de contatos) — acima de
    `limite_unicas` empresas únicas, pula a comparação e avisa (evita
    travar o Colab).
    """
    empresas_unicas = sorted({e for e in df["empresa"] if e})
    if fuzz is None or len(empresas_unicas) < 2:
        return pd.DataFrame()
    if len(empresas_unicas) > limite_unicas:
        print(
            f"Aviso: {len(empresas_unicas)} empresas únicas (> {limite_unicas}) — "
            "pulando comparação fuzzy de nomes de empresa para não travar o ambiente."
        )
        return pd.DataFrame()

    pares = []
    for i in range(len(empresas_unicas)):
        for j in range(i + 1, len(empresas_unicas)):
            a, b = empresas_unicas[i], empresas_unicas[j]
            score = fuzz.token_sort_ratio(normalizar_texto(a), normalizar_texto(b))
            if score >= limiar:
                pares.append({"empresa_a": a, "empresa_b": b, "similaridade": score})

    empresas_flagadas = {p["empresa_a"] for p in pares} | {p["empresa_b"] for p in pares}
    df["empresa_possivelmente_duplicada"] = df["empresa"].isin(empresas_flagadas)
    return pd.DataFrame(pares)


# %% [markdown]
# ## 11. Score de completude (escolha do melhor registro em duplicidade forte)

# %%
_CAMPOS_COMPLETUDE = [
    ("nome", lambda r: bool(r["nome"])),
    ("empresa", lambda r: bool(r["empresa"])),
    ("cargo", lambda r: bool(r["cargo"])),
    ("linkedin", lambda r: bool(r["linkedin_valido"])),
    ("email", lambda r: bool(r["email"])),
    ("telefone", lambda r: bool(r["telefone_normalizado"])),
    ("status", lambda r: r["status"] in STATUS_OFICIAIS),
    ("prioridade", lambda r: r["prioridade"] in PRIORIDADES_OFICIAIS),
    ("area", lambda r: r["area"] in AREAS_OFICIAIS),
    ("senioridade", lambda r: r["senioridade"] in SENIORIDADES_OFICIAIS),
    ("observacoes", lambda r: bool(r["observacoes"])),
    ("mensagem_sugerida", lambda r: bool(r["mensagem_sugerida"])),
]


def score_completude(linha: pd.Series) -> int:
    return sum(1 for _, checar in _CAMPOS_COMPLETUDE if checar(linha))


# %% [markdown]
# ## 12. Score de qualidade (0-100) e classificação

# %%
_PENALIDADES = {
    "sem_linkedin": 25,
    "linkedin_invalido": 25,
    "sem_empresa": 20,
    "sem_cargo": 15,
    "sem_status": 10,
    "status_invalido": 10,
    "area_invalida": 10,
    "senioridade_invalida": 10,
    "sem_email_e_sem_linkedin": 30,
    "duplicado_forte": 40,
    "duplicado_provavel": 25,
    "duplicado_suspeito": 15,
}


def calcular_qualidade(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()

    def _score(linha):
        pontos = 100
        for flag, penalidade in _PENALIDADES.items():
            if linha.get(flag):
                pontos -= penalidade
        return max(0, pontos)

    df["qualidade_score"] = df.apply(_score, axis=1)

    def _classificacao(score):
        if score >= 85:
            return "Excelente"
        if score >= 65:
            return "Boa"
        if score >= 40:
            return "Regular"
        return "Crítica"

    df["qualidade_classificacao"] = df["qualidade_score"].apply(_classificacao)
    return df


# %% [markdown]
# ## 13. Flags consolidadas, recomendação por linha e "revisar manualmente"

# %%
_FLAGS_PROBLEMA = [
    "sem_nome", "sem_empresa", "sem_cargo", "sem_linkedin", "linkedin_invalido",
    "sem_email", "sem_email_e_sem_linkedin", "sem_status", "status_invalido",
    "sem_prioridade", "prioridade_invalida", "sem_area", "area_invalida",
    "sem_senioridade", "senioridade_invalida", "nome_generico_ou_incompleto",
    "empresa_possivelmente_duplicada", "contato_pouco_acionavel",
    "duplicado_forte", "duplicado_provavel", "duplicado_suspeito",
]


def _flags_texto(linha: pd.Series) -> str:
    ativos = [f for f in _FLAGS_PROBLEMA if linha.get(f)]
    return ", ".join(ativos) if ativos else "nenhum"


# Constante compartilhada com montar_resumo_executivo() — evita duplicar o
# literal da string e os dois ficarem dessincronizados se um for editado.
RECOMENDACAO_PRONTO = "Pronto para importar no CRM."


def _recomendar(linha: pd.Series) -> str:
    if linha.get("duplicado_forte"):
        return "Duplicidade forte — já consolidado na base corrigida (ver linhas removidas no relatório)."
    if linha.get("sem_nome") or linha.get("nome_generico_ou_incompleto"):
        return "Completar/confirmar nome antes de importar."
    if linha.get("contato_pouco_acionavel"):
        return "Sem canal de contato direto ou dados insuficientes — buscar LinkedIn/e-mail antes de abordar."
    if linha.get("duplicado_provavel"):
        return "Revisar duplicidade provável manualmente antes de importar."
    if linha.get("duplicado_suspeito"):
        return "Conferir se é a mesma pessoa (similaridade de nome na mesma empresa)."
    if linha.get("status_invalido") or linha.get("prioridade_invalida") or linha.get("area_invalida") or linha.get("senioridade_invalida"):
        return "Corrigir valor fora da lista oficial antes de importar."
    if linha.get("linkedin_invalido"):
        return "LinkedIn preenchido não parece um perfil de pessoa válido — conferir manualmente."
    if linha.get("qualidade_classificacao") in ("Crítica", "Regular"):
        return "Completar dados antes de importar no CRM."
    return RECOMENDACAO_PRONTO


def _revisar_manualmente(linha: pd.Series) -> bool:
    return bool(
        linha.get("duplicado_provavel")
        or linha.get("duplicado_suspeito")
        or linha.get("contato_pouco_acionavel")
        or linha.get("status_invalido")
        or linha.get("prioridade_invalida")
        or linha.get("area_invalida")
        or linha.get("senioridade_invalida")
        or linha.get("nome_generico_ou_incompleto")
        or linha.get("linkedin_invalido")
    )


def montar_flags_e_recomendacoes(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["flags_problema"] = df.apply(_flags_texto, axis=1)
    df["recomendacao"] = df.apply(_recomendar, axis=1)
    df["revisar_manualmente"] = df.apply(_revisar_manualmente, axis=1)
    return df


# %% [markdown]
# ## 14. Consolidação de duplicados fortes (gera a base corrigida)

# %%
_CAMPOS_CONSOLIDAVEIS = [
    "nome", "empresa", "cargo", "linkedin", "email", "telefone", "status",
    "prioridade", "area", "senioridade", "responsavel", "pais", "idioma",
    "observacoes", "mensagem_sugerida",
]


def consolidar_duplicados_fortes(df: pd.DataFrame, grupos_fortes: list[list[int]]) -> tuple[pd.DataFrame, list[dict]]:
    """
    Para cada cluster de duplicidade forte (LinkedIn ou e-mail, componentes
    conectados): mantém o registro de maior score de completude como base,
    preenche campos vazios dele com dados dos outros registros do cluster
    QUANDO NÃO HÁ CONFLITO (campo do "melhor" vazio e algum outro preenchido).
    Nunca sobrescreve um valor já preenchido no melhor registro. Retorna a
    base já consolidada (sem os duplicados removidos) e um log das
    consolidações feitas.
    """
    df = df.copy()
    indices_remover = set()
    log_consolidacoes = []

    for grupo in grupos_fortes:
        scores = {idx: score_completude(df.loc[idx]) for idx in grupo}
        idx_melhor = max(scores, key=lambda i: (scores[i], -i))  # empate: mantém o de menor índice (mais antigo)
        outros = [i for i in grupo if i != idx_melhor]

        campos_preenchidos = []
        for campo in _CAMPOS_CONSOLIDAVEIS:
            valor_melhor = df.loc[idx_melhor, campo]
            if valor_melhor:
                continue
            for outro in outros:
                valor_outro = df.loc[outro, campo]
                if valor_outro:
                    df.loc[idx_melhor, campo] = valor_outro
                    campos_preenchidos.append(f"{campo}<-linha{outro}")
                    break

        indices_remover.update(outros)
        log_consolidacoes.append(
            {
                "linha_mantida": idx_melhor,
                "nome_mantido": df.loc[idx_melhor, "nome"],
                "linhas_removidas": outros,
                "campos_preenchidos_a_partir_dos_duplicados": ", ".join(campos_preenchidos) or "nenhum",
            }
        )

    # Recalcula colunas normalizadas do registro consolidado (pode ter herdado campos).
    base = df.drop(index=list(indices_remover)).copy()
    base["nome"] = base["nome"].apply(normalizar_nome)
    base["empresa"] = base["empresa"].apply(normalizar_empresa)
    base["nome_normalizado"] = base["nome"].apply(normalizar_texto)
    base["empresa_normalizada"] = base["empresa"].apply(normalizar_texto)
    base["email_normalizado"] = base["email"].apply(normalizar_email).apply(normalizar_texto)
    linkedin_resultado = base["linkedin"].apply(normalizar_linkedin)
    base["linkedin_normalizado"] = linkedin_resultado.apply(lambda r: r[0] or "")
    base["linkedin_valido"] = linkedin_resultado.apply(lambda r: r[1])
    base["telefone_normalizado"] = base["telefone"].apply(normalizar_telefone)

    return base, log_consolidacoes


# %% [markdown]
# ## 15. Pipeline principal

# %%
def rodar_auditoria(caminho_local: str | None = None) -> dict:
    """Executa o pipeline completo e retorna um dicionário com todas as tabelas geradas."""
    bruto = carregar_base(caminho_local=caminho_local)
    mapeado, _ = mapear_colunas(bruto)
    normalizado = normalizar_base(mapeado)
    normalizado = normalizado.reset_index(drop=True)

    duplicidades = detectar_duplicidades(normalizado)
    pares_empresas = detectar_empresas_duplicadas(normalizado)
    if "empresa_possivelmente_duplicada" not in normalizado.columns:
        normalizado["empresa_possivelmente_duplicada"] = False

    com_flags = calcular_flags(normalizado)
    com_qualidade = calcular_qualidade(com_flags)
    base_original_normalizada = montar_flags_e_recomendacoes(com_qualidade)

    base_corrigida, log_consolidacoes = consolidar_duplicados_fortes(
        base_original_normalizada, duplicidades.grupos_fortes
    )
    # Recalcula flags/qualidade/recomendação sobre a base já consolidada
    # (duplicado_forte deixa de fazer sentido por linha após a consolidação).
    base_corrigida["duplicado_forte"] = False
    base_corrigida = calcular_flags(base_corrigida)
    base_corrigida["duplicado_provavel"] = base_original_normalizada.loc[base_corrigida.index, "duplicado_provavel"]
    base_corrigida["duplicado_suspeito"] = base_original_normalizada.loc[base_corrigida.index, "duplicado_suspeito"]
    base_corrigida = calcular_qualidade(base_corrigida)
    base_corrigida = montar_flags_e_recomendacoes(base_corrigida)

    contatos_criticos = base_original_normalizada[base_original_normalizada["qualidade_classificacao"] == "Crítica"]
    revisar_manual = base_original_normalizada[base_original_normalizada["revisar_manualmente"]]
    inconsistencias = base_original_normalizada[base_original_normalizada[_FLAGS_PROBLEMA].any(axis=1)]

    recomendacoes_limpeza = (
        base_original_normalizada.groupby("recomendacao")
        .size()
        .reset_index(name="quantidade_contatos")
        .sort_values("quantidade_contatos", ascending=False)
    )

    resumo = montar_resumo_executivo(base_original_normalizada, duplicidades, base_corrigida)

    return {
        "resumo": resumo,
        "base_original_normalizada": base_original_normalizada,
        "base_corrigida_para_crm": base_corrigida,
        "duplicados_linkedin": duplicidades.linkedin,
        "duplicados_email": duplicidades.email,
        "duplicados_nome_empresa": duplicidades.nome_empresa,
        "duplicados_fuzzy": duplicidades.fuzzy,
        "inconsistencias": inconsistencias,
        "contatos_criticos": contatos_criticos,
        "revisar_manual": revisar_manual,
        "empresas_possivelmente_duplicadas": pares_empresas,
        "recomendacoes_limpeza": recomendacoes_limpeza,
        "log_consolidacoes": pd.DataFrame(log_consolidacoes),
    }


# %% [markdown]
# ## 16. Resumo executivo

# %%
def montar_resumo_executivo(base: pd.DataFrame, duplicidades: ResultadoDuplicidade, base_corrigida: pd.DataFrame) -> pd.DataFrame:
    total = len(base)
    empresas_unicas = base.loc[base["empresa"] != "", "empresa_normalizada"].nunique()
    com_linkedin_valido = int(base["linkedin_valido"].sum())
    sem_linkedin = int((base["linkedin"] == "").sum())
    com_email = int((base["email"] != "").sum())
    duplicados_fortes = sum(len(g) for g in duplicidades.grupos_fortes)
    duplicados_provaveis = int(base["duplicado_provavel"].sum())
    duplicados_suspeitos = int(base["duplicado_suspeito"].sum())
    criticos = int((base["qualidade_classificacao"] == "Crítica").sum())
    prontos = int((base["recomendacao"] == RECOMENDACAO_PRONTO).sum())
    qualidade_media = round(base["qualidade_score"].mean(), 1) if total else 0.0

    problemas_ordenados = (
        base[_FLAGS_PROBLEMA].sum().sort_values(ascending=False).head(5)
    )
    principais_problemas = "; ".join(f"{flag} ({int(qtd)})" for flag, qtd in problemas_ordenados.items() if qtd > 0)

    if duplicados_fortes > total * 0.2 or criticos > total * 0.3:
        recomendacao_geral = "Risco alto de qualidade — revisar manualmente antes de qualquer importação."
    elif duplicados_fortes > 0 or criticos > 0:
        recomendacao_geral = "Usar base_corrigida_para_crm.csv, mas revisar manualmente as linhas marcadas antes de importar."
    else:
        recomendacao_geral = "Base em boas condições — revisar apenas os itens em 'revisar_manual' antes de importar."

    linhas = [
        ("Total de contatos analisados", total),
        ("Total de empresas únicas", int(empresas_unicas)),
        ("Contatos com LinkedIn válido", com_linkedin_valido),
        ("Contatos sem LinkedIn", sem_linkedin),
        ("Contatos com e-mail", com_email),
        ("Duplicados fortes (LinkedIn/e-mail)", duplicados_fortes),
        ("Duplicados prováveis", duplicados_provaveis),
        ("Duplicados suspeitos (fuzzy)", duplicados_suspeitos),
        ("Contatos críticos (qualidade)", criticos),
        ("Contatos na base corrigida (após consolidação)", len(base_corrigida)),
        ("Qualidade média da base (0-100)", qualidade_media),
        ("Principais problemas encontrados", principais_problemas or "nenhum"),
        ("Recomendação objetiva", recomendacao_geral),
    ]
    return pd.DataFrame(linhas, columns=["indicador", "valor"])


def imprimir_resumo(resumo: pd.DataFrame) -> None:
    print("\n" + "=" * 60)
    print("RESUMO EXECUTIVO — AUDITORIA DE CONTATOS")
    print("=" * 60)
    for _, linha in resumo.iterrows():
        print(f"{linha['indicador']}: {linha['valor']}")
    print("=" * 60)


# %% [markdown]
# ## 17. Geração dos arquivos de saída (Excel + CSVs) e download no Colab

# %%
_ABAS_EXCEL = [
    "resumo",
    "base_original_normalizada",
    "base_corrigida_para_crm",
    "duplicados_linkedin",
    "duplicados_email",
    "duplicados_nome_empresa",
    "duplicados_fuzzy",
    "inconsistencias",
    "contatos_criticos",
    "revisar_manual",
    "empresas_possivelmente_duplicadas",
    "recomendacoes_limpeza",
]


def gerar_arquivos_saida(resultados: dict, prefixo: str = "auditoria_contatos_crm") -> list[str]:
    """
    Gera o Excel com todas as abas + os CSVs pedidos, salva no diretório de
    trabalho atual (no Colab, `/content/`) e devolve a lista de arquivos
    gerados. Faz o download automático se estiver no Colab.
    """
    caminho_excel = f"{prefixo}.xlsx"
    with pd.ExcelWriter(caminho_excel, engine="openpyxl") as writer:
        for aba in _ABAS_EXCEL:
            df_aba = resultados.get(aba, pd.DataFrame())
            # Excel limita nomes de aba a 31 caracteres.
            df_aba.to_excel(writer, sheet_name=aba[:31], index=False)

    arquivos_gerados = [caminho_excel]

    mapa_csv = {
        "base_corrigida_para_crm.csv": resultados["base_corrigida_para_crm"],
        "contatos_criticos.csv": resultados["contatos_criticos"],
        "duplicados_fortes.csv": pd.concat(
            [resultados["duplicados_linkedin"], resultados["duplicados_email"]], ignore_index=True
        ) if not resultados["duplicados_linkedin"].empty or not resultados["duplicados_email"].empty else pd.DataFrame(),
        "revisar_manual.csv": resultados["revisar_manual"],
    }
    for nome_arquivo, df_saida in mapa_csv.items():
        df_saida.to_csv(nome_arquivo, index=False, encoding="utf-8-sig")
        arquivos_gerados.append(nome_arquivo)

    print(f"\nArquivos gerados: {arquivos_gerados}")

    if EM_COLAB:
        from google.colab import files as colab_files

        for arquivo in arquivos_gerados:
            colab_files.download(arquivo)
    else:
        print("Fora do Colab: arquivos salvos no diretório atual (download automático só roda no Colab).")

    return arquivos_gerados


# %% [markdown]
# ## 18. Execução (rodar esta célula por último)
#
# No Colab: rode esta célula, selecione o arquivo no seletor de upload que
# vai aparecer, e aguarde os arquivos serem gerados e baixados
# automaticamente.

# %%
if __name__ == "__main__" or EM_COLAB:
    _resultados = rodar_auditoria()
    imprimir_resumo(_resultados["resumo"])
    if not _resultados["log_consolidacoes"].empty:
        print(f"\n{len(_resultados['log_consolidacoes'])} cluster(s) de duplicidade forte consolidado(s):")
        print(_resultados["log_consolidacoes"].to_string(index=False))
    gerar_arquivos_saida(_resultados)
