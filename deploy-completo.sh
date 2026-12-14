#!/usr/bin/env bash
# Deploy COMPLETO: deixa o servidor IDÊNTICO ao GitHub, sem deixar nada para
# trás — hard reset para o último commit da branch e tudo reconstruído do zero
# (sem cache). Os dados ficam: .env, banco (pgdata), mídias (uploads) e os
# certificados HTTPS são volumes/arquivos fora do git e não são tocados.
#
#   sudo -i
#   cd /opt/insta-automation && bash deploy-completo.sh
#
# Primeira vez (a VPS ainda não tem este arquivo):
#   cd /opt/insta-automation && git fetch origin claude/nifty-dijkstra-ebzsp9 \
#     && git show FETCH_HEAD:deploy-completo.sh > /root/deploy-completo.sh && bash /root/deploy-completo.sh
#
# Antes de mexer, guarda um backup do banco e do .env em /opt/insta-backups e
# marca o código atual com uma tag (antes-do-deploy-DATA) para poder voltar.
# Outra branch:  bash deploy-completo.sh nome-da-branch
set -euo pipefail
# A pasta do projeto: a do script ou, se ele foi baixado à parte, /opt/insta-automation
# (PROJETO=/outra/pasta muda).
DIR="${PROJETO:-$(cd "$(dirname "$0")" && pwd)}"
[ -f "$DIR/docker-compose.yml" ] || DIR=/opt/insta-automation
cd "$DIR" || { echo "Pasta do projeto não encontrada ($DIR)."; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Rode como root: sudo -i e depois bash deploy-completo.sh"; exit 1; }
[ -f .env ] || { echo "Falta o arquivo .env nesta pasta ($(pwd)) — sem ele nada sobe."; exit 1; }

RAMO="${1:-claude/nifty-dijkstra-ebzsp9}"
QUANDO=$(date +%Y%m%d-%H%M%S)

# Um deploy por vez: a mesma trava do deploy pelo GitHub Actions
# (ops/nexora-vps-deploy) e do deploy.sh da atualização automática.
exec 9>/run/lock/nexora-production-deploy.lock
flock -n 9 || { echo "Outro deploy está rodando — esperando ele terminar (até 30 min)…"; flock -w 1800 9 || { echo "Desisti: o outro deploy não terminou."; exit 1; }; }
BACKUPS=/opt/insta-backups
mkdir -p "$BACKUPS"

echo "━━ 1/7 Backup do banco e do .env"
cp -a .env "$BACKUPS/env-$QUANDO"
if docker compose exec -T db pg_isready -U postgres -d insta >/dev/null 2>&1; then
  docker compose exec -T db pg_dump -U postgres -d insta | gzip > "$BACKUPS/banco-$QUANDO.sql.gz"
  echo "   banco: $BACKUPS/banco-$QUANDO.sql.gz ($(du -h "$BACKUPS/banco-$QUANDO.sql.gz" | cut -f1))"
else
  echo "   banco não está rodando agora — segue sem backup do banco"
fi
echo "   .env:  $BACKUPS/env-$QUANDO"

echo "━━ 2/7 Guardando o código atual (para voltar, se precisar)"
git tag -f "antes-do-deploy-$QUANDO" HEAD >/dev/null 2>&1 && echo "   tag: antes-do-deploy-$QUANDO ($(git rev-parse --short HEAD))" || true
# Mudança feita à mão em arquivo do projeto fica guardada no stash, não se perde.
if ! git diff --quiet || ! git diff --cached --quiet; then
  git stash push -m "deploy-completo $QUANDO" >/dev/null && echo "   mudanças locais guardadas: git stash list"
fi

echo "━━ 3/7 Baixando TUDO do GitHub ($RAMO) e fazendo o hard reset"
git fetch --prune origin "+refs/heads/$RAMO:refs/remotes/origin/$RAMO"
git checkout -q -B "$RAMO" "origin/$RAMO"
git reset --hard "origin/$RAMO"
git branch -q --set-upstream-to="origin/$RAMO" "$RAMO"
chmod +x deploy.sh atualizar-sozinho.sh instalar-atualizacao-automatica.sh deploy-completo.sh
VERSAO=$(git rev-parse --short HEAD)
VERSAO_EM=$(git log -1 --format=%cI)
export VERSAO VERSAO_EM
echo "   agora em: $VERSAO — $(git log -1 --format=%s)"

echo "━━ 4/7 Reconstruindo tudo do zero (sem cache — leva alguns minutos)"
# Se o build falhar, os containers antigos continuam no ar (o up só vem depois).
docker compose build --pull --no-cache

echo "━━ 5/7 Subindo os containers novos"
docker compose up -d --force-recreate --remove-orphans
docker image prune -f >/dev/null

echo "━━ 6/7 Esperando a API responder (migrações do banco rodam agora)"
PORTA=$(grep -E "^APP_PORT=" .env 2>/dev/null | cut -d= -f2 || true)
SAUDE=""
for _ in $(seq 1 60); do
  SAUDE=$(curl -fsS "http://127.0.0.1:${PORTA:-3000}/healthz" 2>/dev/null || true)
  [ -n "$SAUDE" ] && break
  sleep 3
done
if [ -z "$SAUDE" ]; then
  echo "❌ A API não respondeu em 3 minutos. Últimas linhas do log:"
  docker compose logs --tail 60 app
  echo
  echo "Para voltar ao código de antes:  git reset --hard antes-do-deploy-$QUANDO && ./deploy.sh"
  exit 1
fi
echo "   $SAUDE"
echo "$SAUDE" | grep -q "\"versao\":\"$VERSAO\"" && echo "   ✅ versão no ar: $VERSAO" || echo "   ⚠️ a API respondeu, mas sem a versão $VERSAO — confira: docker compose ps"

# Solta a trava do deploy antes: ligar o timer roda uma conferência na hora, e ela
# esperaria esta mesma trava.
exec 9>&-

echo "━━ 7/7 Atualização automática (a cada 5 min, do GitHub)"
# Sempre ligada: é o que faz cada versão nova entrar no ar sozinha. O deploy pelo
# GitHub Actions (ops/nexora-vps-deploy), se instalado, convive — os dois usam a
# mesma trava e nunca rodam juntos.
if ./instalar-atualizacao-automatica.sh >/dev/null 2>&1 && systemctl is-active --quiet insta-nova-atualizacao.timer; then
  echo "   ✅ ligada — próxima conferência: $(systemctl list-timers insta-nova-atualizacao.timer --no-legend 2>/dev/null | awk '{print $1, $2, $3}' | head -1)"
else
  echo "   ❌ NÃO ligou. Rode: ./instalar-atualizacao-automatica.sh  e me mande a saída."
fi

echo
docker compose ps
echo
echo "✅ Deploy completo: o servidor está igual ao GitHub ($RAMO @ $VERSAO)."
echo "   Backups em $BACKUPS · para voltar o código: git reset --hard antes-do-deploy-$QUANDO && ./deploy.sh"
