"""Pool de sessões do instagrapi: um Client por conta, mantido em memória.

Nada é gravado em disco aqui. Quem chama (o servidor Node) guarda o `settings`
de cada conta, cifrado, e o devolve em /session/load quando este processo
reinicia. A SENHA nunca é guardada: ela só existe durante o login, e some junto
com o login pendente.

O login tem passos separados — a senha, depois o código de dois fatores ou o
código de verificação enviado por e-mail/SMS — e o Client precisa ser o MESMO
entre eles (o Instagram amarra o código ao aparelho que o pediu). Por isso o
login roda numa thread e o Client fica em `_pendentes` até o fim.
"""

import logging
import os
import re
import threading
import time
from pathlib import Path

from instagrapi import Client
from instagrapi import exceptions as igx

logger = logging.getLogger(__name__)

UPLOADS_ROOT = Path(os.environ.get("UPLOADS_DIR", "/app/uploads")).resolve()
PENDENTE_TTL_S = 10 * 60        # login esquecido a meio caminho é descartado
# Quanto o login espera a pessoa digitar o código. Vale também se um código
# for pedido FORA do login (ping/publish de uma sessão já carregada) — aí não
# há como entregar o código (não está em `_pendentes`, só o login de verdade
# registra isso), então esse tempo é só o quanto a trava da conta fica presa
# até a tentativa desistir sozinha. Reconectar com usuário e senha resolve:
# o login novo cria um Client e um pedido de código que o painel ENXERGA.
CODIGO_TIMEOUT_S = 90
LOGIN_TIMEOUT_S = 120           # quanto o /login espera o Instagram responder
PROXY_RE = re.compile(r"^(https?|socks5h?)://[^\s]+$", re.IGNORECASE)

# Quem está logado a partir daqui fala português do Brasil: com o padrão da
# biblioteca (EUA / en_US) o aparelho "mora" num lugar diferente do de quem usa.
PAIS = os.environ.get("IG_PAIS", "BR")
IDIOMA = os.environ.get("IG_IDIOMA", "pt_BR")
FUSO_S = int(os.environ.get("IG_FUSO_S", str(-3 * 3600)))

_entradas: dict = {}     # account_id -> {"client": Client, "lock": asyncio.Lock}
_pendentes: dict = {}    # account_id -> _Login
_trava = threading.Lock()


# ── Erros ───────────────────────────────────────────────────────────────────

def classify_error(e: Exception) -> str:
    """Um código estável para o painel decidir o que dizer e o que fazer."""
    if isinstance(e, (igx.BadPassword, igx.BadCredentials)):
        return "BAD_PASSWORD"
    if isinstance(e, igx.TwoFactorRequired):
        return "TWO_FACTOR_REQUIRED"
    if isinstance(e, (igx.ChallengeRequired, igx.ChallengeUnknownStep, igx.ChallengeError,
                      igx.ChallengeRedirection, igx.ChallengeSelfieCaptcha,
                      igx.CaptchaChallengeRequired, igx.RecaptchaChallengeForm,
                      igx.SelectContactPointRecoveryForm)):
        return "CHALLENGE_REQUIRED"
    if isinstance(e, (igx.LoginRequired, igx.ClientLoginRequired, igx.ReloginAttemptExceeded)):
        return "SESSION_EXPIRED"
    if isinstance(e, (igx.PleaseWaitFewMinutes, igx.RateLimitError, igx.ClientThrottledError)):
        return "RATE_LIMITED"
    if isinstance(e, igx.FeedbackRequired):
        return "ACTION_BLOCKED"
    if isinstance(e, (igx.ClientConnectionError, igx.ClientRequestTimeout)):
        return "NETWORK"
    if isinstance(e, (igx.VideoNotUpload, igx.PhotoNotUpload, igx.ClipNotUpload, igx.IGTVNotUpload)):
        return "UPLOAD_FAILED"
    if isinstance(e, igx.ClientNeedsUpgradeError):
        return "NEEDS_UPGRADE"
    return "UNKNOWN"


