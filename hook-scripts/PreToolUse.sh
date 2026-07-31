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
    OUTSIDE=$(test_outside_workspace "$path" "$WORKSPACE_ROOT")
    if [[ "$OUTSIDE" == "true" ]]; then
      BLOCKED=true
      WARNINGS+=("ENGELLENDI: '$path' proje kokunun disinda, yazma reddedildi.")
    else
      WARNINGS+=("UYARI: '$path' icin yazma izniniz yok (rol bazli kural). OS izinleri bu denemeyi ayrica reddedebilir.")
    fi
  fi
done

JOINED=$(printf "%s\n" "${WARNINGS[@]}")
write_hook_output "$BLOCKED" "" "$JOINED"
