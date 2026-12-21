import { StateField, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

export interface LivePreviewCallbacks {
  onOpenWikiLink?: (target: string) => void;
}

class CheckboxWidget extends WidgetType {
  readonly checked: boolean;
  readonly pos: number;

  constructor(checked: boolean, pos: number) {
    super();
    this.checked = checked;
    this.pos = pos;
  }

  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.className = 'cm-lp-checkbox';
    input.setAttribute('aria-label', '切换任务状态');
    input.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = view.state.sliceDoc(this.pos, this.pos + 3);
      if (current === '[ ]' || current === '[x]' || current === '[X]') {
        const next = current === '[ ]' ? '[x]' : '[ ]';
        view.dispatch({
          changes: { from: this.pos, to: this.pos + 3, insert: next },
        });
      }
    });
    return input;
  }

  ignoreEvent() {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-bullet';
    span.textContent = '•';
    return span;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-lp-hr';
    return el;
  }
}

class CalloutBadgeWidget extends WidgetType {
  readonly kind: string;
  readonly label: string;

  constructor(kind: string, label: string) {
    super();
    this.kind = kind;
    this.label = label;
  }

  eq(other: CalloutBadgeWidget) {
    return other.kind === this.kind && other.label === this.label;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = `cm-lp-callout-badge cm-lp-callout-${this.kind.toLowerCase()}`;
    span.textContent = this.label ? `${this.kind} · ${this.label}` : this.kind;
    return span;
  }
}

class WikiJumpWidget extends WidgetType {
  readonly target: string;
  readonly onOpen?: (target: string) => void;

  constructor(target: string, onOpen?: (target: string) => void) {
    super();
    this.target = target;
    this.onOpen = onOpen;
  }

  eq(other: WikiJumpWidget) {
    return other.target === this.target;
  }

  toDOM() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-lp-wiki-btn';
    btn.title = `打开笔记：${this.target}`;
    btn.textContent = '↗';
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onOpen?.(this.target);
    });
    return btn;
  }

  ignoreEvent() {
    return true;
  }
}

class ImagePreviewWidget extends WidgetType {
  readonly url: string;
  readonly alt: string;

  constructor(url: string, alt: string) {
    super();
    this.url = url;
    this.alt = alt;
  }

  eq(other: ImagePreviewWidget) {
    return other.url === this.url && other.alt === this.alt;
  }

  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-image-wrap';
    const img = document.createElement('img');
    img.src = this.url;
    img.alt = this.alt;
    img.loading = 'lazy';
    img.className = 'cm-lp-image';
    wrap.appendChild(img);
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

function getActiveLineNumbers(view: EditorView): Set<number> {
  const active = new Set<number>();
  for (const range of view.state.selection.ranges) {
    const startLine = view.state.doc.lineAt(range.from).number;
    const endLine = view.state.doc.lineAt(range.to).number;
    for (let n = startLine; n <= endLine; n++) {
      active.add(n);
    }
  }
  return active;
}

function selectionTouchesRange(view: EditorView, from: number, to: number): boolean {
  for (const range of view.state.selection.ranges) {
    if (range.from <= to && range.to >= from) return true;
  }
  return false;
}

function buildLiveDecorations(view: EditorView, callbacks: LivePreviewCallbacks): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const doc = view.state.doc;
  const activeLines = getActiveLineNumbers(view);

  let inCodeBlock = false;
  let inFrontmatter = false;

  // Scan whole doc line state cleanly so codeblocks / frontmatter stay accurate
  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const line = doc.line(lineNo);
    const text = line.text;
    const trimmed = text.trim();
    const isLineActive = activeLines.has(lineNo);

    // Optional frontmatter detection at line 1
    if (lineNo === 1 && trimmed === '---') {
      inFrontmatter = true;
      decos.push(Decoration.line({ class: 'cm-lp-codeblock-line' }).range(line.from));
      continue;
    }
    if (inFrontmatter) {
      decos.push(Decoration.line({ class: 'cm-lp-codeblock-line' }).range(line.from));
      if (trimmed === '---') inFrontmatter = false;
      continue;
    }

