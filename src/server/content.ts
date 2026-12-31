import { countWords, parseContent } from '../engine/content.js';
import type { Block, ParsedContent } from '../engine/types.js';
import type { Attribute, Item, Models } from '../types.js';
import { useServerParser } from './html.js';

useServerParser();

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
export const isObject = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v);
const objects = (v: unknown): Item[] => [v].flat().filter(isObject);

/** Settings of a block rather than its words. */
const SKIP = /^(id|documentId|slug|icon|color|variant|type|layout|style|alignment|target|width|height|background|theme|email|phone|anchor|className|locale)$|(_id|Id|Color|Style)$/;
const HEADING = /^(title|headline|heading|question)$/i;
const PROSE = /content|text|body|answer|description|copy|quote|intro|summary|paragraph/i;
const LINK = /^(url|href|link)$|url$/i;
const MAX_DEPTH = 6;

export interface ContentContext {
	models: Models;
	/** Content types that are pages themselves. A link to one is an internal link, not part of this page's text. */
	pages: string[];
	/** The documents in a relation that count for this version of the page. */
	related: (attribute: Attribute, value: unknown) => Item[];
	/** Called with every content type whose text is used. When it returns false, that text is left out. */
	uses: (uid: string) => boolean;
}

interface Out {
	blocks: Block[];
	links: string[];
	texts: string[];
}

const newOut = (): Out => ({ blocks: [], links: [], texts: [] });

const add = (out: Out, block: Block) => {
	if (block.type !== 'image' && !block.text) return;
	out.blocks.push(block);
	if (block.type !== 'image') out.texts.push(block.type === 'list' ? block.items.join(' ') : block.text);
};

/** HTML, Markdown, or plain text. */
function addText(out: Out, value: unknown) {
	const parsed = parseContent([value]);
	parsed.blocks.forEach((b) => add(out, b));
	out.links.push(...parsed.links);
}

// ---- Strapi's Blocks editor ----

const children = (node: Item): Item[] => (Array.isArray(node.children) ? node.children.filter(isObject) : []);

/** Text of a node and everything inside it. Links are collected on the way. */
function inlineText(node: Item, out: Out): string {
	if (typeof node.text === 'string') return node.text;
	if (node.type === 'link' && typeof node.url === 'string') out.links.push(node.url);
	return children(node).map((c) => inlineText(c, out)).join('');
}

const listItems = (node: Item, out: Out): string[] =>
	children(node).flatMap((item) => {
		// A nested list sits next to the items, not inside one.
		if (item.type === 'list') return listItems(item, out);
		const text = clean(inlineText(item, out));
		return text ? [text] : [];
	});

const isBlocks = (value: unknown): value is Item[] => Array.isArray(value) && value.some((n) => isObject(n) && Array.isArray(n.children));

function addBlocks(out: Out, nodes: Item[]) {
	for (const node of nodes) {
		if (node.type === 'heading') add(out, { type: 'heading', level: Math.min(6, Math.max(1, Number(node.level) || 2)), text: clean(inlineText(node, out)) });
		else if (node.type === 'list') {
			const items = listItems(node, out);
			add(out, { type: 'list', items, text: items.join(', ') });
		} else if (node.type === 'image') addImage(out, node.image);
		else add(out, { type: 'paragraph', text: clean(inlineText(node, out)) });
	}
}

// ---- Fields, components and dynamic zones ----

function addImage(out: Out, file: unknown) {
	if (!isObject(file) || (typeof file.mime === 'string' && !file.mime.startsWith('image/'))) return;
	add(out, { type: 'image', alt: typeof file.alternativeText === 'string' && file.alternativeText.trim() ? file.alternativeText : null });
}

/** The fields of a component or related document. Titles come first, because the rest belongs to them. */
function walkFields(item: Item, uid: string, level: number, depth: number, ctx: ContentContext, out: Out) {
	if (depth > MAX_DEPTH) return;
	const fields = Object.entries(ctx.models(uid)?.attributes ?? {});
	const isTitle = ([name, a]: [string, Attribute]) => (a.type === 'string' || a.type === 'text') && HEADING.test(name);
	for (const [name, attribute] of [...fields.filter(isTitle), ...fields.filter((f) => !isTitle(f))]) walkField(name, attribute, item[name], level, depth, ctx, out);
}

function walkField(name: string, attribute: Attribute, value: unknown, level: number, depth: number, ctx: ContentContext, out: Out) {
	if (value === null || value === undefined || (depth > 0 && SKIP.test(name))) return;
	const deeper = Math.min(6, level + 1);
	switch (attribute.type) {
		case 'string':
		case 'text':
			if (typeof value !== 'string') return;
			if (HEADING.test(name)) return add(out, { type: 'heading', level, text: clean(value) });
			if (LINK.test(name)) return void out.links.push(value);
			return attribute.type === 'text' || PROSE.test(name) ? addText(out, value) : undefined;
		case 'richtext':
			return addText(out, value);
		case 'blocks':
			return isBlocks(value) ? addBlocks(out, value) : undefined;
		case 'media':
			return objects(value).forEach((file) => addImage(out, file));
		case 'component': {
			const uid = attribute.component ?? '';
			const own = Object.entries(ctx.models(uid)?.attributes ?? {});
			const only = own.length === 1 ? own[0] : undefined;
			// Rows of one short text each, such as features, are a list.
			if (attribute.repeatable && only?.[1].type === 'string' && !HEADING.test(only[0])) {
				const items = objects(value).map((r) => clean(String(r[only[0]] ?? ''))).filter(Boolean);
				return add(out, { type: 'list', items, text: items.join(', ') });
			}
			// The rows of a mapped field are the sections of the page, so their titles are H2.
			for (const row of objects(value)) walkFields(row, uid, depth && attribute.repeatable ? deeper : level, depth + 1, ctx, out);
			return;
		}
		case 'dynamiczone':
			for (const row of objects(value)) walkFields(row, String(row.__component), depth ? deeper : level, depth + 1, ctx, out);
			return;
		case 'relation': {
			const target = attribute.target ?? '';
			if (!target.startsWith('api::')) return;
			const docs = ctx.related(attribute, value);
			if (!docs.length) return;
			if (ctx.pages.includes(target)) return void docs.forEach(() => out.links.push('/'));
			for (const doc of docs) {
				const inner = newOut();
				walkFields(doc, target, depth ? deeper : level, depth + 2, ctx, inner);
				// A category or tag is only a name. A question with its answer is content.
				if (!inner.blocks.some((b) => b.type !== 'heading' && b.type !== 'image') || !ctx.uses(target)) continue;
				out.blocks.push(...inner.blocks);
				out.links.push(...inner.links);
				out.texts.push(...inner.texts);
			}
			return;
		}
		default:
	}
}

/** The mapped content fields as one ordered list of blocks. */
export function readContent(values: { path: string; value: unknown; attribute: Attribute | undefined }[], ctx: ContentContext): ParsedContent {
	const out = newOut();
	for (const { path, value, attribute } of values) {
		if (!attribute) continue;
		// A mapped field is content whatever it is called.
		if (typeof value === 'string') addText(out, value);
		else walkField(path.split('.').at(-1)!, attribute, value, 2, 0, ctx, out);
	}
	return { blocks: out.blocks, links: out.links, words: countWords(out.texts.join(' ')) };
}

/** Any text value as one line, for a description kept in a rich text field. */
export function plainText(value: unknown): string {
	if (isBlocks(value)) return clean(value.map((n) => inlineText(n, newOut())).join(' '));
	return typeof value === 'string' || typeof value === 'number' ? clean(String(value).replace(/<[^>]*>/g, '')) : '';
}
