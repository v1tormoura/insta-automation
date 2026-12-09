#!/bin/bash
# Deploy rápido — só reconstrói o que mudou
set -e
cd /root/insta-automation

ANTES=$(git rev-parse HEAD)
echo "📥 Baixando alterações..."
git pull --ff-only origin main

# Compare todos os commits recebidos. Se já estava atualizado, permita
# reaplicar o último commit após um build que falhou ou um pull manual.
if [ "$ANTES" = "$(git rev-parse HEAD)" ]; then
  ANTES=$(git rev-parse --verify HEAD^ 2>/dev/null || git hash-object -t tree /dev/null)
fi
CHANGED=$(git diff --name-only "$ANTES" HEAD)

if grep -Eq '(^|/)package(-lock)?\.json$|^backend/Dockerfile$|^docker-compose' <<< "$CHANGED"; then
  echo "📦 Reconstruindo os serviços..."
  docker compose up --build -d
else
  if grep -Eq '^instagrapi-service/(app/|Dockerfile$|requirements\.txt$)' <<< "$CHANGED"; then
    echo "🐍 Reconstruindo o serviço Instagrapi..."
    docker compose up --build -d instagrapi-svc
  fi
  if grep -Eq '^backend/src/' <<< "$CHANGED" || [ -z "$CHANGED" ]; then
    echo "⚡ Reiniciando a API e o worker..."
    docker compose restart backend worker
  fi
  if grep -Eq '^frontend/' <<< "$CHANGED"; then
    echo "🎨 Reconstruindo o frontend..."
    docker compose up --build -d --no-deps frontend
  fi
fi

echo "✅ Deploy concluído!"
docker compose ps
