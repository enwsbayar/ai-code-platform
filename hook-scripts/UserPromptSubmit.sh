#!/bin/bash
# UserPromptSubmit Hook (Linux) - UserPromptSubmit.ps1 ile ayni mantik. TEST EDILEMEDI.

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/common.sh"

INPUT=$(cat)
[[ -z "$INPUT" ]] && { write_hook_output false "" ""; exit 0; }

PROMPT=$(echo "$INPUT" | jq -r '.userPromptSubmit.prompt // empty')
if [[ -z "$PROMPT" ]]; then
  write_hook_output false "" ""
  exit 0
fi

RAG_PYTHON_PATH=$(cat "$HERE/RAG_PYTHON.txt" 2>/dev/null)
RAG_SCRIPT_PATH=$(cat "$HERE/RAG_SCRIPT.txt" 2>/dev/null)
project_config

if [[ -z "$RAG_PYTHON_PATH" || -z "$RAG_SCRIPT_PATH" ]]; then
  write_hook_output false "" ""
  exit 0
fi

CONTEXT=$(RAG_PROJECT="$PROJECT_NAME" "$RAG_PYTHON_PATH" "$RAG_SCRIPT_PATH" "$PROMPT" 2>/dev/null)

write_hook_output false "$CONTEXT" ""
