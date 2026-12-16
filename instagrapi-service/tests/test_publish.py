"""Publicar Reel, foto, story e comentário — sempre com a sessão já carregada.
O arquivo de mídia precisa estar dentro de UPLOADS_ROOT; fora disso, 422."""

from instagrapi import exceptions as igx


def _logar(cliente_http, account_id="c1"):
    cliente_http.post("/session/login", json={"account_id": account_id, "username": "fulana", "password": "s3nha"})


def test_publicar_sem_sessao_carregada(cliente_http, arquivo_de_midia):
    r = cliente_http.post("/publish/reel", json={"account_id": "sem-login", "media_path": str(arquivo_de_midia())})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "SESSION_NOT_LOADED"


def test_publicar_reel(cliente_http, arquivo_de_midia):
    _logar(cliente_http)
    video = arquivo_de_midia("reel.mp4")
    r = cliente_http.post("/publish/reel", json={"account_id": "c1", "media_path": str(video), "caption": "oi"})
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["media_id"] == "111"
    assert corpo["media_full_id"] == "111_7777777"
    assert "settings" in corpo


def test_publicar_reel_com_capa(cliente_http, arquivo_de_midia):
    _logar(cliente_http)
    video, capa = arquivo_de_midia("reel.mp4"), arquivo_de_midia("capa.jpg")
    r = cliente_http.post("/publish/reel", json={
        "account_id": "c1", "media_path": str(video), "cover_path": str(capa),
    })
    assert r.status_code == 200


def test_publicar_reel_capa_ausente_nao_derruba_o_envio(cliente_http, arquivo_de_midia, tmp_path):
    _logar(cliente_http)
    video = arquivo_de_midia("reel.mp4")
    r = cliente_http.post("/publish/reel", json={
        "account_id": "c1", "media_path": str(video), "cover_path": str(tmp_path / "nao-existe.jpg"),
    })
    assert r.status_code == 200  # a capa é descartada, não trava a publicação


def test_arquivo_fora_de_uploads_e_recusado(cliente_http, tmp_path):
    _logar(cliente_http)
    fora = tmp_path.parent / "fora-do-uploads.mp4"
    fora.write_bytes(b"x")
    r = cliente_http.post("/publish/reel", json={"account_id": "c1", "media_path": str(fora)})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "BAD_PATH"


def test_arquivo_inexistente(cliente_http, tmp_path):
    _logar(cliente_http)
    r = cliente_http.post("/publish/reel", json={"account_id": "c1", "media_path": str(tmp_path / "fantasma.mp4")})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "MEDIA_MISSING"


def test_publicar_foto(cliente_http, arquivo_de_midia):
    _logar(cliente_http)
    foto = arquivo_de_midia("foto.jpg")
    r = cliente_http.post("/publish/post", json={"account_id": "c1", "media_path": str(foto), "caption": "legenda"})
    assert r.status_code == 200
    assert r.json()["media_id"] == "222"


def test_story_video_vai_para_video_upload(cliente_http, arquivo_de_midia, isolar_instagrapi):
    _logar(cliente_http)
    video = arquivo_de_midia("story.mp4")
    r = cliente_http.post("/publish/story", json={"account_id": "c1", "media_path": str(video)})
    assert r.status_code == 200
    assert r.json()["media_id"] == "444"
    client = isolar_instagrapi._instancias[-1]
    assert any(c[0] == "video_upload_to_story" for c in client.chamadas)


def test_story_imagem_vai_para_photo_upload(cliente_http, arquivo_de_midia, isolar_instagrapi):
    _logar(cliente_http)
    foto = arquivo_de_midia("story.jpg")
    r = cliente_http.post("/publish/story", json={"account_id": "c1", "media_path": str(foto)})
    assert r.status_code == 200
    assert r.json()["media_id"] == "333"
    client = isolar_instagrapi._instancias[-1]
    assert any(c[0] == "photo_upload_to_story" for c in client.chamadas)


def test_comentar(cliente_http):
    _logar(cliente_http)
    r = cliente_http.post("/publish/comment", json={"account_id": "c1", "media_id": "111_7777777", "text": "legal!"})
    assert r.status_code == 200
    assert r.json()["comment_id"] == "555"


def test_erro_de_publicacao_vira_codigo_classificado(cliente_http, arquivo_de_midia, isolar_instagrapi):
    _logar(cliente_http)
    client = isolar_instagrapi._instancias[-1]
    def recusa(*a, **k): raise igx.FeedbackRequired("ação bloqueada pelo Instagram")
    client.clip_upload = recusa
    r = cliente_http.post("/publish/reel", json={"account_id": "c1", "media_path": str(arquivo_de_midia())})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "ACTION_BLOCKED"


def test_duas_contas_nao_compartilham_arquivo_de_outra_conta_logada(cliente_http, arquivo_de_midia):
    """Publicar numa conta não mexe na sessão nem nas chamadas de outra."""
    _logar(cliente_http, "c1")
    _logar(cliente_http, "c2")
    video = arquivo_de_midia()
    cliente_http.post("/publish/reel", json={"account_id": "c1", "media_path": str(video)})
    status_c2 = cliente_http.get("/session/status", params={"account_id": "c2"}).json()
    assert status_c2["loaded"] is True
