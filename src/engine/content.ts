import { marked } from 'marked';
import type { Block, ParsedContent, QaPair } from './types.js';

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/gu;

/** Unicode-aware. CJK text has no spaces, so there each character counts as one word. */
export function countWords(text: string): number {
	const cjk = text.match(CJK)?.length ?? 0;
	return cjk + (text.replace(CJK, ' ').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0);
}

interface EditorJsBlock {
	type: string;
	data?: Record<string, unknown>;
}

/** Editor.js output (the Directus "Block Editor" interface) to HTML. */
function editorJsToHtml(blocks: EditorJsBlock[]): string {
	const list = (items: unknown): string =>
		Array.isArray(items)
			? items
					.map((i) => {
						if (typeof i === 'string') return `<li>${i}</li>`;
						const o = (i ?? {}) as Record<string, unknown>;
						const nested = Array.isArray(o.items) && o.items.length ? `<ul>${list(o.items)}</ul>` : '';
						return `<li>${String(o.content ?? o.text ?? '')}${nested}</li>`;
					})
					.join('')
			: '';
	const attr = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');

	return blocks
		.map(({ type, data = {} }) => {
			switch (type) {
				case 'header': {
					const level = Math.min(6, Math.max(1, Number(data.level) || 2));
					return `<h${level}>${String(data.text ?? '')}</h${level}>`;
				}
				case 'nestedlist':
				case 'checklist':
				case 'list':
					return `<ul>${list(data.items)}</ul>`;
				case 'table':
					return `<table>${(Array.isArray(data.content) ? data.content : [])
						.map((r) => `<tr>${(Array.isArray(r) ? r : []).map((c) => `<td>${String(c)}</td>`).join('')}</tr>`)
						.join('')}</table>`;
				case 'image':
					return `<img alt="${attr(data.caption)}">`;
				case 'quote':
				case 'paragraph':
					return `<p>${String(data.text ?? '')}</p>`;
				default:
					return '';
			}
		})
		.join('\n');
}

const LOOKS_LIKE_HTML = /<(p|h[1-6]|div|ul|ol|table|section|article|img|br|blockquote|figure|strong|em|a|span)\b[^>]*>/i;

/** Accepts whatever a Directus content field may hold and returns HTML. */
export function toHtml(value: unknown): string {
	if (!value) return '';
	if (typeof value === 'object') {
		const blocks = (value as { blocks?: unknown }).blocks;
		return Array.isArray(blocks) ? editorJsToHtml(blocks as EditorJsBlock[]) : '';
	}
	if (typeof value !== 'string') return '';
	const text = value.trim();
	if (text.startsWith('{')) {
		try {
			return toHtml(JSON.parse(text));
		} catch {
			// Not JSON after all: treat as text below.
		}
	}
	const firstLine = text.split('\n', 1)[0] ?? '';
	const markdownFirst = /^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s)/.test(firstLine) || /^#{1,6}\s/m.test(text);
	return LOOKS_LIKE_HTML.test(text) && !markdownFirst ? text : marked.parse(text, { async: false });
}

/** Turns HTML into a body element. Browsers have DOMParser, which never runs scripts or loads images. A server sets its own. */
let parseHtml = (html: string): Element => new DOMParser().parseFromString(html, 'text/html').body;
export const setHtmlParser = (parser: (html: string) => Element) => void (parseHtml = parser);

