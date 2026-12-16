"""Client de mentira: nada aqui fala com o Instagram de verdade.

`FakeClient` imita só o que `pool.py` e as rotas usam do `instagrapi.Client`.
Os testes controlam o comportamento de `login()` atribuindo uma função a
`FakeClient.comportamento_login` antes de cada chamada.
"""

import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

os.environ.setdefault("INSTAGRAPI_TOKEN", "teste-token")
os.environ.setdefault("UPLOADS_DIR", "/tmp/uploads-teste")

from instagrapi import exceptions as igx  # noqa: E402

from app import pool  # noqa: E402


class FakeClient:
    """Dublê do instagrapi.Client. `_instancias` deixa o teste pegar o client certo."""

    _instancias: list["FakeClient"] = []
    comportamento_login = None  # função(client, username, password, verification_code) -> None, pode levantar

    def __init__(self, *a, **k):
        self.user_id = None
        self.username = None
        self.password = None
        self.proxy = None
        self.delay_range = None
        self._settings = {"uuids": {}, "authorization_data": {}}
        self.challenge_code_handler = None
        self.chamadas = []
        FakeClient._instancias.append(self)

    # setup (chamados por novo_client)
    def set_country(self, *a, **k): pass
    def set_locale(self, *a, **k): pass
    def set_timezone_offset(self, *a, **k): pass
    def set_proxy(self, proxy): self.proxy = proxy

    def set_settings(self, settings):
        self._settings = dict(settings)

    def get_settings(self):
        return dict(self._settings)

    # login
    def login(self, username, password, relogin=False, verification_code=""):
        self.username, self.password = username, password
        self.chamadas.append(("login", verification_code))
        if FakeClient.comportamento_login:
            FakeClient.comportamento_login(self, username, password, verification_code)
        self.user_id = "7777777"
        self._settings = {"uuids": {"x": "1"}, "authorization_data": {"ds_user_id": self.user_id}}
        return True

    # perfil
    def account_info(self):
        self.chamadas.append(("account_info",))
        return type("Conta", (), {"username": self.username or "conta", "full_name": "Fulana"})()

    def user_info_v1(self, pk):
        self.chamadas.append(("user_info_v1", pk))
        return type("Perfil", (), {
            "username": self.username or "conta", "full_name": "Fulana",
            "follower_count": 120, "following_count": 30, "media_count": 7,
            "account_type": 2, "profile_pic_url": "https://x/avatar.jpg",
        })()

    # publicação — sobrescritos por cada teste quando precisa
    def clip_upload(self, path, caption, thumbnail=None):
        self.chamadas.append(("clip_upload", str(path), caption))
        return type("Media", (), {"pk": "111", "id": "111_7777777", "code": "AAA"})()

    def photo_upload(self, path, caption):
        self.chamadas.append(("photo_upload", str(path), caption))
        return type("Media", (), {"pk": "222", "id": "222_7777777", "code": "BBB"})()

    def photo_upload_to_story(self, path, **kw):
        self.chamadas.append(("photo_upload_to_story", str(path)))
        return type("Media", (), {"pk": "333", "id": "333_7777777", "code": "CCC"})()

    def video_upload_to_story(self, path, **kw):
        self.chamadas.append(("video_upload_to_story", str(path)))
        return type("Media", (), {"pk": "444", "id": "444_7777777", "code": "DDD"})()

    def media_comment(self, media_id, text, replied_to_comment_id=None):
        self.chamadas.append(("media_comment", media_id, text))
        return type("Comment", (), {"pk": "555"})()


@pytest.fixture(autouse=True)
def isolar_instagrapi(monkeypatch, tmp_path):
    """Troca o Client real pelo dublê e isola o pool e a pasta de uploads por teste."""
    FakeClient._instancias = []
    FakeClient.comportamento_login = None
    monkeypatch.setattr(pool, "Client", FakeClient)
    monkeypatch.setattr(pool, "_entradas", {})
    monkeypatch.setattr(pool, "_pendentes", {})
    monkeypatch.setattr(pool, "UPLOADS_ROOT", tmp_path)
    yield FakeClient


@pytest.fixture
def arquivo_de_midia(tmp_path):
    def _criar(nome="video.mp4"):
        p = tmp_path / nome
        p.write_bytes(b"conteudo")
        return p
    return _criar


@pytest.fixture
def cliente_http():
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        c.headers.update({"x-internal-token": os.environ["INSTAGRAPI_TOKEN"]})
        yield c
