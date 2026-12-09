import asyncio
from types import SimpleNamespace
from unittest.mock import Mock

from app.models import PublishReelRequest
from app.routes import publish


CAPTION = "Legenda do Reel 🎬\n#teste"


def reel(caption):
    return SimpleNamespace(
        pk="123", id="123_456", code="abc", caption_text=caption,
        usertags=[], location=None,
    )


def publish_mocked(monkeypatch, tmp_path, client, caption=CAPTION):
    path = tmp_path / "reel.mp4"
    path.touch()

    async def get_entry(_):
        return {"lock": asyncio.Lock(), "client": client}

    monkeypatch.setattr(publish.session_pool, "is_loaded", lambda _: True)
    monkeypatch.setattr(publish.session_pool, "get_entry", get_entry)
    monkeypatch.setattr(publish.session_pool, "medir_ip_de_saida", lambda *_: None)
    return asyncio.run(publish.publish_reel(PublishReelRequest(
        account_id="local", media_path=str(path), caption=caption,
    )))


def test_preserves_caption_confirmed_in_upload(monkeypatch, tmp_path):
    client = Mock()
    client.clip_upload.return_value = reel(CAPTION)

    result = publish_mocked(monkeypatch, tmp_path, client)

    assert result["caption_status"] == "confirmed"
    assert client.clip_upload.call_args.kwargs["caption"] == CAPTION
    client.media_info.assert_not_called()
    client.media_edit.assert_not_called()


def test_repairs_empty_caption_on_the_same_reel(monkeypatch, tmp_path):
    client = Mock()
    client.clip_upload.return_value = reel("")
    client.media_info.side_effect = [reel(""), reel(CAPTION)]

    result = publish_mocked(monkeypatch, tmp_path, client)

    assert result["media_full_id"] == "123_456"
    assert result["caption_status"] == "confirmed"
    client.clip_upload.assert_called_once()
    client.media_edit.assert_called_once_with("123_456", CAPTION, usertags=[], location=None)


def test_failed_edit_keeps_the_published_id(monkeypatch, tmp_path):
    client = Mock()
    client.clip_upload.return_value = reel("")
    client.media_info.return_value = reel("")
    client.media_edit.side_effect = RuntimeError("edit failed")

    result = publish_mocked(monkeypatch, tmp_path, client)

    assert result["media_full_id"] == "123_456"
    assert result["caption_status"] == "unconfirmed"
    client.clip_upload.assert_called_once()


def test_intentionally_empty_caption_does_not_trigger_edit(monkeypatch, tmp_path):
    client = Mock()
    client.clip_upload.return_value = reel("")

    result = publish_mocked(monkeypatch, tmp_path, client, caption="")

    assert result["caption_status"] == "not_requested"
    client.media_info.assert_not_called()
    client.media_edit.assert_not_called()
