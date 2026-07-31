"""Kod-farkindali (AST/tree-sitter tabanli) chunking.

Her chunk = fonksiyon/metod/class. Import'lar ayri kucuk bir chunk olarak
toplanir. Dil-spesifik sorgu yazmak yerine, tree-sitter grammar'larinda
yaygin olan node tipi isimlerine (ic string eslesmesi) bakan basit ama
cok-dilli calisan bir sezgisel (heuristic) yaklasim kullanilir - bu, "en
basit/dogrudan calisan" yontem tercihiyle uyumludur.

Class'lar hem butun olarak (buyuk baglam) hem de icindeki her metod ayrica
(kucuk/kesin retrieval) indexlenir - parent-child (small-to-big) chunking.
"""

FUNCTION_NODE_HINTS = (
    "function_definition", "function_declaration", "method_definition",
    "function_item", "func_literal", "method_declaration",
)
CLASS_NODE_HINTS = (
    "class_definition", "class_declaration", "class_specifier", "impl_item",
)
IMPORT_NODE_HINTS = (
    "import_statement", "import_from_statement", "import_declaration", "use_declaration",
)


def chunk_code(tree, source_bytes: bytes, max_lines: int) -> list[tuple[str, str, int, int, str]]:
    """(chunk_type, name, start_line, end_line, text) listesi doner."""
    results: list[tuple[str, str, int, int, str]] = []
    import_texts: list[str] = []

    def node_text(node) -> str:
        return source_bytes[node.start_byte:node.end_byte].decode("utf-8", errors="ignore")

    def find_name(node) -> str | None:
        for child in node.children:
            if "identifier" in child.type:
                return node_text(child)
        return None

    def add_chunk(chunk_type: str, name: str, node) -> None:
        text = node_text(node)
        start_line = node.start_point[0] + 1
        end_line = node.end_point[0] + 1
        if end_line - start_line + 1 > max_lines:
            lines = text.splitlines()
            for i in range(0, len(lines), max_lines):
                block_lines = lines[i:i + max_lines]
                results.append((
                    chunk_type, name,
                    start_line + i, start_line + i + len(block_lines) - 1,
                    "\n".join(block_lines),
                ))
        else:
            results.append((chunk_type, name, start_line, end_line, text))

    def walk(node, class_name: str | None) -> None:
        node_type = node.type

        if any(hint in node_type for hint in IMPORT_NODE_HINTS):
            import_texts.append(node_text(node))
            return

        is_class = any(hint in node_type for hint in CLASS_NODE_HINTS)
        is_function = any(hint in node_type for hint in FUNCTION_NODE_HINTS)

        next_class_name = class_name
        if is_class:
            name = find_name(node) or "AnonymousClass"
            add_chunk("class", name, node)
            next_class_name = name
        elif is_function:
            name = find_name(node) or "anonymous"
            full_name = f"{class_name}.{name}" if class_name else name
            add_chunk("method" if class_name else "function", full_name, node)
            next_class_name = None

        for child in node.children:
            walk(child, next_class_name)

    walk(tree.root_node, None)

    if import_texts:
        results.insert(0, ("import", "imports", 1, 1, "\n".join(import_texts)))

    return results
