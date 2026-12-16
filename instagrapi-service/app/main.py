import hmac
import logging
import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException

from .routes import publish, session

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s — %(message)s")
logger = logging.getLogger(__name__)

TOKEN = os.environ.get("INSTAGRAPI_TOKEN", "")


def exigir_token(x_internal_token: str = Header(default="")):
    """Senhas passam por aqui. Com INSTAGRAPI_TOKEN definido, só quem o conhece entra."""
    if TOKEN and not hmac.compare_digest(x_internal_token, TOKEN):
        raise HTTPException(status_code=401, detail={"code": "UNAUTHORIZED", "message": "Token interno inválido"})


@asynccontextmanager
async def _startup(_app: FastAPI):
    try:
        from importlib.metadata import version
        logger.info("STARTUP instagrapi version=%s", version("instagrapi"))
    except Exception:  # noqa: BLE001
        logger.info("STARTUP instagrapi (versão não lida)")
    if not TOKEN:
        logger.warning("INSTAGRAPI_TOKEN não definido: o serviço aceita qualquer chamada da rede interna")
    yield


app = FastAPI(
    title="InstagrapiService",
    docs_url=None, redoc_url=None, openapi_url=None,   # serviço interno, sem documentação pública
    lifespan=_startup,
)
# O token é exigido por rota incluída, não no app inteiro: dependência do
# FastAPI(dependencies=...) vale para toda rota e não dá para tirar depois —
# por isso /health (usado pelo healthcheck do Docker, sem o token) fica fora.
app.include_router(session.router, dependencies=[Depends(exigir_token)])
app.include_router(publish.router, dependencies=[Depends(exigir_token)])


@app.get("/health")
async def health():
    return {"ok": True}
