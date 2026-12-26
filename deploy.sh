#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
action=${1:-help}
case "$action" in
  init|start|bind|demo|up|test|probe|probe-media|status|logs|down|backup) ;;
  *) printf '%s\n' '用法  bash deploy.sh init|start|demo|bind|up|test|probe|probe-media|status|logs|down|backup'; exit 0 ;;
esac
if [[ ! -e .env ]]; then
  token=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [[ ${#token} == 64 ]]
  sed "s/^ADMIN_TOKEN=.*/ADMIN_TOKEN=$token/" .env.example > .env
  printf '%s\n' '已生成 .env，管理口令位于 ADMIN_TOKEN。请勿把该文件发给别人。'
fi
chmod 600 .env
if [[ $action == init ]]; then
  if grep -q '^ADMIN_TOKEN=$' .env; then
    token=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
    sed -i "s/^ADMIN_TOKEN=.*/ADMIN_TOKEN=$token/" .env
  fi
  printf '%s\n' '配置准备完成。运行 bash deploy.sh demo 可在无密钥时试用。'
  exit 0
fi
command -v docker >/dev/null || { echo '需要 Docker Engine 和 Compose v2。'; exit 1; }
docker compose version >/dev/null
docker info >/dev/null
# Avoid hard-to-diagnose overrides from the login shell.
unset OPENAI_API_KEY QQ_APP_ID QQ_APP_SECRET QQ_OWNER_OPENID QQ_GROUP_ACCESS ADMIN_TOKEN OPENAI_MODEL ADMIN_PORT MONTHLY_BUDGET_USD
export FIREFLY_DEMO=0
if [[ $action == demo ]]; then
  export FIREFLY_DEMO=1 OPENAI_API_KEY= QQ_APP_ID= QQ_APP_SECRET= QQ_OWNER_OPENID=
fi
compose=(docker compose --env-file .env -f compose.yaml)
"${compose[@]}" config --quiet
case "$action" in
  start)
    if ! grep -Eq '^OPENAI_API_KEY=[^[:space:]]+' .env; then
      printf '%s' '请粘贴 OpenAI API Key（输入时不回显），按回车继续。' >&2
      IFS= read -rs key
      printf '\n' >&2
      [[ "$key" =~ ^[A-Za-z0-9._-]{20,512}$ ]] || { echo '密钥格式异常，请检查。'; exit 1; }
      tmp=$(mktemp -d "$PWD/.bind.XXXXXXXX")
      trap 'rm -rf -- "$tmp"' EXIT
      awk '!/^OPENAI_API_KEY=/' .env > "$tmp/merged"
      printf 'OPENAI_API_KEY=%s\n' "$key" >> "$tmp/merged"
      unset key
      chmod 600 "$tmp/merged"
      mv "$tmp/merged" .env
      rmdir -- "$tmp"
      trap - EXIT
    fi
    if ! grep -Eq '^QQ_APP_ID=[^[:space:]]+' .env || ! grep -Eq '^QQ_APP_SECRET=[^[:space:]]+' .env; then
      bash deploy.sh bind
    fi
    exec bash deploy.sh up
    ;;
  bind)
    "${compose[@]}" build
    tmp=$(mktemp -d "$PWD/.bind.XXXXXXXX")
    trap 'rm -rf -- "$tmp"' EXIT
    docker run --rm --log-driver=none -it --read-only --tmpfs /tmp:mode=1777,size=16m \
      --cap-drop ALL --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
      --mount "type=bind,src=$tmp,dst=/bind" firefly-qq:local node scripts/bind.mjs
    test -s "$tmp/qq.env"
    awk '!/^(QQ_APP_ID|QQ_APP_SECRET|QQ_OWNER_OPENID)=/' .env > "$tmp/merged"
    cat "$tmp/qq.env" >> "$tmp/merged"
    chmod 600 "$tmp/merged"
    mv "$tmp/merged" .env
    echo '机器人凭据已写入 .env。执行 bash deploy.sh up 应用。'
    ;;
  demo|up)
    if [[ "$action" == up ]]; then
      for key in QQ_APP_ID QQ_APP_SECRET OPENAI_API_KEY; do
        grep -Eq "^${key}=[^[:space:]]+" .env || { echo "请先在 .env 填写 $key"; exit 1; }
      done
    fi
    "${compose[@]}" up -d --build --wait --wait-timeout 90
    "${compose[@]}" ps
    echo '管理服务已启动。QQ 实际连接状态请查看面板或 bash deploy.sh logs。'
    ;;
  probe-media)
    "${compose[@]}" build
    "${compose[@]}" run --rm -T --no-deps firefly node scripts/probe-media.mjs
    ;;
  probe)
    "${compose[@]}" build
    "${compose[@]}" run --rm -T --no-deps firefly node scripts/probe.mjs
    ;;
  test)
    "${compose[@]}" build
    docker run --rm --network=none --read-only --tmpfs /tmp:mode=1777,size=48m firefly-qq:local node --test
    ;;
  status) "${compose[@]}" ps ;;
  logs) "${compose[@]}" logs --tail=80 firefly ;;
  down) "${compose[@]}" down ;;
  backup)
    mkdir -p backup
    dest="backup/firefly-$(date +%Y%m%d-%H%M%S).sqlite"
    "${compose[@]}" exec -T firefly node scripts/backup.mjs > "$dest.part"
    test -s "$dest.part"
    mv "$dest.part" "$dest"
    "${compose[@]}" exec -T firefly node scripts/backup.mjs billing > "$dest.billing.part"
    if [[ -s "$dest.billing.part" ]]; then mv "$dest.billing.part" "$dest.billing"; else rm -f -- "$dest.billing.part"; fi
    echo "已备份当前实例到 $dest，正式模式另有 .billing 账本。请单独保管 .env。"
    ;;
esac
