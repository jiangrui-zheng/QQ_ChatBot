#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
runtime="$PWD/.cache/runtime/node_modules/node-linux-x64/bin/node"
if [[ ! -x "$runtime" ]]; then runtime=$(command -v node || true); fi
if [[ -z "$runtime" ]] || ! "$runtime" -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)'; then
  echo '需要 Node.js 24 或更新版本。云服务器也可以直接用 bash deploy.sh start。' >&2
  exit 1
fi
unset OPENAI_API_KEY OPENAI_MODEL QQ_APP_ID QQ_APP_SECRET QQ_OWNER_OPENID QQ_GROUP_ACCESS ADMIN_TOKEN MONTHLY_BUDGET_USD
export BIND_ADDRESS=127.0.0.1 PORT="${PORT:-8787}" DATA_DIR="$PWD/data"
case "${1:-help}" in
  test) exec "$runtime" --test test/*.test.mjs ;;
  bind) exec "$runtime" scripts/bind.mjs ;;
  probe-media) exec "$runtime" scripts/probe-media.mjs ;;
  probe) exec "$runtime" scripts/probe.mjs ;;
  demo|start)
    if [[ ! -s .env ]]; then bash deploy.sh init; fi
    if [[ "$1" == demo ]]; then
      export FIREFLY_DEMO=1 OPENAI_API_KEY= QQ_APP_ID= QQ_APP_SECRET= QQ_OWNER_OPENID=
    else
      export FIREFLY_DEMO=0
      if ! grep -Eq '^OPENAI_API_KEY=[^[:space:]]+' .env; then echo '请在项目 .env 填写 OPENAI_API_KEY。'; exit 1; fi
      if ! grep -Eq '^QQ_APP_ID=[^[:space:]]+' .env || ! grep -Eq '^QQ_APP_SECRET=[^[:space:]]+' .env; then
        "$runtime" scripts/bind.mjs
      fi
    fi
    exec "$runtime" --env-file=.env src/main.mjs
    ;;
  *) echo '用法  bash local.sh demo|start|bind|test|probe|probe-media' ;;
esac