def limpar_texto(texto, *segredos) -> str:
    """A mensagem de erro sem a senha (a biblioteca às vezes a repete)."""
    out = str(texto or "")
    for s in segredos:
        if s:
            out = out.replace(str(s), "***")
    return out[:400]


# ── Client ──────────────────────────────────────────────────────────────────

def proxy_valido(url) -> str | None:
    """A URL do proxy, ou None se não foi informada. Só http(s) e socks5."""
    if not url:
        return None
    url = str(url).strip()
    if not PROXY_RE.match(url):
        raise ValueError("Proxy inválido: use http://, https:// ou socks5://")
    return url


# Override manual do "perfil do app" que o login declara ao Instagram
# (app_version, version_code, bloks_versioning_id). A biblioteca já embute um
# valor padrão e normalmente não precisa disto — mas o Instagram às vezes
# deprecia esse valor antes de uma versão nova da biblioteca sair (histórico:
# github.com/subzeroid/instagrapi, "Your version of Instagram is out of
# date"/needs_upgrade; em 12/2026 havia um caso em aberto, sem correção
# publicada, em TODA versão da biblioteca testada). Quando isso acontece, o
# login falha com esse aviso ANTES de pedir senha — não é senha errada.
#
# Se/quando houver um valor atualizado confirmado (de uma versão nova da
# biblioteca, ou extraído de um app Instagram real), coloque as TRÊS
# variáveis — as três juntas, ou nenhuma:
IG_APP_VERSION = os.environ.get('IG_APP_VERSION', '').strip()
IG_VERSION_CODE = os.environ.get('IG_VERSION_CODE', '').strip()
IG_BLOKS_VERSIONING_ID = os.environ.get('IG_BLOKS_VERSIONING_ID', '').strip()


def _aplicar_app_version(client: Client) -> None:
    valores = (IG_APP_VERSION, IG_VERSION_CODE, IG_BLOKS_VERSIONING_ID)
    if not any(valores):
        return
    if not all(valores):
        logger.warning(
            "IG_APP_VERSION/IG_VERSION_CODE/IG_BLOKS_VERSIONING_ID: só parte das três está "
            "definida — ignorando (as três juntas, ou nenhuma)."
        )
        return
    client.set_app({
        'app_version': IG_APP_VERSION,
        'version_code': IG_VERSION_CODE,
        'bloks_versioning_id': IG_BLOKS_VERSIONING_ID,
    })


def novo_client(proxy=None, settings=None) -> Client:
    client = Client()
    client.delay_range = [1, 3]          # pausa curta entre chamadas da mesma conta
    if settings:
        client.set_settings(settings)
    else:
        client.set_country(PAIS)
        client.set_locale(IDIOMA)
        client.set_timezone_offset(FUSO_S)
    _aplicar_app_version(client)
    if proxy:
        client.set_proxy(proxy)
    return client


def resumo_do_perfil(client: Client) -> dict:
    """O perfil da conta logada. Falhar aqui não derruba o login."""
    pk = str(getattr(client, "user_id", "") or "")
    dados = {"user_id": pk, "username": "", "full_name": "", "followers": None, "following": None, "posts": None}
    try:
        info = client.user_info_v1(pk) if pk else None
        if info is not None:
            dados.update(
                username=info.username, full_name=info.full_name or "",
                followers=info.follower_count, following=info.following_count, posts=info.media_count,
                account_type=str(getattr(info, "account_type", "") or ""),
                avatar=str(getattr(info, "profile_pic_url", "") or ""),
            )
            return dados
    except Exception as e:  # noqa: BLE001
        logger.info("resumo_do_perfil: user_info_v1 falhou (%s); tentando account_info", type(e).__name__)
    try:
        conta = client.account_info()
        dados.update(username=conta.username, full_name=conta.full_name or "")
    except Exception as e:  # noqa: BLE001
        logger.info("resumo_do_perfil: account_info falhou (%s)", type(e).__name__)
    return dados


# ── Login em passos ─────────────────────────────────────────────────────────

