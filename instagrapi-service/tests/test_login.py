"""Login por senha, os dois pedidos de código (dois fatores / verificação) e
a sessão carregada de volta depois de reiniciar — tudo com o Client de mentira
do conftest, sem nenhuma chamada de rede real."""

from instagrapi import exceptions as igx


def test_login_direto(cliente_http):
    r = cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["status"] == "ok"
    assert corpo["profile"]["username"] == "fulana"
    assert corpo["settings"]["authorization_data"]["ds_user_id"] == "7777777"

    status = cliente_http.get("/session/status", params={"account_id": "c1"}).json()
    assert status == {"loaded": True, "pending": None}


def test_senha_errada(cliente_http, isolar_instagrapi):
    isolar_instagrapi.comportamento_login = lambda *a: (_ for _ in ()).throw(igx.BadPassword("senha errada"))
    r = cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "errada"})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "BAD_PASSWORD"
    # a senha não vaza na mensagem de erro
    assert "errada" not in r.json()["detail"]["message"]
    assert cliente_http.get("/session/status", params={"account_id": "c1"}).json()["loaded"] is False


def test_dois_fatores_completo(cliente_http, isolar_instagrapi):
    def comportamento(client, username, password, verification_code):
        if not verification_code:
            raise igx.TwoFactorRequired("precisa do código")
    isolar_instagrapi.comportamento_login = comportamento

    r = cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    assert r.json()["status"] == "two_factor"

    r = cliente_http.post("/session/verify-2fa", json={"account_id": "c1", "code": "123456"})
    assert r.json()["status"] == "ok"
    assert cliente_http.get("/session/status", params={"account_id": "c1"}).json()["loaded"] is True


def test_dois_fatores_codigo_errado_pode_tentar_de_novo(cliente_http, isolar_instagrapi):
    tentativas = {"n": 0}

    def comportamento(client, username, password, verification_code):
        if not verification_code:
            raise igx.TwoFactorRequired("precisa do código")
        tentativas["n"] += 1
        if tentativas["n"] == 1:
            raise igx.TwoFactorRequired("código errado")
    isolar_instagrapi.comportamento_login = comportamento

    cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    r1 = cliente_http.post("/session/verify-2fa", json={"account_id": "c1", "code": "000000"})
    assert r1.json() == {"status": "two_factor", "rejected": True}

    r2 = cliente_http.post("/session/verify-2fa", json={"account_id": "c1", "code": "123456"})
    assert r2.json()["status"] == "ok"


def test_2fa_sem_login_pendente(cliente_http):
    r = cliente_http.post("/session/verify-2fa", json={"account_id": "sem-login", "code": "123456"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "NO_PENDING_LOGIN"


def test_codigo_de_verificacao_por_email_ou_sms(cliente_http, isolar_instagrapi):
    """O challenge_code_handler do Client é chamado DURANTE login() — o pool
    tem que devolver 'challenge' para o painel e aceitar o código depois."""
    def comportamento(client, username, password, verification_code):
        codigo = client.challenge_code_handler(username, "EMAIL")
        if not codigo:
            raise igx.ChallengeRequired("esperando o código")

    isolar_instagrapi.comportamento_login = comportamento
    r = cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    assert r.json() == {"status": "challenge", "via": "EMAIL"}

    r2 = cliente_http.post("/session/challenge-code", json={"account_id": "c1", "code": "54 32 10"})
    assert r2.json()["status"] == "ok"
    assert cliente_http.get("/session/status", params={"account_id": "c1"}).json()["loaded"] is True


def test_codigo_de_verificacao_sem_espacos_chega_limpo_ao_handler(cliente_http, isolar_instagrapi):
    """O espaço que a pessoa cola junto do código ("54 32 10") não pode
    sobrar: challenge_code_handler recebe o código pronto para a Meta."""
    recebido = {}

    def comportamento(client, username, password, verification_code):
        codigo = client.challenge_code_handler(username, "EMAIL")
        recebido["codigo"] = codigo
        if not codigo:
            raise igx.ChallengeRequired("esperando o código")

    isolar_instagrapi.comportamento_login = comportamento
    cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    cliente_http.post("/session/challenge-code", json={"account_id": "c1", "code": "54 32 10"})
    assert recebido["codigo"] == "543210"


def test_challenge_sem_pedido_pendente(cliente_http):
    r = cliente_http.post("/session/challenge-code", json={"account_id": "sem-nada", "code": "1234"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "NO_PENDING_CHALLENGE"


def test_carregar_sessao_guardada_nao_fala_com_o_instagram(cliente_http, isolar_instagrapi):
    r = cliente_http.post("/session/load", json={
        "account_id": "c2", "settings": {"uuids": {"a": "1"}, "authorization_data": {"ds_user_id": "99"}},
    })
    assert r.json() == {"loaded": True}
    assert cliente_http.get("/session/status", params={"account_id": "c2"}).json()["loaded"] is True
    # nenhum client de mentira chamou login() — só foi criado e recebeu as settings
    assert all(("login", "") not in c.chamadas for c in isolar_instagrapi._instancias)


def test_proxy_invalido_e_recusado(cliente_http):
    r = cliente_http.post("/session/login", json={
        "account_id": "c1", "username": "f", "password": "s", "proxy": "não é uma url",
    })
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "BAD_PROXY"


def test_sem_token_interno_e_recusado(cliente_http):
    cliente_http.headers.pop("x-internal-token")
    r = cliente_http.post("/session/login", json={"account_id": "c1", "username": "f", "password": "s"})
    assert r.status_code == 401


def test_ping_usa_a_sessao_carregada(cliente_http):
    cliente_http.post("/session/login", json={"account_id": "c1", "username": "fulana", "password": "s3nha"})
    r = cliente_http.post("/session/ping", json={"account_id": "c1"})
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["profile"]["username"] == "fulana"


def test_ping_sem_sessao(cliente_http):
    r = cliente_http.post("/session/ping", json={"account_id": "nunca-logou"})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "SESSION_NOT_LOADED"


def test_evict_remove_sessao_e_login_pendente(cliente_http, isolar_instagrapi):
    def comportamento(client, username, password, verification_code):
        raise igx.TwoFactorRequired("precisa do código")
    isolar_instagrapi.comportamento_login = comportamento
    cliente_http.post("/session/login", json={"account_id": "c1", "username": "f", "password": "s"})
    assert cliente_http.get("/session/status", params={"account_id": "c1"}).json()["pending"] == "dois_fatores"

    cliente_http.post("/session/evict", json={"account_id": "c1"})
    assert cliente_http.get("/session/status", params={"account_id": "c1"}).json() == {"loaded": False, "pending": None}
