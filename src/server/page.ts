import { buildSchema, schemaSignature } from '../engine/schema.js';
import { scorePage, type ScoreResult } from '../engine/score.js';
import { SCHEMA_TYPES, type Author, type JsonLd, type PageInput, type ParsedContent, type SchemaType } from '../engine/types.js';
import { flattenFields, renderUrl, templatePaths, type FieldInfo } from '../shared/mapping.js';
import type { Attribute, Item, Models, PageMapping, Settings } from '../types.js';
import { isObject, plainText, readContent } from './content.js';

export interface PageContext {
	models: Models;
	settings: Settings;
	map: PageMapping;
	/** Content types that are pages, by UID. */
	pages: string[];
	/** Language of the item, or empty when it has none. */
	locale: string;
	/** Which version of related documents to use. */
	status: 'draft' | 'published';
	/** The type picked for this one item. */
	schemaType?: SchemaType;
	/** Whether the text of this related content type may be used. */
	uses?: (uid: string) => boolean;
}

const HTTP = /^https?:\/\/\S+$/i;

export function getPath(item: Item, path: string | undefined): unknown {
	if (!path) return undefined;
	return path.split('.').reduce<unknown>((value, key) => {
		const one = Array.isArray(value) ? value[0] : value;
		return isObject(one) ? one[key] : undefined;
	}, item);
}

const text = (value: unknown) => (value instanceof Date ? value.toISOString() : plainText(value));

/** The related documents that belong to this version of the page. A type without drafts can be linked to both versions of one document. */
export function relatedDocs(ctx: Pick<PageContext, 'models' | 'status'>, attribute: Attribute, value: unknown): Item[] {
	const docs = [value].flat().filter(isObject);
	if (!ctx.models(attribute.target ?? '')?.drafts) return docs;
	if (ctx.status === 'published') return docs.filter((d) => d.publishedAt);
	return docs.filter((d) => !d.publishedAt || !docs.some((o) => !o.publishedAt && o.documentId === d.documentId));
}

const fieldsOf = (ctx: PageContext): FieldInfo[] => flattenFields(ctx.models, ctx.map.collection);

/** A value by path that may continue into a related document, such as "category.slug". */
function resolvePath(ctx: PageContext, uid: string, item: Item, path: string): unknown {
	const [name = '', ...rest] = path.split('.');
	const value = item[name];
	if (!rest.length) return value;
	const attribute = ctx.models(uid)?.attributes[name];
	if (attribute?.type === 'relation') {
		const doc = relatedDocs(ctx, attribute, value)[0];
		return doc ? resolvePath(ctx, attribute.target ?? '', doc, rest.join('.')) : undefined;
	}
	const row = Array.isArray(value) ? value[0] : value;
	return isObject(row) ? resolvePath(ctx, attribute?.component ?? '', row, rest.join('.')) : undefined;
}

export function pageUrl(ctx: PageContext, item: Item): string {
	const paths = templatePaths(ctx.map.urlTemplate);
	return renderUrl(ctx.map.urlTemplate, Object.fromEntries(paths.map((p) => [p, p === 'locale' ? ctx.locale : resolvePath(ctx, ctx.map.collection, item, p)])), ctx.settings.profile.url, ctx.map.homeSlug);
}

function imageUrl(ctx: PageContext, value: unknown): string | undefined {
	const one = Array.isArray(value) ? value[0] : value;
	const found = isObject(one) ? one.url : one;
	if (typeof found !== 'string' || !found) return undefined;
	if (HTTP.test(found)) return found;
	return found.startsWith('/') && !found.startsWith('//') && ctx.settings.assetsUrl ? `${ctx.settings.assetsUrl.replace(/\/+$/, '')}${found}` : undefined;
}

/** Name of a person, from text or a document. Never the email. */
export function personName(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (!isObject(value)) return '';
	const full = [value.firstName ?? value.firstname ?? value.first_name, value.lastName ?? value.lastname ?? value.last_name].filter((s) => typeof s === 'string' && s).join(' ');
	return [value.name, value.fullName, value.full_name, value.displayName, full, value.title, value.username].find((s): s is string => typeof s === 'string' && !!s.trim() && !s.includes('@'))?.trim() ?? '';
}

const SOCIAL = /^(sameAs|same_as|social|socials|socialLinks|social_links|links|profiles|(linkedin|twitter|x|github|facebook|instagram|youtube)(Url|_url)?)$/i;

/** Every http link in a value, however the links are stored. */
function urls(value: unknown): string[] {
	if (typeof value === 'string') return value.split(/[\s,]+/).filter((s) => HTTP.test(s));
	if (Array.isArray(value)) return value.flatMap(urls);
	return isObject(value) ? Object.values(value).flatMap(urls) : [];
}

