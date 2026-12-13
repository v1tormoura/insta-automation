#!/usr/bin/env bash
# Atualiza o servidor com o que está no GitHub.
#   ./deploy.sh            → branch atual
#   ./deploy.sh main       → troca para a branch e atualiza
set -euo pipefail
cd "$(dirname "$0")"

# Um deploy por vez (a mesma trava do deploy-completo.sh e do GitHub Actions).
exec 9>/run/lock/nexora-production-deploy.lock
flock -w 1800 9 || { echo "Outro deploy não terminou em 30 min — tente de novo."; exit 1; }

if [ -n "${1:-}" ]; then git checkout "$1"; fi
git pull --ff-only

# A versão que vai ao ar (o painel mostra em /api/healthz e no Diagnóstico).
VERSAO=$(git rev-parse --short HEAD)
VERSAO_EM=$(git log -1 --format=%cI)
export VERSAO VERSAO_EM

docker compose up -d --build
docker image prune -f >/dev/null

echo
docker compose ps
echo
PORTA=$(grep -E "^APP_PORT=" .env 2>/dev/null | cut -d= -f2 || true)
echo "Saúde: $(curl -fsS http://127.0.0.1:${PORTA:-3000}/healthz || echo 'API ainda subindo — veja: docker compose logs -f app')"
echo "Versão no ar: $VERSAO ($(git log -1 --format=%s))"

# A atualização automática (a cada 5 min, do GitHub) fica sempre ligada: um
# deploy à mão basta para tudo o que vier depois entrar no ar sozinho.
# Com o deploy pelo GitHub Actions instalado (/usr/local/sbin/nexora-deploy), o timer não é religado.
if [ "$(id -u)" = 0 ] && [ ! -x /usr/local/sbin/nexora-deploy ] && ! systemctl is-enabled --quiet insta-nova-atualizacao.timer 2>/dev/null; then
  echo
  echo "Ligando a atualização automática…"
  ./instalar-atualizacao-automatica.sh >/dev/null 2>&1 && echo "✅ Atualização automática ligada (a cada 5 min)." \
    || echo "⚠️ Não consegui ligar a atualização automática — rode: ./instalar-atualizacao-automatica.sh"
fi
