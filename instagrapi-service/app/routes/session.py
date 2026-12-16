import asyncio
import logging

from fastapi import APIRouter, HTTPException

from .. import pool
from ..models import AccountRequest, CodeRequest, LoadRequest, LoginRequest

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/session")


def _erro(e: Exception, *segredos, status=422) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail={"code": pool.classify_error(e), "message": pool.limpar_texto(e, *segredos)},
    )


async def _responder(account_id: str, login) -> dict:
    """Traduz o estado do login para o que o painel precisa mostrar."""
    estado = await asyncio.to_thread(login.aguardar)

    if estado == "ok":
        settings = pool.promover(account_id, login)
        perfil = await asyncio.to_thread(pool.resumo_do_perfil, login.client)
        return {"status": "ok", "settings": settings, "profile": perfil}
    if estado == "dois_fatores":
        return {"status": "two_factor"}
    if estado == "pede_codigo":
        return {"status": "challenge", "via": login.escolha}
    if estado == "erro":
        pool.encerrar_login(account_id)
        raise _erro(login.erro, login.password)
    pool.encerrar_login(account_id)
    raise HTTPException(status_code=504, detail={
        "code": "LOGIN_TIMEOUT", "message": "O Instagram demorou demais para responder ao login",
    })


@router.post("/login")
async def login(body: LoginRequest):
    """Começa o login por senha. Responde ok | two_factor | challenge."""
    try:
        proxy = pool.proxy_valido(body.proxy)
    except ValueError as e:
        raise HTTPException(status_code=422, detail={"code": "BAD_PROXY", "message": str(e)})
    pendente = await asyncio.to_thread(pool.abrir_login, body.account_id, body.username, body.password, proxy)
    return await _responder(body.account_id, pendente)


@router.post("/verify-2fa")
async def verify_2fa(body: CodeRequest):
    """O código do app autenticador (ou SMS) dos dois fatores."""
    pendente = pool.login_pendente(body.account_id)
    if pendente is None or pendente.estado != "dois_fatores":
        raise HTTPException(status_code=409, detail={
            "code": "NO_PENDING_LOGIN", "message": "Não há login esperando o código de dois fatores. Comece de novo.",
        })
    pendente.iniciar(verification_code=body.code.replace(" ", ""))
    resposta = await _responder(body.account_id, pendente)
    if resposta["status"] == "two_factor":
        resposta["rejected"] = True        # o Instagram pediu de novo: o código não valeu
    return resposta


@router.post("/challenge-code")
async def challenge_code(body: CodeRequest):
    """O código de verificação que o Instagram mandou por e-mail ou SMS."""
    pendente = pool.login_pendente(body.account_id)
    if pendente is None or pendente.estado != "pede_codigo":
        raise HTTPException(status_code=409, detail={
            "code": "NO_PENDING_CHALLENGE", "message": "Não há verificação esperando um código. Comece de novo.",
        })
    pendente.entregar_codigo(body.code.replace(" ", ""))
    resposta = await _responder(body.account_id, pendente)
    if resposta["status"] == "challenge":
        resposta["rejected"] = True
    return resposta


@router.post("/load")
async def load_session(body: LoadRequest):
    """Põe no pool uma sessão guardada (depois de reiniciar). Não fala com o Instagram."""
    try:
        proxy = pool.proxy_valido(body.proxy)
        pool.carregar(body.account_id, body.settings, proxy)
    except ValueError as e:
        raise HTTPException(status_code=422, detail={"code": "BAD_PROXY", "message": str(e)})
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail={"code": "BAD_SESSION", "message": pool.limpar_texto(e)})
    return {"loaded": True}


@router.get("/status")
async def session_status(account_id: str):
    pendente = pool.login_pendente(account_id)
    return {"loaded": pool.is_loaded(account_id), "pending": pendente.estado if pendente else None}


@router.post("/ping")
async def ping(body: AccountRequest):
    """A sessão ainda vale? Faz UMA chamada ao Instagram e devolve o perfil."""
    entrada = pool.entrada(body.account_id)
    if entrada is None:
        raise HTTPException(status_code=400, detail={"code": "SESSION_NOT_LOADED", "message": "Sessão não carregada"})
    async with entrada["lock"]:
        client = entrada["client"]
        try:
            await asyncio.to_thread(client.account_info)
        except Exception as e:  # noqa: BLE001
            raise _erro(e)
        perfil = await asyncio.to_thread(pool.resumo_do_perfil, client)
        return {"ok": True, "profile": perfil, "settings": client.get_settings()}


@router.post("/evict")
async def evict_session(body: AccountRequest):
    pool.evict(body.account_id)
    return {"evicted": True}
