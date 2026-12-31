import type { Attribute, Model, Models, PageMapping } from '../types.js';

/** A field that holds a value. Single components are flattened away. */
export interface FieldInfo {
	path: string;
	type: string;
	attribute: Attribute;
}

/** Every field with a value, by path. Repeatable components and dynamic zones are one field each: their rows have no fixed path. */
export function flattenFields(models: Models, uid: string, prefix = '', depth = 0): FieldInfo[] {
	return Object.entries(models(uid)?.attributes ?? {}).flatMap(([name, attribute]): FieldInfo[] => {
		const path = `${prefix}${name}`;
		if (attribute.type === 'component' && !attribute.repeatable) return depth < 5 ? flattenFields(models, attribute.component ?? '', `${path}.`, depth + 1) : [];
		return [{ path, type: attribute.type, attribute }];
	});
}

/** People log in with these. Their names are never published unless someone picks that field. */
export const isAccount = (uid: string | undefined) => uid === 'admin::user' || uid === 'plugin::users-permissions.user';

const TEXT = ['string', 'text'];
const LONG = ['richtext', 'blocks', 'dynamiczone'];

/** Best guess at which field is which. The user confirms it in settings. */
export function detectMapping(model: Model, models: Models): PageMapping {
	const fields = flattenFields(models, model.uid);
	const byName = (names: string[], types?: string[]) => names.find((n) => fields.some((f) => f.path === n && (!types || types.includes(f.type))));
	// The SEO component is called "seo" in Strapi's own SEO plugin, but the name is up to the project.
	const byEnd = (name: string, types: string[]) => fields.find((f) => f.path.split('.').at(-1) === name && types.includes(f.type))?.path;
	const name = model.apiName;
	const seo = fields.find((f) => f.path.endsWith('.metaTitle'))?.path.replace(/metaTitle$/, '') ?? 'seo.';
	const main = fields.filter((f) => !f.path.startsWith(seo));
	const summary = byName(['description', 'summary', 'excerpt', 'shortDescription'], TEXT);
	const content = main
		.filter((f) => LONG.includes(f.type) || (f.type === 'component' && /section|block|body|content|faq|layout|step/i.test(f.path)))
		.filter((f) => !/^(description|summary|excerpt)$/.test(f.path) || !main.some((o) => o !== f && LONG.includes(o.type)))
		.map((f) => f.path);
	// Products often have a description and nothing else, so it counts as the content too.
	const fallback = byName(['content', 'body', 'text', 'article', 'description']);
	const images = main.filter((f) => f.type === 'media').map((f) => f.path);
	const slug = byName(['slug', 'permalink', 'path']) ?? fields.find((f) => f.type === 'uid')?.path ?? 'documentId';
	const isPages = /^pages?$/i.test(name);
	const author = ['author', 'authors', 'writer'].find((n) => {
		const f = fields.find((x) => x.path === n)?.attribute;
		return !!f && !isAccount(f.target);
	});
	const status = model.drafts ? undefined : fields.find((f) => f.path === 'status' && f.attribute.enum?.includes('published'))?.path;
	const price = byName(['price', 'amount'], ['decimal', 'float', 'integer', 'biginteger', 'string']);
	return {
		collection: model.uid,
		schemaType: /product/i.test(name) ? 'Product' : /service/i.test(name) ? 'Service' : /post|blog/i.test(name) && !model.single ? 'BlogPosting' : /news/i.test(name) && !model.single ? 'NewsArticle' : /article/i.test(name) && !model.single ? 'Article' : model.single && /about/i.test(name) ? 'AboutPage' : model.single && /contact/i.test(name) ? 'ContactPage' : 'WebPage',
		title: byName(['title', 'headline', 'name'], TEXT) ?? '',
		metaTitle: byName(['metaTitle', 'seoTitle', 'meta_title'], TEXT) ?? byEnd('metaTitle', TEXT),
		description: summary,
		metaDescription: byName(['metaDescription', 'seoDescription', 'meta_description'], TEXT) ?? byEnd('metaDescription', TEXT),
		content: content.length ? content : fallback ? [fallback] : [],
		image: images.find((f) => /image|cover|hero|thumb|photo/i.test(f)) ?? images[0],
		metaImage: byName(['metaImage', 'seoImage'], ['media']) ?? byEnd('metaImage', ['media']),
		author,
		price,
		currency: price ? 'USD' : undefined,
		sku: byName(['sku']),
		brand: byName(['brand']),
		// Strapi's publishedAt changes on every publish, so it is not the date a page first appeared.
		published: byName(['publishDate', 'publishedDate', 'publishedOn', 'publicationDate', 'published_at', 'datePublished', 'date', 'firstPublishedAt'], ['date', 'datetime']) ?? 'createdAt',
		modified: 'updatedAt',
		status,
		statusValue: status ? 'published' : undefined,
		// Relative addresses start at the website address in settings.
		urlTemplate: model.single ? (/^(home|homepage|home-page|landing|landing-page)$/i.test(name) ? '/' : `/${name}`) : `/${isPages ? '' : `${name}/`}{{${slug}}}`,
		homeSlug: isPages && !model.single ? 'home' : undefined,
	};
}

export const templatePaths = (template: string) => Array.from(template.matchAll(/{{\s*([\w.-]+)\s*}}/g), (m) => m[1]!);

/** Empty when a placeholder has no value yet, so a half-filled item never gets a broken URL. */
export function renderUrl(template: string, values: Record<string, unknown>, siteUrl: string, homeSlug?: string): string {
	let complete = true;
	const site = siteUrl.replace(/\/+$/, '');
	const url = template.replace(/{{\s*([\w.-]+)\s*}}/g, (_, path: string) => {
		const value = values[path];
		if (value === null || value === undefined || value === '' || typeof value === 'object') {
			complete = false;
			return '';
		}
		const parts = String(value).split('/').filter(Boolean);
		// A slug of "/" is a common way to store the home page.
		return (homeSlug && parts.length === 1 && parts[0] === homeSlug ? [] : parts).map(encodeURIComponent).join('/');
	});
	if (!complete) return '';
	try {
		const { protocol, href } = new URL(url.startsWith('/') ? `${site}${url}` : url);
		return protocol === 'https:' || protocol === 'http:' ? href : '';
	} catch {
		return '';
	}
}
