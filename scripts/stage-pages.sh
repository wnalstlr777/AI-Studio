#!/usr/bin/env bash
set -euo pipefail

destination=${1:?Provide a Pages staging directory}
if [[ -e "$destination" ]]; then
  printf 'Pages staging directory must be new: %s\n' "$destination" >&2
  exit 1
fi

web_paths=(
  index.html app.webmanifest sw.js pwa/icon-192.png pwa/icon-512.png
  ota/release-note.txt ota/location.js ota/protocol.js ota/trust.js ota/ui.css ota/ui.js
  games/profit.js games/profit-panel.js games/market-data.js games/wow-panel.css games/wow-panel.js
  shared/hina mind/mind.css mind/mind.js mind/domains.js mind/public-summary.js
)
bis_paths=(games/forever-bis.js games/bis-analysis.js games/bis-panel.js games/gear-market.js)
character_paths=(games/character-analysis.js games/character-panel.js)
trend_paths=(games/cooldown-trends.js games/cooldown-chart.js)
house_paths=(house/data.js house/panel.js house/panel.css)
mkdir -p "$destination"
git archive HEAD -- games/priority.js games/wow-ko.js games/item-detail.js "${web_paths[@]}" "${trend_paths[@]}" "${character_paths[@]}" "${bis_paths[@]}" "${house_paths[@]}" docs/hina-gifs mind/survival-summary.json games/wow-daily.json house/house.json |
  tar -x -C "$destination"
if [[ -n "$(find "$destination" -type l -print -quit)" ]]; then
  printf 'Pages staging cannot contain symbolic links\n' >&2
  exit 1
fi
node scripts/validate-mind-summary.mjs "$destination/mind/survival-summary.json"
bash scripts/stage-wow-market.sh "$destination"
node scripts/stage-wow-profile.mjs "$destination"
if [[ -f "$destination/games/wow-profile.json" ]]; then node scripts/stage-bis.mjs "$destination"; fi
node scripts/build-ota.mjs "$destination"

if [[ -n "${HINA_OTA_DEV_REF:-}" ]]; then
  ref="refs/remotes/origin/$HINA_OTA_DEV_REF"
  git check-ref-format "$ref"
  preview=$(mktemp -d)
  trap 'rm -rf -- "$preview"' EXIT
  if git cat-file -e "$ref:games/priority.js"; then web_paths+=(games/priority.js); fi
  if git cat-file -e "$ref:games/wow-ko.js"; then web_paths+=(games/wow-ko.js); fi
  if git cat-file -e "$ref:games/item-detail.js"; then web_paths+=(games/item-detail.js); fi
  if git cat-file -e "$ref:games/bis-panel.js"; then web_paths+=("${bis_paths[@]}"); fi
  if git cat-file -e "$ref:games/character-panel.js"; then web_paths+=("${character_paths[@]}"); fi
  if git cat-file -e "$ref:games/cooldown-chart.js"; then
    web_paths+=("${trend_paths[@]}")
  fi
  if git cat-file -e "$ref:house/panel.js"; then
    web_paths+=("${house_paths[@]}")
  fi
  git archive "$ref" -- "${web_paths[@]}" | tar -x -C "$preview"
  node scripts/build-ota.mjs "$destination" "$preview" development
fi
