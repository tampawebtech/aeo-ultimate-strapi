import type { Attribute, Item, Models } from '../types.js';
import { isObject } from './content.js';
import type { Node, Tree } from './populate.js';

/** Loads one related document with the given parts, or null. */
export type LoadRelated = (uid: string, documentId: string, locale: string | undefined, tree: Tree) => Promise<Item | null>;

const rows = (value: unknown): Item[] => [value].flat().filter(isObject);
const idOf = (item: Item) => (isObject(item.apiData) ? item.apiData.id : item.id);
const documentOf = (item: Item) => String((isObject(item.apiData) ? item.apiData.documentId : undefined) ?? item.documentId ?? '');

/** The editor only holds what changed in a relation, so the changes are applied to the saved list. */
async function relation(attribute: Attribute, change: unknown, stored: unknown, node: Node, load: LoadRelated): Promise<unknown> {
	if (!isObject(change)) return stored;
	const removed = rows(change.disconnect);
	const added = rows(change.connect);
	const gone = (doc: Item) => [...removed, ...added].some((r) => (documentOf(r) ? documentOf(r) === doc.documentId : idOf(r) === doc.id));
	const kept = rows(stored).filter((doc) => !gone(doc));
	const target = attribute.target ?? '';
	const fresh = await Promise.all(added.map((r) => {
		const again = rows(stored).find((doc) => doc.documentId === documentOf(r));
		return again ?? (target && documentOf(r) ? load(target, documentOf(r), typeof r.locale === 'string' ? r.locale : isObject(r.apiData) && typeof r.apiData.locale === 'string' ? r.apiData.locale : undefined, node.populate ?? {}) : null);
	}));
	const all = [...kept, ...fresh.filter((d): d is Item => !!d)];
	// Picking another document in a field that holds one replaces it.
	return /ToMany|manyWay/i.test(attribute.relation ?? '') ? all : (all.at(-1) ?? null);
}

/** The saved item with the unsaved changes from the editor on top. Fields the editor did not send keep their saved value. */
export async function overlay(models: Models, uid: string, form: Item, stored: Item | null, tree: Tree, load: LoadRelated): Promise<Item> {
	const out: Item = { ...stored };
	const attributes = models(uid)?.attributes ?? {};
	for (const [key, value] of Object.entries(form)) {
		const attribute = attributes[key];
		if (!attribute) continue;
		const node = tree[key];
		const inner = (row: Item, saved: Item | undefined, type: string, parts: Tree) => overlay(models, type, row, saved ?? null, parts, load).then((o) => ({ ...o, ...(row.__component ? { __component: row.__component } : {}) }));
		if (attribute.type === 'relation') {
			if (node) out[key] = await relation(attribute, value, stored?.[key], node, load);
		} else if (attribute.type === 'component') {
			const saved = rows(stored?.[key]);
			// A new row has no ID, so it starts empty.
			const match = (row: Item) => (attribute.repeatable || row.id !== undefined ? saved.find((s) => s.id === row.id && row.id !== undefined) : undefined);
			const type = attribute.component ?? '';
			if (Array.isArray(value)) out[key] = await Promise.all(rows(value).map((row) => inner(row, match(row), type, node?.populate ?? {})));
			else out[key] = isObject(value) ? await inner(value, match(value), type, node?.populate ?? {}) : null;
		} else if (attribute.type === 'dynamiczone') {
			const saved = rows(stored?.[key]);
			out[key] = await Promise.all(rows(value).map((row) => {
				const type = String(row.__component);
				return inner(row, saved.find((s) => s.__component === type && s.id === row.id && row.id !== undefined), type, node?.on?.[type]?.populate ?? {});
			}));
		} else out[key] = value;
	}
	return out;
}
