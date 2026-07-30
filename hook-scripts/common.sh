#!/bin/bash
# Paylasilan yardimci fonksiyonlar - PreToolUse.sh / PostToolUse.sh / UserPromptSubmit.sh
# tarafindan `source` edilir. Linux hedefi icin yazildi, bu makinede (Windows) TEST
# EDILEMEDI - genel amacli Linux userspace yok (bkz. faz2.md "Riskler"). `jq` gerektirir.
#
# provision_workspace() bu dosyayi degistirmeden kopyalar; proje/kullaniciya ozel
# degerler ayni dizindeki PROJECT_NAME.txt / BACKEND_URL.txt / .auth_token'dan okunur.

HOOKS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

project_config() {
  PROJECT_NAME=$(cat "$HOOKS_DIR/PROJECT_NAME.txt")
  BACKEND_URL=$(cat "$HOOKS_DIR/BACKEND_URL.txt")
  AUTH_TOKEN=$(cat "$HOOKS_DIR/.auth_token")
}

write_hook_output() {
  local cancel="$1" context="$2" error="$3"
  jq -n --argjson cancel "$cancel" --arg ctx "$context" --arg err "$error" \
    '{"cancel":$cancel,"contextModification":$ctx,"errorMessage":$err}'
}

# apply_patch icin parameters.input'tan "*** (Add|Update|Delete) File: <path>" satirlarini cikarir.
# editor icin parameters.path'i doner. Legacy apply_patch string-only cagri bicimi kullanilirsa
# VS Code'un kendi toStringRecord() donusumu parameters'i BOS doner - bilinen sinirlama.
get_written_paths() {
  local tool_name="$1" parameters_json="$2"
  if [[ "$tool_name" == "editor" ]]; then
    echo "$parameters_json" | jq -r '.path // empty'
  elif [[ "$tool_name" == "apply_patch" ]]; then
    local patch
    patch=$(echo "$parameters_json" | jq -r '.input // empty')
    [[ -z "$patch" ]] && return
    echo "$patch" | grep -oE '\*\*\* (Add|Update|Delete) File: .+' | sed -E 's/\*\*\* (Add|Update|Delete) File: //'
  fi
}

test_outside_workspace() {
  local file_path="$1" workspace_root="$2"
  local full_path
  full_path=$(realpath -m "$workspace_root/$file_path" 2>/dev/null) || { echo "true"; return; }
  local root_full
  root_full=$(realpath -m "$workspace_root" 2>/dev/null) || { echo "true"; return; }
  case "$full_path" in
    "$root_full"*) echo "false" ;;
    *) echo "true" ;;
  esac
}

invoke_permission_check() {
  local file_path="$1" mode="$2"
  project_config
  curl -sf -m 5 -X POST "$BACKEND_URL/internal/permissions/check" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $AUTH_TOKEN" \
    -d "$(jq -n --arg u "$(whoami)" --arg p "$PROJECT_NAME" --arg f "$file_path" --arg m "$mode" \
      '{os_username:$u, project_name:$p, file_path:$f, mode:$m}')" 2>/dev/null
}

invoke_audit_log() {
  local event_type="$1" tool_name="$2" file_path="$3" result="$4" latency_ms="$5"
  project_config
  curl -sf -m 5 -X POST "$BACKEND_URL/internal/audit" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $AUTH_TOKEN" \
    -d "$(jq -n --arg et "$event_type" --arg tn "$tool_name" --arg fp "$file_path" \
      --arg r "$result" --argjson l "${latency_ms:-0}" --arg pn "$PROJECT_NAME" \
      '{event_type:$et, tool_name:$tn, file_path:$fp, result:$r, latency_ms:$l, project_name:$pn}')" \
    >/dev/null 2>&1
}
