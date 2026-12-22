#!/usr/bin/env bash
set -euo pipefail

destination=${1:?Provide Pages staging directory}/games/wow-daily.json
if [[ -z "${WOW_BLIZZARD_CLIENT_ID:-}" && -z "${WOW_BLIZZARD_CLIENT_SECRET:-}" ]]; then
  printf 'WoW Forever feed awaits Blizzard API credentials\n'
  # Local builds use the checked-in placeholder. Never publish it over a live feed.
  if [[ "${GITHUB_ACTIONS:-}" != true ]]; then exit 0; fi
  retain_only=true
fi

previous=$(mktemp)
trap 'rm -f -- "$previous"' EXIT
if response=$(curl --silent --show-error --max-time 15 --max-filesize 4194304 \
    --output "$previous" --write-out '%{http_code}' \
    https://wnalstlr777.github.io/AI-Studio/games/wow-daily.json) && [[ "$response" == 200 ]]; then
  if [[ "${retain_only:-false}" != true && "${HOUSE_ONLY_SCHEDULE:-false}" != true ]] &&
      node scripts/refresh-wow-market.mjs "$destination" "$previous"; then
    exit 0
  fi
  if node --input-type=module - "$previous" "$destination" "${HOUSE_ONLY_SCHEDULE:-false}" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { readMarket } from './games/market-data.js';
const summary = readMarket(JSON.parse(readFileSync(process.argv[2], 'utf8')));
if (process.argv[4] !== 'true' && summary.cooldown) summary.cooldown.delayed = true;
writeFileSync(process.argv[3], JSON.stringify(summary) + '\n');
JS
  then
    if [[ "${HOUSE_ONLY_SCHEDULE:-false}" != true ]]; then
      printf '::warning::Retained the previous market snapshot after an update failure\n'
    fi
    exit 0
  fi
elif [[ "${response:-}" == 404 ]]; then
  if [[ "${retain_only:-false}" == true ]]; then exit 0; fi
  node scripts/refresh-wow-market.mjs "$destination"
  exit
fi
# Publishing over an inaccessible or invalid prior feed could erase price history.
printf '::error::Previous market snapshot unavailable; keeping the existing Pages deployment\n' >&2
exit 1
