/**
 * Surgically toggles ONLY the N-th Markdown task checkbox outside ``` and ~~~ fenced code blocks.
 * Preserves original line endings (\r\n / \n), YAML, indentation, blank lines, HTML, math, and ~~~ fences byte-for-byte.
 */
export function toggleTaskLineInMarkdown(rawBody: string, targetTaskIdx: number): string | null {
  const parts = String(rawBody || '').split(/(\r?\n)/);
  // parts alternates: [line0, eol0, line1, eol1, ...]
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let seen = 0;
  let changed = false;

  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
      continue;
    }
    if (inFence) continue;

    const m = /^(\s*[-*+]\s+\[)([ xX])(\](?:\s.*|$))/.exec(line);
    if (!m) continue;
    if (seen === targetTaskIdx) {
      const nextMark = m[2] === ' ' ? 'x' : ' ';
      parts[i] = `${m[1]}${nextMark}${m[3]}`;
      changed = true;
      break;
    }
    seen += 1;
  }

  return changed ? parts.join('') : null;
}