class _Login:
    """Um login em andamento: a thread, o Client e o estado visível ao endpoint."""

    def __init__(self, client: Client, username: str, password: str, proxy):
        self.client = client
        self.username = username
        self.password = password
        self.proxy = proxy
        self.criado = time.time()
        self.estado = "rodando"      # rodando | pede_codigo | dois_fatores | ok | erro
        self.escolha = ""            # por onde o código foi enviado (e-mail / SMS)
        self.erro: Exception | None = None
        self._mudou = threading.Event()
        self._codigo = None
        self._codigo_chegou = threading.Event()
        client.challenge_code_handler = self._pedir_codigo

    # chamado de DENTRO do login quando o Instagram pede o código de verificação
    def _pedir_codigo(self, username, choice):
        self.estado = "pede_codigo"
        self.escolha = str(getattr(choice, "name", choice) or "")
        self._mudou.set()
        if not self._codigo_chegou.wait(timeout=CODIGO_TIMEOUT_S):
            return None            # a biblioteca levanta ChallengeRequired
        codigo, self._codigo = self._codigo, None
        self._codigo_chegou.clear()
        return codigo

    def _rodar(self, verification_code=""):
        try:
            self.client.login(self.username, self.password, verification_code=verification_code)
            self.estado = "ok"
        except igx.TwoFactorRequired as e:
            self.estado, self.erro = "dois_fatores", e
        except Exception as e:  # noqa: BLE001
            self.estado, self.erro = "erro", e
        finally:
            self._mudou.set()

    def iniciar(self, verification_code=""):
        self.estado, self.erro = "rodando", None
        self._mudou.clear()
        threading.Thread(target=self._rodar, args=(verification_code,), daemon=True).start()

    def entregar_codigo(self, codigo: str):
        # Limpa o aviso ANTES de liberar a thread: quem chama espera a PRÓXIMA
        # mudança, não a que acabou de pedir este código.
        self._mudou.clear()
        self.estado = "rodando"
        self._codigo = codigo
        self._codigo_chegou.set()

    def aguardar(self, timeout=LOGIN_TIMEOUT_S) -> str:
        self._mudou.wait(timeout=timeout)
        return self.estado


def _descartar_vencidos():
    agora = time.time()
    with _trava:
        for k in [k for k, v in _pendentes.items() if agora - v.criado > PENDENTE_TTL_S]:
            _pendentes.pop(k, None)


def abrir_login(account_id: str, username: str, password: str, proxy) -> _Login:
    """Começa um login. Um login pendente da mesma conta é descartado."""
    _descartar_vencidos()
    login = _Login(novo_client(proxy=proxy), username.strip(), password, proxy)
    with _trava:
        _pendentes[account_id] = login
    login.iniciar()
    return login


def login_pendente(account_id: str) -> _Login | None:
    _descartar_vencidos()
    return _pendentes.get(account_id)


def encerrar_login(account_id: str):
    with _trava:
        _pendentes.pop(account_id, None)


def promover(account_id: str, login: _Login) -> dict:
    """O login deu certo: a sessão passa ao pool e o login pendente some."""
    import asyncio
    _entradas[account_id] = {"client": login.client, "lock": asyncio.Lock()}
    encerrar_login(account_id)
    return login.client.get_settings()


# ── Pool ────────────────────────────────────────────────────────────────────

def carregar(account_id: str, settings: dict, proxy=None):
    """Põe no pool uma sessão guardada. Não fala com o Instagram."""
    import asyncio
    client = novo_client(proxy=proxy, settings=settings)
    _entradas[account_id] = {"client": client, "lock": asyncio.Lock()}


def is_loaded(account_id: str) -> bool:
    return account_id in _entradas


def entrada(account_id: str):
    return _entradas.get(account_id)


def evict(account_id: str):
    _entradas.pop(account_id, None)
    encerrar_login(account_id)


def caminho_de_upload(bruto: str) -> Path:
    """O arquivo de mídia, desde que esteja dentro da pasta de uploads."""
    p = Path(str(bruto)).resolve()
    if not p.is_relative_to(UPLOADS_ROOT):
        raise PermissionError("Arquivo fora da pasta de uploads")
    if not p.is_file():
        raise FileNotFoundError(f"Arquivo de mídia não encontrado: {p.name}")
    return p
