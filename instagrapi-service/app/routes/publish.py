import asyncio
import logging

from fastapi import APIRouter, HTTPException

from .. import pool
from ..models import PublishCommentRequest, PublishPostRequest, PublishReelRequest, PublishStoryRequest

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/publish")

_VIDEO = {".mp4", ".mov", ".m4v", ".webm"}


def _arquivo(bruto: str):
    try:
        return pool.caminho_de_upload(bruto)
    except PermissionError as e:
        raise HTTPException(status_code=422, detail={"code": "BAD_PATH", "message": str(e)})
    except FileNotFoundError as e:
        raise HTTPException(status_code=422, detail={"code": "MEDIA_MISSING", "message": str(e)})


async def _com_sessao(account_id: str):
    entrada = pool.entrada(account_id)
    if entrada is None:
        raise HTTPException(status_code=400, detail={
            "code": "SESSION_NOT_LOADED", "message": "Chame /session/load antes de publicar",
        })
    return entrada


def _identificacao(media) -> dict:
    """`media_id` é o pk puro; `media_full_id` ("pk_userid") é o que o comentário usa."""
    return {
        "media_id": str(media.pk),
        "media_full_id": str(getattr(media, "id", "") or media.pk),
        "media_code": str(getattr(media, "code", "") or ""),
    }


async def _publicar(account_id: str, acao: str, funcao):
    entrada = await _com_sessao(account_id)
    async with entrada["lock"]:
        client = entrada["client"]
        try:
            media = await asyncio.to_thread(funcao, client)
        except Exception as e:  # noqa: BLE001
            logger.warning("%s falhou na conta %s: %s", acao, account_id, type(e).__name__)
            raise HTTPException(status_code=422, detail={
                "code": pool.classify_error(e), "message": pool.limpar_texto(e),
            })
        return {**_identificacao(media), "settings": client.get_settings()}


@router.post("/reel")
async def publish_reel(body: PublishReelRequest):
    video = _arquivo(body.media_path)
    capa = None
    if body.cover_path:
        try:
            capa = pool.caminho_de_upload(body.cover_path)   # capa é opcional: some se faltar
        except (PermissionError, FileNotFoundError):
            capa = None
    return await _publicar(
        body.account_id, "reel",
        lambda c: c.clip_upload(path=video, caption=body.caption or "", thumbnail=capa),
    )


@router.post("/post")
async def publish_post(body: PublishPostRequest):
    foto = _arquivo(body.media_path)
    return await _publicar(
        body.account_id, "post",
        lambda c: c.photo_upload(path=foto, caption=body.caption or ""),
    )


@router.post("/story")
async def publish_story(body: PublishStoryRequest):
    arquivo = _arquivo(body.media_path)
    if arquivo.suffix.lower() in _VIDEO:
        return await _publicar(body.account_id, "story", lambda c: c.video_upload_to_story(path=arquivo))
    return await _publicar(body.account_id, "story", lambda c: c.photo_upload_to_story(path=arquivo))


@router.post("/comment")
async def publish_comment(body: PublishCommentRequest):
    entrada = await _com_sessao(body.account_id)
    async with entrada["lock"]:
        client = entrada["client"]
        try:
            comentario = await asyncio.to_thread(client.media_comment, body.media_id, body.text)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=422, detail={
                "code": pool.classify_error(e), "message": pool.limpar_texto(e),
            })
        return {"comment_id": str(getattr(comentario, "pk", "") or ""), "settings": client.get_settings()}