    // Fenced code block toggle
    if (/^\s*```/.test(text)) {
      decos.push(Decoration.line({ class: 'cm-lp-codeblock-line cm-lp-code-fence' }).range(line.from));
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) {
      decos.push(Decoration.line({ class: 'cm-lp-codeblock-line' }).range(line.from));
      continue;
    }

    // Skip lines outside viewport (with margin) for fast rendering on huge docs
    const inView = line.to >= view.viewport.from - 600 && line.from <= view.viewport.to + 600;
    if (!inView) continue;

    // 1. Headings (# .. ####)
    const headingMatch = /^(#{1,4})(\s+)(.+)$/.exec(text);
    if (headingMatch) {
      const level = headingMatch[1].length;
      decos.push(Decoration.line({ class: `cm-lp-h${level}` }).range(line.from));
      if (!isLineActive) {
        const markerEnd = line.from + headingMatch[1].length + headingMatch[2].length;
        decos.push(Decoration.replace({}).range(line.from, markerEnd));
      }
    }

    // 2. Horizontal Rule (--- or ***)
    if (/^(-{3,}|\*{3,})$/.test(trimmed) && !isLineActive) {
      decos.push(Decoration.replace({ widget: new HrWidget() }).range(line.from, line.to));
      continue;
    }

    // 3. Blockquote / Callout (> ...)
    const quoteMatch = /^(>\s*)(.*)$/.exec(text);
    if (quoteMatch) {
      decos.push(Decoration.line({ class: 'cm-lp-quote-line' }).range(line.from));
      if (!isLineActive) {
        const markerEnd = line.from + quoteMatch[1].length;
        const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(
          quoteMatch[2].trim()
        );
        if (calloutMatch) {
          decos.push(
            Decoration.replace({
              widget: new CalloutBadgeWidget(calloutMatch[1].toUpperCase(), calloutMatch[2] || ''),
            }).range(line.from, line.to)
          );
          continue;
        } else {
          decos.push(Decoration.replace({}).range(line.from, markerEnd));
        }
      }
    }

    // 4. Task Checkbox (- [ ] / - [x])
    const taskMatch = /^(\s*)([-*+]\s+)(\[[ xX]\])(\s*.*)$/.exec(text);
    if (taskMatch) {
      const bulletFrom = line.from + taskMatch[1].length;
      const boxFrom = bulletFrom + taskMatch[2].length;
      const boxTo = boxFrom + 3;
      const isChecked = taskMatch[3].toLowerCase() === '[x]';

      if (!selectionTouchesRange(view, bulletFrom, boxTo)) {
        decos.push(
          Decoration.replace({ widget: new CheckboxWidget(isChecked, boxFrom) }).range(
            bulletFrom,
            boxTo
          )
        );
      }
      if (isChecked) {
        decos.push(Decoration.line({ class: 'cm-lp-task-done' }).range(line.from));
      }
    } else {
      // 5. Unordered list bullet (- / *)
      const listMatch = /^(\s*)([-*+])(\s+)(.+)$/.exec(text);
      if (listMatch && !isLineActive) {
        const bulletFrom = line.from + listMatch[1].length;
        const bulletTo = bulletFrom + 1;
        decos.push(Decoration.replace({ widget: new BulletWidget() }).range(bulletFrom, bulletTo));
      }
    }

    // 6. Inline patterns (only hide markers when cursor is NOT touching that token)
    const inlineTokens: Array<{
      regex: RegExp;
      openLen: number;
      closeLen: number;
      cls: string;
    }> = [
      { regex: /\*\*([^*\n]+?)\*\*/g, openLen: 2, closeLen: 2, cls: 'cm-lp-bold' },
      { regex: /(?<!\*)\*([^*\n]+?)\*(?!\*)/g, openLen: 1, closeLen: 1, cls: 'cm-lp-italic' },
      { regex: /~~([^~\n]+?)~~/g, openLen: 2, closeLen: 2, cls: 'cm-lp-strike' },
      { regex: /`([^`\n]+?)`/g, openLen: 1, closeLen: 1, cls: 'cm-lp-inline-code' },
    ];

    for (const rule of inlineTokens) {
      rule.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rule.regex.exec(text)) !== null) {
        const absFrom = line.from + m.index;
        const absTo = absFrom + m[0].length;
        const innerFrom = absFrom + rule.openLen;
        const innerTo = absTo - rule.closeLen;
        decos.push(Decoration.mark({ class: rule.cls }).range(innerFrom, innerTo));
        if (!selectionTouchesRange(view, absFrom, absTo)) {
          decos.push(Decoration.replace({}).range(absFrom, innerFrom));
          decos.push(Decoration.replace({}).range(innerTo, absTo));
        }
      }
    }

    // 7. [[Target]] or [[Target|Alias]] WikiLinks
    const wikiRegex = /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g;
    let wm: RegExpExecArray | null;
    while ((wm = wikiRegex.exec(text)) !== null) {
      const absFrom = line.from + wm.index;
      const absTo = absFrom + wm[0].length;
      const target = wm[1].trim();
      const alias = wm[2]?.trim();

      const labelFrom = alias ? absFrom + 2 + wm[1].length + 1 : absFrom + 2;
      const labelTo = absTo - 2;

      decos.push(Decoration.mark({ class: 'cm-lp-wikilink' }).range(labelFrom, labelTo));
      if (!selectionTouchesRange(view, absFrom, absTo)) {
        decos.push(Decoration.replace({}).range(absFrom, labelFrom));
        decos.push(Decoration.replace({}).range(labelTo, absTo));
        decos.push(
          Decoration.widget({
            widget: new WikiJumpWidget(target, callbacks.onOpenWikiLink),
            side: 1,
          }).range(absTo)
        );
      }
    }

    // 8. Standard Markdown links [label](url) (excluding images ![alt](url))
    const linkRegex = /(?<!!)\[([^\]\n]+?)\]\(([^)\n]+?)\)/g;
    let lm: RegExpExecArray | null;
    while ((lm = linkRegex.exec(text)) !== null) {
      const absFrom = line.from + lm.index;
      const absTo = absFrom + lm[0].length;
      const labelFrom = absFrom + 1;
      const labelTo = labelFrom + lm[1].length;
      decos.push(Decoration.mark({ class: 'cm-lp-link' }).range(labelFrom, labelTo));
      if (!selectionTouchesRange(view, absFrom, absTo)) {
        decos.push(Decoration.replace({}).range(absFrom, labelFrom));
        decos.push(Decoration.replace({}).range(labelTo, absTo));
      }
    }
  }

  return Decoration.set(decos, true);
}

function buildImageBlockDecorations(state: EditorView['state']): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const doc = state.doc;
  let inCode = false;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const line = doc.line(lineNo);
    if (/^\s*```/.test(line.text)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const imgMatch = /!\[([^\]\n]*)\]\(([^)\n]+)\)/.exec(line.text);
    if (imgMatch) {
      const alt = imgMatch[1] || 'image';
      const url = imgMatch[2].trim();
      if (url.startsWith('/api/assets/') || /^https?:\/\//i.test(url)) {
        decos.push(
          Decoration.widget({
            widget: new ImagePreviewWidget(url, alt),
            side: 1,
            block: true,
          }).range(line.to)
        );
      }
    }
  }

  return Decoration.set(decos, true);
}

const imageBlockField = StateField.define<DecorationSet>({
  create(state) {
    return buildImageBlockDecorations(state);
  },
  update(value, tr) {
    if (tr.docChanged) {
      return buildImageBlockDecorations(tr.state);
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildLiveDecorations(view, callbacks);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildLiveDecorations(update.view, callbacks);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );

  return [plugin, imageBlockField];
}
