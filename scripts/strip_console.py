#!/usr/bin/env python3
"""Strip all console.* calls from a TS/JS file, including multi-line ones.

Finds `console.<method>(` tokens and deletes through the balanced closing paren
plus optional semicolon. If the call sits alone on a line, also removes the
line's leading whitespace and trailing newline.
"""
import sys
import re

CALL_RE = re.compile(r'console\.\w+\(')

def find_end(src: str, start: int) -> int:
    """Given position of the `(` after `console.xxx`, return index just past the `)`."""
    depth = 1
    j = start
    n = len(src)
    while j < n and depth > 0:
        c = src[j]
        if c in ("'", '"'):
            quote = c
            j += 1
            while j < n:
                if src[j] == '\\':
                    j += 2
                    continue
                if src[j] == quote:
                    j += 1
                    break
                j += 1
            continue
        if c == '`':
            j += 1
            while j < n:
                if src[j] == '\\':
                    j += 2
                    continue
                if src[j] == '`':
                    j += 1
                    break
                if src[j] == '$' and j + 1 < n and src[j+1] == '{':
                    j += 2
                    bdepth = 1
                    while j < n and bdepth > 0:
                        if src[j] == '{':
                            bdepth += 1
                        elif src[j] == '}':
                            bdepth -= 1
                        j += 1
                    continue
                j += 1
            continue
        if c == '/' and j + 1 < n and src[j+1] == '/':
            while j < n and src[j] != '\n':
                j += 1
            continue
        if c == '/' and j + 1 < n and src[j+1] == '*':
            j += 2
            while j + 1 < n and not (src[j] == '*' and src[j+1] == '/'):
                j += 1
            j += 2
            continue
        if c == '(':
            depth += 1
        elif c == ')':
            depth -= 1
        j += 1
    return j


def strip(src: str) -> str:
    edits = []  # list of (start, end) byte ranges to remove from src
    for m in CALL_RE.finditer(src):
        call_start = m.start()
        paren_after = m.end()  # index of first char inside (
        end = find_end(src, paren_after)  # just past )
        # optional ;
        if end < len(src) and src[end] == ';':
            end += 1
        # Check if call is alone on its line (only whitespace before on this line)
        line_start = src.rfind('\n', 0, call_start) + 1
        prefix = src[line_start:call_start]
        if prefix.strip() == '':
            # extend start back to line_start
            del_start = line_start
            # consume trailing whitespace through end of line
            del_end = end
            while del_end < len(src) and src[del_end] in ' \t':
                del_end += 1
            if del_end < len(src) and src[del_end] == '\n':
                del_end += 1
        else:
            del_start = call_start
            del_end = end
        edits.append((del_start, del_end))
    # Apply edits in reverse order so indices stay valid
    edits.sort(reverse=True)
    result = src
    for s, e in edits:
        result = result[:s] + result[e:]
    return result


def main():
    if len(sys.argv) != 2:
        print('usage: strip_console.py <file>', file=sys.stderr)
        sys.exit(1)
    path = sys.argv[1]
    with open(path, 'r', encoding='utf-8') as f:
        src = f.read()
    new = strip(src)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(new)
    removed = src.count('console.') - new.count('console.')
    print(f'Removed {removed} console.* calls')


if __name__ == '__main__':
    main()
