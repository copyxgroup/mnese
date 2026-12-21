#!/bin/sh
set -eu

envsubst '${VITE_SUPABASE_URL} ${VITE_SUPABASE_PUBLISHABLE_KEY}' \
  < /etc/mnese/runtime-config.js.template \
  > /usr/share/nginx/html/runtime-config.js
