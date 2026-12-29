#!/usr/bin/env bash
# HERUPU — atualiza pelo GitHub (ramo herupu-agentes), testa e volta sozinho se der erro. Rodado à mão pelo Aécio no Termius.
cd "$(dirname "$0")/.." || exit 1
mkdir -p dados; umask 077; exec > >(tee dados/atualizacao.log) 2>&1
exec 9>/tmp/herupu-atualizar.lock; flock -n 9 || { echo "Já tem uma atualização rodando."; exit 1; }
export HOME="${HOME:-/root}"
echo "INICIO $(date '+%d/%m %H:%M:%S')"
ANTES="${1:-$(git rev-parse HEAD)}" # versão para onde voltar se der erro
LIVRE=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); echo "Memória livre: ${LIVRE} MB; espaço: $(df -h --output=avail /opt | tail -1)"
[ "$LIVRE" -lt 2000 ] && echo "AVISO: o ouvido usa uns 1,4 GB de memória; pode ficar apertado."
tar czf "$HOME/herupu-antes.tgz" --exclude=dados/midia --exclude=dados/editor .env dados 2>/dev/null
git fetch origin herupu-agentes && git merge --ff-only FETCH_HEAD || { echo "FALHOU: não consegui baixar a atualização."; exit 1; }
if [ "$ANTES" != "$(git rev-parse HEAD)" ]; then
  git diff --quiet "$ANTES" HEAD -- package-lock.json || npm install --omit=dev
fi
bash ferramentas/instalar-voz.sh || echo "AVISO: a voz ou o ouvido não instalou."
systemctl restart herupu-legendario
for i in $(seq 1 20); do sleep 2; if curl -fsS http://127.0.0.1:8790/saude >/dev/null; then echo "PRONTO $(git log -1 --format='%h %s')"; exit 0; fi; done
git reset --keep "$ANTES"; systemctl restart herupu-legendario; echo "FALHOU: voltei para a versão anterior."