/** Parse content fields into a flat, ordered list of blocks. */
export function parseContent(values: unknown[]): ParsedContent {
	const blocks: Block[] = [];
	const links: string[] = [];
	const texts: string[] = [];

	for (const value of values) {
		const html = toHtml(value);
		if (!html) continue;
		const body = parseHtml(html);
		body.querySelectorAll('script,style,template,noscript').forEach((n) => n.remove());
		body.querySelectorAll('a[href]').forEach((a) => links.push(a.getAttribute('href') ?? ''));

		let loose = '';
		const flush = () => {
			const text = clean(loose);
			loose = '';
			if (text) {
				blocks.push({ type: 'paragraph', text });
				texts.push(text);
			}
		};
		const images = (el: Element) => el.querySelectorAll('img').forEach((i) => blocks.push({ type: 'image', alt: i.getAttribute('alt') }));

		const walk = (parent: Element) => {
			for (const node of Array.from(parent.childNodes)) {
				if (node.nodeType === 3) {
					loose += node.textContent ?? '';
					continue;
				}
				if (node.nodeType !== 1) continue;
				const el = node as Element;
				const tag = el.tagName.toLowerCase();
				const text = clean(el.textContent);

				if (/^h[1-6]$/.test(tag)) {
					flush();
					if (text) {
						blocks.push({ type: 'heading', level: Number(tag[1]), text });
						texts.push(text);
					}
					images(el);
				} else if (tag === 'p') {
					flush();
					if (text) {
						blocks.push({ type: 'paragraph', text });
						texts.push(text);
					}
					images(el);
				} else if (tag === 'ul' || tag === 'ol') {
					flush();
					const items = Array.from(el.querySelectorAll('li')).map((li) => clean(li.textContent)).filter(Boolean);
					if (items.length) {
						blocks.push({ type: 'list', items, text: items.join(', ') });
						texts.push(items.join(' '));
					}
					images(el);
				} else if (tag === 'table') {
					flush();
					const rows = Array.from(el.querySelectorAll('tr')).map((r) => Array.from(r.querySelectorAll('td,th')).map((c) => clean(c.textContent)));
					const cells = rows.flat().join(' ');
					blocks.push({ type: 'table', rows, text: cells });
					texts.push(cells);
					images(el);
				} else if (tag === 'img') {
					flush();
					blocks.push({ type: 'image', alt: el.getAttribute('alt') });
				} else if (tag === 'br') {
					loose += ' ';
				} else if (/^(a|abbr|b|cite|code|em|i|mark|s|small|span|strong|sub|sup|u)$/.test(tag) && !el.querySelector('img')) {
					loose += el.textContent ?? '';
				} else {
					flush();
					walk(el);
					flush();
				}
			}
		};
		walk(body);
		flush();
	}
	return { blocks, links, words: countWords(texts.join(' ')) };
}

const QUESTION_START = /^(what|how|why|when|where|who|which|can|is|are|do|does|did|will|should|could|would|has|have)\b/i;

/** Ends in a question mark (including CJK and Arabic forms), or opens like an English question. */
export function isQuestion(text: string): boolean {
	return /[?？؟]$/u.test(text.trim()) || QUESTION_START.test(text.trim());
}

/**
 * Question headings followed by their answer. Only headings that end in a real
 * question mark count, because these pairs are published as FAQPage schema and
 * "How we work" is not a question anybody asked.
 */
export function extractFaq(blocks: Block[]): QaPair[] {
	const pairs: QaPair[] = [];
	for (let i = 0; i < blocks.length; i++) {
		const heading = blocks[i];
		if (heading?.type !== 'heading' || heading.level < 2 || !/[?？؟]$/u.test(heading.text)) continue;
		const answer: string[] = [];
		for (let j = i + 1; j < blocks.length; j++) {
			const next = blocks[j]!;
			if (next.type === 'heading') break;
			if (next.type === 'paragraph' || next.type === 'list') answer.push(next.text);
		}
		const text = answer.join(' ');
		if (text.length >= 20) pairs.push({ question: heading.text, answer: text });
	}
	return pairs;
}

/** Blocks as Markdown, for llms-full.txt. */
export function toMarkdown(blocks: Block[]): string {
	return blocks
		.map((b) => {
			switch (b.type) {
				case 'heading':
					return `${'#'.repeat(Math.max(2, b.level))} ${b.text}`;
				case 'paragraph':
					return b.text;
				case 'list':
					return b.items.map((i) => `- ${i}`).join('\n');
				case 'table':
					return b.rows.map((r) => r.join(' | ')).join('\n');
				case 'image':
					return '';
			}
		})
		.filter(Boolean)
		.join('\n\n');
}
