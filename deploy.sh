#!/bin/bash
set -euo pipefail
cd /root/insta-automation

# O GitHub envia somente o SHA pelo comando original da chave restrita.
alvo=${SSH_ORIGINAL_COMMAND:-}
if [[ "${1:-}" == --github || -n "$alvo" ]] && [[ ! "$alvo" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Commit de deploy inválido." >&2
  exit 1
fi

git_dir=$(git rev-parse --absolute-git-dir)
exec 9>"$git_dir/nexora-deploy.lock"
flock -n 9 || { echo "Já existe um deploy em execução." >&2; exit 1; }

if [[ "$(git branch --show-current)" != main ]] ||
   [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "O checkout do VPS precisa estar na main e sem alterações rastreadas." >&2
  exit 1
fi

git fetch origin refs/heads/main
remoto=$(git rev-parse FETCH_HEAD)
if [[ -n "$alvo" && "$alvo" != "$remoto" ]]; then
  echo "A main avançou. Acione o deploy novamente para a revisão atual." >&2
  exit 1
fi
git merge --ff-only "$remoto"
if [[ "$(git rev-parse HEAD)" != "$remoto" ]]; then
  echo "O checkout do VPS contém commits locais fora da main remota." >&2
  exit 1
fi

# Instalação inicial e tentativas após falha usam a última revisão validada.
estado="$git_dir/nexora-deployed"
anterior=
if [[ -f "$estado" ]]; then
  read -r anterior < "$estado"
fi
if [[ "$anterior" =~ ^[0-9a-f]{40}$ ]] && git merge-base --is-ancestor "$anterior" "$remoto"; then
  mudancas=$(git diff --name-only "$anterior" "$remoto")
else
  mudancas=all
fi

if [[ "$mudancas" == all ]] || grep -Eq '(^|/)package(-lock)?\.json$|^backend/Dockerfile$|^docker-compose' <<< "$mudancas"; then
  docker compose up --build -d
else
  if grep -Eq '^instagrapi-service/(app/|Dockerfile$|requirements\.txt$)' <<< "$mudancas"; then
    docker compose up --build -d instagrapi-svc
  fi
  if grep -Eq '^backend/src/' <<< "$mudancas"; then
    docker compose restart backend worker
  fi
  if grep -Eq '^frontend/' <<< "$mudancas"; then
    docker compose up --build -d --no-deps frontend
  fi
fi

for tentativa in {1..24}; do
  ativos=$(docker compose ps --status running --services)
  if printf '%s\n' mongo redis backend worker instagrapi-svc frontend |
      while IFS= read -r servico; do grep -Fxq "$servico" <<< "$ativos" || exit 1; done &&
    docker compose exec -T backend node -e '
      Promise.all([
        fetch("http://localhost:3000/", {signal: AbortSignal.timeout(3000)}),
        fetch("http://instagrapi-svc:8000/healthz", {signal: AbortSignal.timeout(3000)})
      ]).then(results => { if (results.some(result => !result.ok)) process.exitCode = 1; })
        .catch(() => { process.exitCode = 1; });
    ' &&
    docker compose exec -T frontend nginx -t; then
    printf '%s\n' "$remoto" > "$estado.tmp"
    mv -- "$estado.tmp" "$estado"
    docker compose ps
    echo "Deploy validado no commit $remoto"
    exit 0
  fi
  sleep 5
done

docker compose ps
echo "Os serviços não ficaram prontos. O commit não foi marcado como implantado." >&2
exit 1