/** An author with whatever public details a related document has. Only reads the fields named here. */
function toAuthor(ctx: PageContext, attribute: Attribute | undefined, value: unknown): Author | undefined {
	if (!attribute) return undefined;
	if (attribute.type === 'string' || attribute.type === 'text') {
		const name = text(value);
		return name && !name.includes('@') ? { name } : undefined;
	}
	const uid = (attribute.type === 'relation' ? attribute.target : attribute.component) ?? '';
	const person = attribute.type === 'relation' ? relatedDocs(ctx, attribute, value)[0] : [value].flat().find(isObject);
	if (!person) return undefined;
	const fields = Object.entries(ctx.models(uid)?.attributes ?? {});
	// Rows such as { author: <relation> }.
	const link = attribute.type === 'component' && !personName(person) ? fields.find(([, a]) => a.type === 'relation') : undefined;
	if (link) return toAuthor(ctx, link[1], person[link[0]]);
	const name = personName(person);
	if (!name) return undefined;
	const known = (names: string[]) => names.filter((n) => fields.some(([f]) => f === n));
	const first = (names: string[]) => known(names).map((n) => text(person[n])).find((v) => v && v !== name);
	const photo = fields.find(([f, a]) => a.type === 'media' && /^(photo|image|avatar|headshot|picture|profileImage|profile_image|profilePicture)$/i.test(f));
	const sameAs = [...new Set(fields.filter(([f, a]) => SOCIAL.test(f) && a.type !== 'media').flatMap(([f]) => urls(person[f])))];
	const author: Author = {
		name,
		jobTitle: first(['jobTitle', 'job_title', 'position', 'role', 'title']),
		bio: first(['bio', 'biography', 'description', 'about']),
		url: known(['url', 'website', 'profileUrl', 'profile_url']).flatMap((n) => urls(person[n]))[0],
		imageUrl: photo ? imageUrl(ctx, person[photo[0]]) : undefined,
		sameAs: sameAs.length ? sameAs : undefined,
	};
	return Object.fromEntries(Object.entries(author).filter(([, v]) => v)) as unknown as Author;
}

export const validType = (type: unknown): SchemaType | undefined => (SCHEMA_TYPES.includes(type as SchemaType) ? (type as SchemaType) : undefined);

export interface PageMeta {
	title: string;
	description: string;
	url: string;
	image?: string;
}

export interface Analysis {
	/** What people see in search: the SEO title and description when there are any. */
	page: PageInput;
	content: ParsedContent;
	result: ScoreResult;
	schema: JsonLd | null;
	meta: PageMeta;
	signature: string;
	/** Related content types whose text is in the schema. */
	sources: string[];
}

/** Everything about a page except its content. Enough for llms.txt. */
export function readPage(ctx: PageContext, item: Item): { page: PageInput; headline: string } {
	const { map } = ctx;
	const fields = fieldsOf(ctx);
	const get = (path: string | undefined) => getPath(item, path);
	// A chosen path that is gone or private is not read.
	const has = (path: string | undefined) => fields.some((f) => f.path === path);
	const value = (path: string | undefined) => (has(path) ? text(get(path)) : '');
	const date = (path: string | undefined) => (path === 'createdAt' || path === 'updatedAt' || path === 'publishedAt' || has(path) ? text(get(path)) || undefined : undefined);
	const brandField = fields.find((f) => f.path === map.brand)?.attribute;
	const title = value(map.title);
	const metaTitle = value(map.metaTitle);
	const page: PageInput = {
		title: metaTitle || title,
		description: value(map.metaDescription) || value(map.description),
		content: [],
		imageUrl: (has(map.metaImage) ? imageUrl(ctx, get(map.metaImage)) : undefined) ?? (has(map.image) ? imageUrl(ctx, get(map.image)) : undefined),
		author: toAuthor(ctx, fields.find((f) => f.path === map.author)?.attribute ?? componentAt(ctx, map.author), get(map.author)),
		price: value(map.price) || undefined,
		currency: map.currency || undefined,
		sku: value(map.sku) || undefined,
		brand: (brandField?.type === 'relation' ? personName(relatedDocs(ctx, brandField, get(map.brand))[0]) : value(map.brand)) || undefined,
		published: date(map.published),
		modified: date(map.modified),
		url: pageUrl(ctx, item),
		schemaType: ctx.schemaType ?? map.schemaType,
	};
	return { page, headline: title || metaTitle };
}

/** A single component at the top level, which the list of fields only shows the inside of. */
const componentAt = (ctx: PageContext, path: string | undefined) => {
	const a = path ? ctx.models(ctx.map.collection)?.attributes[path] : undefined;
	return a?.type === 'component' ? a : undefined;
};

export function readPageContent(ctx: PageContext, item: Item, sources = new Set<string>()): ParsedContent {
	const fields = fieldsOf(ctx);
	return readContent(
		ctx.map.content.map((path) => ({ path, value: getPath(item, path), attribute: fields.find((f) => f.path === path)?.attribute ?? componentAt(ctx, path) })),
		{
			models: ctx.models,
			pages: ctx.pages,
			related: (attribute, value) => relatedDocs(ctx, attribute, value),
			uses: (uid) => {
				if (ctx.uses && !ctx.uses(uid)) return false;
				sources.add(uid);
				return true;
			},
		},
	);
}

const toMeta = ({ title, description, url, imageUrl: image }: PageInput): PageMeta => ({ title, description, url, ...(image ? { image } : {}) });

export function analyze(ctx: PageContext, item: Item): Analysis {
	const sources = new Set<string>();
	const { page, headline } = readPage(ctx, item);
	const content = readPageContent(ctx, item, sources);
	const result = scorePage(page, ctx.settings.profile, content);
	// An SEO title often ends in the site name, which does not belong in a headline.
	const schema = buildSchema({ ...page, title: headline }, ctx.settings.profile, content);
	const meta = toMeta(page);
	return { page, content, result, schema, meta, sources: [...sources].sort(), signature: `${schemaSignature(schema && { schema, meta })}-${result.score}` };
}

export function isLive(item: Item, map: PageMapping): boolean {
	return !map.status || !map.statusValue || getPath(item, map.status) === map.statusValue;
}
