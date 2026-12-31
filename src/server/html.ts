import { getAttributeValue, removeElement, textContent } from 'domutils';
import { parseDocument } from 'htmlparser2';
import { setHtmlParser } from '../engine/content.js';

type Node = ReturnType<typeof parseDocument>['childNodes'][number] | ReturnType<typeof parseDocument>;
const wrappers = new WeakMap<Node, HtmlNode>();
const wrap = (node: Node): HtmlNode => wrappers.get(node) ?? new HtmlNode(node);

/** The few DOM features the engine reads, on top of a parsed document. It never runs scripts or loads anything. */
class HtmlNode {
	constructor(private node: Node) {
		wrappers.set(node, this);
	}
	get nodeType() {
		return this.node.nodeType;
	}
	get tagName() {
		return 'name' in this.node ? this.node.name : '';
	}
	get textContent() {
		return textContent(this.node);
	}
	get childNodes(): HtmlNode[] {
		return 'children' in this.node ? this.node.children.map(wrap) : [];
	}
	getAttribute(name: string): string | null {
		return 'attribs' in this.node ? (getAttributeValue(this.node, name) ?? null) : null;
	}
	/** Handles "tag", "tag[attribute]" and lists of them. */
	querySelectorAll(selector: string): HtmlNode[] {
		const wanted = selector.split(',').map((s) => /^(\w+)(?:\[(\w+)\])?$/.exec(s.trim())!);
		return this.childNodes.flatMap((child) => [
			...(wanted.some(([, tag, attribute]) => child.tagName === tag && (!attribute || child.getAttribute(attribute) !== null)) ? [child] : []),
			...child.querySelectorAll(selector),
		]);
	}
	querySelector(selector: string): HtmlNode | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}
	remove() {
		if (this.node.type !== 'root') removeElement(this.node);
	}
}

/** Strapi runs in Node, which has no DOMParser. */
export const useServerParser = () => setHtmlParser((html) => wrap(parseDocument(html)) as unknown as Element);
