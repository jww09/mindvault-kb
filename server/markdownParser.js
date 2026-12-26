import matter from 'gray-matter';

/**
 * Strip fenced code blocks and inline code so tags/wikilinks inside code samples are ignored.
 */
export function stripCodeForExtraction(markdown) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/`[^`\n]+`/g, ' ');
}

/**
 * Extract [[Target]] and [[Target|Alias]] wikilinks along with context snippets.
 */
export function extractWikiLinks(content) {
  const cleaned = stripCodeForExtraction(content);
  const lines = cleaned.split(/\r?\n/);
  const links = [];
  const pattern = /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(line)) !== null) {
      const target = match[1].trim();
      const alias = match[2] ? match[2].trim() : null;
      if (!target) continue;
      links.push({
        raw: match[0],
        target,
        alias,
        line: lineIdx + 1,
        snippet: line.trim().slice(0, 180),
      });
    }
  }
  return links;
}

/**
 * Extract inline #tags while ignoring Markdown headings (# Title) and hex colors (#fff).
 */
export function extractInlineTags(content) {
  const cleaned = stripCodeForExtraction(content);
  const tags = new Set();
  // Match #tag preceded by start-of-line, whitespace, or CJK/opening punctuation
  const regex = /(?:^|[\s(（【\[。，、；：！？「『])#([\p{L}\p{N}_\-/]*[\p{L}\p{N}_\-])/gu;
  let match;
  while ((match = regex.exec(cleaned)) !== null) {
    const candidate = match[1].trim();
    // Skip pure numbers or hex color strings
    if (/^[0-9]+$/.test(candidate)) continue;
    if (/^[0-9a-fA-F]{3,8}$/.test(candidate)) continue;
    tags.add(candidate);
  }
  return Array.from(tags);
}

/**
 * Extract markdown headings for Table of Contents.
 */
export function extractHeadings(content) {
  const lines = String(content || '').split(/\r?\n/);
  const headings = [];
  let inCodeBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (match) {
      const text = match[2].replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1');
      headings.push({
        level: match[1].length,
        text,
        line: i + 1,
        slug: slugifyHeading(text),
      });
    }
  }
  return headings;
}

export function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

/**
 * Extract checklist progress (- [ ] and - [x]) in note body.
 */
export function extractTaskStats(content) {
  const cleaned = stripCodeForExtraction(content);
  const totalMatches = cleaned.match(/^\s*[-*+]\s+\[[ xX]\]/gm) || [];
  const doneMatches = cleaned.match(/^\s*[-*+]\s+\[[xX]\]/gm) || [];
  return {
    total: totalMatches.length,
    done: doneMatches.length,
  };
}

/**
 * Produce clean plain-text excerpt for UI previews (without raw fence noise).
 */
export function toPlainText(markdown) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/^>\s*(\[![A-Z]+\]\s*)?/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produce full searchable text preserving ALL fenced code blocks, terminal commands,
 * comments, file paths, IP addresses, tables, and inline code literals.
 */
export function toSearchableText(markdown) {
  return String(markdown || '')
    .replace(/\r\n/g, '\n')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1 ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 $2')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$1 $2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1');
}

const TEMPLATE_PLACEHOLDER_PATTERNS = [
  /粘贴关键错误日志或复现条件/,
  /记录最终验证有效的命令或代码/,
  /粘贴可复用的排查命令或修复模板/,
  /此处填写/,
  /待补充/,
];

export function isTemplatePlaceholderText(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  if (s.length < 24 && TEMPLATE_PLACEHOLDER_PATTERNS.some((rx) => rx.test(s))) return true;
  const hitCount = TEMPLATE_PLACEHOLDER_PATTERNS.filter((rx) => rx.test(s)).length;
  return hitCount >= 2;
}

/**
 * Parse a raw markdown file string into normalized metadata and body.
 */
export function parseNoteDocument(rawContent, fallbackTitle = '未命名笔记') {
  let parsed;
  try {
    parsed = matter(rawContent || '');
  } catch {
    parsed = { data: {}, content: rawContent || '' };
  }

  const data = parsed.data && typeof parsed.data === 'object' ? { ...parsed.data } : {};
  const body = parsed.content || '';
  const headings = extractHeadings(body);

  let title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '';
  if (!title && headings.length > 0 && headings[0].level === 1) {
    title = headings[0].text;
  }
  if (!title) {
    title = fallbackTitle;
  }

  const fmTags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean)
    : typeof data.tags === 'string'
      ? data.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
  const inlineTags = extractInlineTags(body);
  const tags = Array.from(new Set([...fmTags, ...inlineTags]));

  const links = extractWikiLinks(body);
  const plainText = toPlainText(body);
  const searchText = toSearchableText(body);
  const cleanExcerpt = isTemplatePlaceholderText(plainText) ? '' : plainText.slice(0, 160);
  const taskStats = extractTaskStats(body);
  const charCount = body.replace(/\s+/g, '').length;

  const validPriorities = new Set(['P0', 'P1', 'P2', 'P3']);
  const validSeverities = new Set(['S0', 'S1', 'S2', 'S3']);
  const validIssueStatuses = new Set(['open', 'investigating', 'verifying', 'resolved', 'archived']);
  const validSkillLevels = new Set(['kenbun', 'buso', 'haoshoku']);
  const validVerified = new Set(['unverified', 'offline', 'hardware', 'outdated', 'invalid']);

  const rawPriority = typeof data.priority === 'string' ? data.priority.trim().toUpperCase() : '';
  const rawSeverity = typeof data.severity === 'string' ? data.severity.trim().toUpperCase() : '';
  const rawIssueStatus = typeof data.issueStatus === 'string' ? data.issueStatus.trim().toLowerCase() : '';
  const rawSkillLevel = typeof data.skillLevel === 'string' ? data.skillLevel.trim().toLowerCase() : '';
  const rawVerified = typeof data.verifiedStatus === 'string' ? data.verifiedStatus.trim().toLowerCase() : '';

  const explicitType = typeof data.type === 'string' && data.type.trim() ? data.type.trim() : null;
  const status = typeof data.status === 'string' && data.status.trim() ? data.status.trim() : 'seed';
  const archived = Boolean(data.archived === true || status === 'archived');

  return {
    title,
    frontmatter: data,
    body,
    rawContent: rawContent || '',
    tags,
    fmTags,
    links,
    headings,
    excerpt: cleanExcerpt,
    plainText,
    searchText,
    hasPlaceholder: isTemplatePlaceholderText(plainText),
    taskStats,
    charCount,
    type: explicitType || 'note',
    hasExplicitType: Boolean(explicitType && explicitType !== 'note'),
    status,
    archived,
    pinned: Boolean(data.pinned),
    created: data.created ? String(data.created) : null,
    updated: data.updated ? String(data.updated) : null,
    priority: validPriorities.has(rawPriority) ? rawPriority : null,
    severity: validSeverities.has(rawSeverity) ? rawSeverity : null,
    project: typeof data.project === 'string' && data.project.trim() ? data.project.trim() : null,
    issueStatus: validIssueStatuses.has(rawIssueStatus) ? rawIssueStatus : null,
    skillLevel: validSkillLevels.has(rawSkillLevel) ? rawSkillLevel : null,
    due: data.due ? String(data.due).slice(0, 10) : null,
    outcome: typeof data.outcome === 'string' && data.outcome.trim() ? data.outcome.trim() : null,
    device: typeof data.device === 'string' && data.device.trim() ? data.device.trim() : null,
    env: typeof data.env === 'string' && data.env.trim() ? data.env.trim() : null,
    nextAction: typeof data.nextAction === 'string' && data.nextAction.trim() ? data.nextAction.trim() : null,
    blocked: Boolean(data.blocked),
    blockedReason:
      typeof data.blockedReason === 'string' && data.blockedReason.trim()
        ? data.blockedReason.trim()
        : null,
    verifiedStatus: validVerified.has(rawVerified) ? rawVerified : null,
    verifiedAt: data.verifiedAt ? String(data.verifiedAt).slice(0, 10) : null,
    sourceIssue: typeof data.sourceIssue === 'string' && data.sourceIssue.trim() ? data.sourceIssue.trim() : null,
  };
}

/**
 * Serialize frontmatter and body cleanly using gray-matter, updating `updated` timestamp.
 */
export function serializeNoteDocument(frontmatter, body) {
  const cleanFm = { ...(frontmatter || {}) };
  for (const key of Object.keys(cleanFm)) {
    if (cleanFm[key] === undefined) delete cleanFm[key];
  }
  return matter.stringify(body ?? '', cleanFm);
}

const YAML_RESERVED_RE = /^(?:true|false|null|yes|no|on|off|~)$/i;

function formatYamlScalar(val) {
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const s = String(val);
  if (s === '') return '""';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (YAML_RESERVED_RE.test(s)) return JSON.stringify(s);
  if (/^[a-zA-Z0-9._\-\u4e00-\u9fff/]+$/.test(s)) return s;
  return JSON.stringify(s);
}

function splitInlineYamlComment(valueText) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < valueText.length; i += 1) {
    const ch = valueText[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && valueText[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble && i > 0 && /\s/.test(valueText[i - 1])) {
      // Include whitespace immediately before `#` so original alignment/comment stays verbatim
      let start = i;
      while (start > 0 && /[ \t]/.test(valueText[start - 1])) start -= 1;
      return { value: valueText.slice(0, start), comment: valueText.slice(start) };
    }
  }
  return { value: valueText, comment: '' };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Surgically patch top-level YAML frontmatter keys while preserving comments,
 * bare date literals (e.g. `due: 2026-12-31`), untouched keys, and CRLF/LF line endings.
 * Falls back to full serializeNoteDocument only when encountering complex nested objects or block scalars.
 */
