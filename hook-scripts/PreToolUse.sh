#!/bin/bash
# PreToolUse Hook (Linux) - PreToolUse.ps1 ile ayni mantik, bkz. orada ki yorumlar.
# Bu makinede TEST EDILEMEDI (bkz. common.sh basligi).

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/common.sh"

INPUT=$(cat)
[[ -z "$INPUT" ]] && { write_hook_output false "" ""; exit 0; }

TOOL_NAME=$(echo "$INPUT" | jq -r '.preToolUse.toolName // empty')
PARAMETERS=$(echo "$INPUT" | jq -c '.preToolUse.parameters // {}')
WORKSPACE_ROOT=$(echo "$INPUT" | jq -r '.workspaceRoots[0] // empty')
[[ -z "$WORKSPACE_ROOT" ]] && WORKSPACE_ROOT="$(pwd)"

if [[ "$TOOL_NAME" != "editor" && "$TOOL_NAME" != "apply_patch" ]]; then
  write_hook_output false "" ""
  exit 0
fi

mapfile -t FILE_PATHS < <(get_written_paths "$TOOL_NAME" "$PARAMETERS")
if [[ ${#FILE_PATHS[@]} -eq 0 ]]; then
  write_hook_output false "" ""
  exit 0
fi

BLOCKED=false
WARNINGS=()

for path in "${FILE_PATHS[@]}"; do
  CHECK=$(invoke_permission_check "$path" "write")
  ALLOWED=$(echo "$CHECK" | jq -r '.allowed // empty' 2>/dev/null)
  if [[ "$ALLOWED" == "false" ]]; then
    BLOCKED=true
    OUTSIDE=$(test_outside_workspace "$path" "$WORKSPACE_ROOT")
    if [[ "$OUTSIDE" == "true" ]]; then
      WARNINGS+=("'$path' dosyasi proje kok dizininin disindadir; yazma yetkin yok.")
    else
      WARNINGS+=("'$path' dosyasina yazma yetkin YOK (rol bazli kural). Bu dosyayi DEGISTIRME. Kullaniciya, degisiklik icin Web Panelinden 'Izin Talebi Olustur' ile yonetici onayi almasi gerektigini soyle.")
    fi
  fi
done

# PreToolUse.ps1'deki ile ayni gerekce: cancel:false iken YALNIZCA
# contextModification modele ulasiyor, errorMessage sessizce dusuyor
# (Cline 4.0.12 bundle'inda dogrulandi). Bu yuzden uyari contextModification'a
# yaziliyor; cancel her zaman false (cancel:true tum gorevi oldururdu).
if [[ "$BLOCKED" == "true" ]]; then
  CTX="GUVENLIK_ENGELI: Asagidaki yazma islemi yetki kontrolunden gecemedi."$'\n'"$(printf "%s\n" "${WARNINGS[@]}")"$'\n'"Bu dosyalari degistirme; kullaniciya neden yapamadigini acikla."
  write_hook_output false "$CTX" ""
  exit 0
fi

write_hook_output false "" ""
