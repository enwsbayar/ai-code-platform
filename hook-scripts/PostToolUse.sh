#!/bin/bash
# PostToolUse Hook (Linux) - PostToolUse.ps1 ile ayni mantik. TEST EDILEMEDI.

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/common.sh"

INPUT=$(cat)
[[ -z "$INPUT" ]] && { write_hook_output false "" ""; exit 0; }

TOOL_NAME=$(echo "$INPUT" | jq -r '.postToolUse.toolName // empty')
PARAMETERS=$(echo "$INPUT" | jq -c '.postToolUse.parameters // {}')
SUCCESS=$(echo "$INPUT" | jq -r '.postToolUse.success // false')
DURATION=$(echo "$INPUT" | jq -r '.postToolUse.executionTimeMs // 0')

if [[ "$TOOL_NAME" != "editor" && "$TOOL_NAME" != "apply_patch" ]]; then
  write_hook_output false "" ""
  exit 0
fi

RESULT="ok"
[[ "$SUCCESS" == "false" ]] && RESULT="error"

mapfile -t FILE_PATHS < <(get_written_paths "$TOOL_NAME" "$PARAMETERS")
if [[ ${#FILE_PATHS[@]} -eq 0 ]]; then
  invoke_audit_log "file_write" "$TOOL_NAME" "" "$RESULT" "$DURATION"
else
  for path in "${FILE_PATHS[@]}"; do
    invoke_audit_log "file_write" "$TOOL_NAME" "$path" "$RESULT" "$DURATION"
  done
fi

write_hook_output false "" ""
