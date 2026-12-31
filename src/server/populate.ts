import { templatePaths } from '../shared/mapping.js';
import type { Item, Models, PageMapping } from '../types.js';

/** What to load with a document. The same shape Strapi's populate option uses. */
export interface Node {
	populate?: Tree;
	on?: Record<string, Node>;
}
export type Tree = Record<string, Node>;

const NESTED = ['component', 'dynamiczone', 'media', 'relation'];
const MAX_DEPTH = 6;

function merge(a: Node, b: Node): Node {
	const both = <T extends Node>(x: Record<string, T> = {}, y: Record<string, T> = {}) =>
		Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map((k) => [k, x[k] && y[k] ? merge(x[k], y[k]) : (x[k] ?? y[k])!]));
	return { ...(a.populate || b.populate ? { populate: both(a.populate, b.populate) } : {}), ...(a.on || b.on ? { on: both(a.on, b.on) } : {}) };
}

/** Everything inside a content type or component that can hold words or pictures. */
export function deepTree(models: Models, uid: string, pages: string[], relations = 2, depth = 0): Tree {
	const tree: Tree = {};
	if (depth > MAX_DEPTH) return tree;
	for (const [name, a] of Object.entries(models(uid)?.attributes ?? {})) {
		const node = deepNode(models, uid, name, pages, relations, depth, a.type);
		if (node) tree[name] = node;
	}
	return tree;
}

function deepNode(models: Models, uid: string, name: string, pages: string[], relations: number, depth: number, type?: string): Node | null {
	const a = models(uid)?.attributes[name];
	if (!a || !NESTED.includes(type ?? a.type)) return null;
	if (a.type === 'component') return { populate: deepTree(models, a.component ?? '', pages, relations, depth + 1) };
	if (a.type === 'dynamiczone') return { on: Object.fromEntries((a.components ?? []).map((c) => [c, { populate: deepTree(models, c, pages, relations, depth + 1) }])) };
	if (a.type === 'media') return {};
	// Accounts are never part of a page's text, and a link to another page only counts as a link.
	if (!a.target?.startsWith('api::') || relations < 1) return null;
	if (!pages.includes(a.target)) return { populate: deepTree(models, a.target, pages, relations - 1, depth + 1) };
	// Behind a related document this would be a list of every page it belongs to.
	return relations === 2 ? {} : null;
}

/** Adds what a path such as "category.slug" passes through. */
function addPath(models: Models, uid: string, path: string, tree: Tree, last: (uid: string, name: string) => Node | null) {
	const [name = '', ...rest] = path.split('.');
	const a = models(uid)?.attributes[name];
	if (!a || !NESTED.includes(a.type)) return;
	let node: Node | null = {};
	if (rest.length) {
		const inner: Tree = {};
		addPath(models, a.type === 'component' ? (a.component ?? '') : (a.target ?? ''), rest.join('.'), inner, last);
		node = { populate: inner };
	} else node = last(uid, name);
	if (node) tree[name] = merge(tree[name] ?? {}, node);
}

/** Only what the mapping needs, so a page with many other relations stays quick to load. */
export function treeFor(models: Models, map: PageMapping, pages: string[], parts: 'url' | 'page' | 'all'): Tree {
	const tree: Tree = {};
	const plain = () => ({});
	const add = (path: string | undefined, last: (uid: string, name: string) => Node | null = plain) => path && addPath(models, map.collection, path, tree, last);
	templatePaths(map.urlTemplate).forEach((p) => add(p));
	if (parts === 'url') return tree;
	for (const path of [map.image, map.metaImage, map.brand, map.metaTitle, map.metaDescription, map.title, map.description, map.published, map.price, map.sku, map.status]) add(path);
	// An author can have a photo and a component with profile links.
	add(map.author, (uid, name) => {
		const a = models(uid)?.attributes[name];
		const inner = a?.type === 'relation' ? a.target : a?.component;
		if (!inner) return {};
		const own = models(inner)?.attributes ?? {};
		return { populate: Object.fromEntries(Object.entries(own).flatMap(([key, x]) => (x.type === 'media' || x.type === 'component' ? [[key, {}]] : x.type === 'relation' && a?.type === 'component' && x.target?.startsWith('api::') ? [[key, { populate: Object.fromEntries(Object.entries(models(x.target)?.attributes ?? {}).filter(([, y]) => y.type === 'media' || y.type === 'component').map(([k]) => [k, {}])) }]] : []))) };
	});
	if (parts === 'all') for (const path of map.content) add(path, (uid, name) => deepNode(models, uid, name, pages, 2, 0));
	return tree;
}

/** Strapi wants true where there is nothing more to load. */
export function toPopulate(tree: Tree): Item {
	const node = (n: Node): unknown => {
		if (n.on) return { on: Object.fromEntries(Object.entries(n.on).map(([k, v]) => [k, node(v)])) };
		return n.populate && Object.keys(n.populate).length ? { populate: toPopulate(n.populate) } : true;
	};
	return Object.fromEntries(Object.entries(tree).map(([k, v]) => [k, node(v)]));
}
