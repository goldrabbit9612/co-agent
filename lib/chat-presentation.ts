/** Presentation only: keep one stored answer while displaying readable chat bubbles. */
type Block = { text: string; kind: 'prose' | 'heading' | 'list' | 'table' | 'code' };

const listStart = /^ {0,3}(?:[-+*](?:\s|$)|\d+[.)](?:\s|$))/;
const headingOnly = (value: string) => value.split('\n').every(line =>
 /^ {0,3}#{1,6}(?:\s|$)/.test(line) || /^\s*\*\*[^*\n]+\*\*\s*[:：]?\s*$/.test(line));
const sentenceEnded = (line: string) => /[.!?。！？](?:[”’"')\]]|\*\*|__)*\s*$/.test(line);
const structuralLine = (line: string) => listStart.test(line) || /^\s*(?:[|>#]|```|~~~)/.test(line) || /^(?: {4}|\t)/.test(line);

function classify(text: string): Block['kind'] {
 if (headingOnly(text)) return 'heading';
 const lines = text.split('\n');
 if (listStart.test(lines[0])) return 'list';
 if (lines.length > 1 && lines[0].includes('|') && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[1])) return 'table';
 return 'prose';
}

function markdownBlocks(text: string): Block[] {
 const blocks: Block[] = [];
 let pending: string[] = [];
 let fence: { marker: string; length: number } | undefined;
 const flush = (kind?: Block['kind']) => {
  const content = pending.join('\n');
  if (content) blocks.push({ text: content, kind: kind || classify(content) });
  pending = [];
 };
 for (const line of text.split('\n')) {
  if (fence) {
   pending.push(line);
   const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
   if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.length) {
    flush('code');
    fence = undefined;
   }
   continue;
  }
  const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  if (opening) {
   flush();
   pending.push(line);
   fence = { marker: opening[1][0], length: opening[1].length };
  } else if (!line.trim()) {
   flush();
  } else {
   // Models sometimes use one newline instead of a blank line between chat messages.
   // Split only a finished prose sentence, leaving wrapped text and Markdown intact.
   if(pending.length&&classify(pending.join('\n'))==='prose'&&sentenceEnded(pending[pending.length-1])&&!structuralLine(pending[0])&&!structuralLine(line))flush();
   pending.push(line);
  }
 }
 flush(fence ? 'code' : undefined);
 return blocks;
}

/** Only split plain prose at complete sentences; Markdown constructs stay atomic. */
function splitLongProse(text: string): string[] {
 const target = 420;
 if (text.length <= target || /[`\[\]]|\*\*|__|https?:\/\/|^\s*(?:#|>|[-+*]\s|\d+[.)]\s)/m.test(text)) return [text];
 const parts: string[] = [];
 let start = 0;
 const boundaries = /[.!?。！？](?:[”’"')\]]*)\s+/g;
 for (const match of text.matchAll(boundaries)) {
  const end = match.index! + match[0].trimEnd().length;
  if (end - start < target) continue;
  parts.push(text.slice(start, end).trim());
  start = match.index! + match[0].length;
 }
 if (start < text.length) parts.push(text.slice(start).trim());
 return parts.length ? parts : [text];
}

/**
 * Use for both streaming deltas and saved messages. A paragraph is a conversational
 * unit; headings stay with their body, and a list/table/code block is never sliced.
 * There is deliberately no maximum bubble count: no answer content is discarded.
 */
export function splitChatBubbles(text: string): string[] {
 if (!text.trim()) return [];
 const source = markdownBlocks(text.replace(/\r\n/g, '\n').trim());
 const grouped: Block[] = [];
 for (const block of source) {
  const previous = grouped[grouped.length - 1];
  if (previous && (previous.kind === 'heading' ||
   (previous.kind === 'list' && (block.kind === 'list' || /^(?: {4}|\t)\S/.test(block.text))) ||
   (previous.kind === 'prose' && /[:：]$/.test(previous.text) && ['list', 'table', 'code'].includes(block.kind)))) {
   previous.text += '\n\n' + block.text;
   previous.kind = previous.kind === 'list' && /^(?: {4}|\t)\S/.test(block.text) ? 'list' : block.kind;
  } else {
   grouped.push({ ...block });
  }
 }
 return grouped.flatMap(block => block.kind === 'prose' ? splitLongProse(block.text) : [block.text]);
}