export function patchFrontmatterText(rawContent, patchEntries = {}) {
  const entries = Object.entries(patchEntries).filter(([, v]) => v !== undefined);
  const raw = String(rawContent ?? '');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';

  // Parse frontmatter strictly line-by-line so an empty `---\n---` header NEVER crosses into body `---` rules!
  let headerOpen = '';
  let headerEol = eol;
  let fmText = '';
  let closingPrefix = '';
  let closingFence = '';
  let restBody = raw;
  let hasFrontmatter = false;

  const openLineMatch = raw.match(/^---(\r?\n)/);
  if (openLineMatch) {
    headerOpen = openLineMatch[0];
    headerEol = openLineMatch[1];
    let pos = headerOpen.length;
    let firstLine = true;
    while (pos <= raw.length) {
      const nlIdx = raw.indexOf('\n', pos);
      const lineEnd = nlIdx === -1 ? raw.length : nlIdx + 1;
      const lineRaw = raw.slice(pos, lineEnd);
      const lineNoEol = lineRaw.replace(/\r?\n$/, '');
      const lineEol = lineRaw.slice(lineNoEol.length);
      if (/^---[ \t]*$/.test(lineNoEol)) {
        hasFrontmatter = true;
        if (firstLine) {
          // Immediately closed empty header (`---\n---`)
          fmText = '';
          closingPrefix = '';
        } else {
          // Previous line ended before pos; keep its EOL inside closingPrefix
          const prevContent = raw.slice(headerOpen.length, pos);
          const prevEolMatch = prevContent.match(/(\r?\n)$/);
          closingPrefix = prevEolMatch ? prevEolMatch[1] : headerEol;
          fmText = prevEolMatch ? prevContent.slice(0, -closingPrefix.length) : prevContent;
        }
        closingFence = `${lineNoEol}${lineEol}`;
        restBody = raw.slice(lineEnd);
        break;
      }
      if (nlIdx === -1) break;
      pos = lineEnd;
      firstLine = false;
    }
  }

  if (!hasFrontmatter) {
    const parsed = matter(raw);
    const nextFm = { ...(parsed.data || {}) };
    for (const [k, v] of entries) {
      if (v === null) delete nextFm[k];
      else nextFm[k] = v;
    }
    const serialized = serializeNoteDocument(nextFm, parsed.content);
    return eol === '\r\n' ? serialized.replace(/\r?\n/g, '\r\n') : serialized;
  }

  // Check if any patched value requires complex YAML serialization
  const needsFallback = entries.some(
    ([, v]) =>
      v !== null &&
      typeof v === 'object' &&
      !(Array.isArray(v) && v.every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item)))
  );

  if (needsFallback) {
    const parsed = matter(raw);
    const nextFm = { ...(parsed.data || {}) };
    for (const [k, v] of entries) {
      if (v === null) delete nextFm[k];
      else nextFm[k] = v;
    }
    const serialized = serializeNoteDocument(nextFm, parsed.content);
    return headerEol === '\r\n' ? serialized.replace(/\r?\n/g, '\r\n') : serialized;
  }

  const lines = fmText ? fmText.split(/\r?\n/) : [];

  for (const [key, val] of entries) {
    // Match unquoted, double-quoted, or single-quoted top-level YAML keys semantically!
    const ek = escapeRegExp(key);
    const keyRe = new RegExp(`^((?:"${ek}"|'${ek}'|${ek})):(?:[ \\t]+(.*)|[ \\t]*)$`);
    const matchIndices = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (keyRe.test(lines[i])) {
        matchIndices.push(i);
      }
    }
    if (matchIndices.length > 1) {
      const dupErr = new Error(`YAML 头部存在重复字段「${key}」（含引号等价键），为避免误改已保持原文`);
      dupErr.status = 409;
      dupErr.conflict = true;
      dupErr.errorCode = 'yaml_duplicate_key';
      throw dupErr;
    }
    const foundIdx = matchIndices.length === 1 ? matchIndices[0] : -1;

    if (foundIdx !== -1) {
      const m = lines[foundIdx].match(keyRe);
      const rawKeyToken = m[1]; // Preserve original quoting style (e.g. `"pinned"` or `'pinned'` or `pinned`)
      const existingValPart = m[2] || '';
      const trimmedVal = existingValPart.trim();
      // If existing value is a block scalar (| or >), fall back safely
      if (/^[|>][+-]?\d*$/.test(trimmedVal)) {
        const parsed = matter(raw);
        const nextFm = { ...(parsed.data || {}) };
        for (const [k, v] of entries) {
          if (v === null) delete nextFm[k];
          else nextFm[k] = v;
        }
        const serialized = serializeNoteDocument(nextFm, parsed.content);
        return headerEol === '\r\n' ? serialized.replace(/\r?\n/g, '\r\n') : serialized;
      }
      // Count indented continuation lines belonging to this key (e.g. YAML block arrays)
      let contEnd = foundIdx + 1;
      while (contEnd < lines.length && /^[ \t]+\S/.test(lines[contEnd])) {
        contEnd += 1;
      }
      const { comment } = splitInlineYamlComment(existingValPart);
      if (val === null) {
        lines.splice(foundIdx, contEnd - foundIdx);
      } else if (Array.isArray(val)) {
        if (val.length === 0) {
          lines.splice(foundIdx, contEnd - foundIdx, `${rawKeyToken}: []${comment}`);
        } else {
          const replacement = [`${rawKeyToken}:${comment}`, ...val.map((item) => `  - ${formatYamlScalar(item)}`)];
          lines.splice(foundIdx, contEnd - foundIdx, ...replacement);
        }
      } else {
        lines.splice(foundIdx, contEnd - foundIdx, `${rawKeyToken}: ${formatYamlScalar(val)}${comment}`);
      }
    } else if (val !== null) {
      if (Array.isArray(val)) {
        if (val.length === 0) {
          lines.push(`${key}: []`);
        } else {
          lines.push(`${key}:`, ...val.map((item) => `  - ${formatYamlScalar(item)}`));
        }
      } else {
        lines.push(`${key}: ${formatYamlScalar(val)}`);
      }
    }
  }

  if (lines.length === 0) {
    return `---${headerEol}---${closingFence.slice(3)}${restBody}`;
  }
  const nextFmBody = lines.join(headerEol);
  return `${headerOpen}${nextFmBody}${closingPrefix || headerEol}${closingFence}${restBody}`;
}

/**
 * Tokenize Chinese and English query text into searchable terms.
 */
export function tokenizeQuery(query) {
  const raw = String(query || '').trim().toLowerCase();
  if (!raw) return [];
  const terms = new Set();
  for (const token of raw.split(/\s+/)) {
    if (!token) continue;
    terms.add(token);
    // For CJK phrases, also include 2-char bigrams for better partial Chinese matching
    if (/[\u4e00-\u9fff]{3,}/.test(token)) {
      for (let i = 0; i < token.length - 1; i++) {
        terms.add(token.slice(i, i + 2));
      }
    }
  }
  return Array.from(terms);
}
