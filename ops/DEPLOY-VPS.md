# Deploy do Nexora em produção

O workflow **Deploy Nexora no VPS** é acionado manualmente na `main`. O código da instalação ativa é atualizado a partir de `claude/nifty-dijkstra-ebzsp9`, acompanhando o checkout `/opt/insta-automation`. A mudança da branch de produção exige conciliar as versões e a estrutura do banco primeiro.

## Configuração inicial

1. Em **Settings → Environments → production**, permita somente a branch `main`. Adicione as variáveis `VPS_HOST=vps-00803d0f.vps.ovh.net` e `VPS_USER=ubuntu`.
2. No seu computador, gere uma chave exclusiva para o workflow com `ssh-keygen -t ed25519 -f ~/.ssh/nexora-deploy -C nexora-github-actions`. Deixe a senha da chave vazia para o workflow e salve o conteúdo de `~/.ssh/nexora-deploy` diretamente no Secret `VPS_SSH_KEY` do ambiente `production`. O arquivo `.pub` é a chave pública.
3. Usando a sessão SSH que você já tem no VPS, instale `ops/nexora-vps-deploy` da `main` como `/usr/local/sbin/nexora-deploy`, com dono `root:root` e modo `0755`. A partir de uma cópia local conferida do repositório, envie com `scp ops/nexora-vps-deploy ubuntu@vps-00803d0f.vps.ovh.net:/home/ubuntu/nexora-vps-deploy` e instale no VPS com `sudo install -o root -g root -m 0755 /home/ubuntu/nexora-vps-deploy /usr/local/sbin/nexora-deploy`.
4. Acrescente uma linha em `/home/ubuntu/.ssh/authorized_keys`, preservando as chaves existentes. Troque o trecho `ssh-ed25519 …` pelo conteúdo de uma linha do arquivo `.pub` que você gerou. Use as permissões `0700` no diretório `.ssh` e `0600` no arquivo `authorized_keys`.

   ```text
   restrict,command="/usr/bin/sudo -n /usr/local/sbin/nexora-deploy" ssh-ed25519 … nexora-github-actions
   ```

5. Na sessão já autenticada do VPS, gere a linha do Secret `VPS_KNOWN_HOSTS` usando a chave pública do servidor. Use o mesmo nome configurado em `VPS_HOST`.

   ```bash
   sudo awk '{print "vps-00803d0f.vps.ovh.net", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub
   ```

6. Confira `systemctl cat insta-nova-atualizacao.service` e `systemctl is-active insta-nova-atualizacao.service`. Se o timer antigo estiver configurado para a mesma pasta `/opt/insta-automation`, aguarde uma execução em andamento terminar e desabilite esse timer com `sudo systemctl disable --now insta-nova-atualizacao.timer`, para usar o Actions como único acionador de produção.
7. Execute o workflow na `main`. O log informa o commit publicado após validar os contêineres e o endpoint de saúde. Para confirmar a correção da legenda, acompanhe uma publicação real posterior ao deploy e compare a legenda no Reel com a do envio.
