import { expect, it } from 'vitest';
import { detectMapping, flattenFields, renderUrl } from '../src/shared/mapping.js';
import { snippets, type SnippetInput } from '../src/shared/snippets.js';
import type { Model } from '../src/types.js';
import { all, models } from './fixtures.js';

const article = all['api::article.article']!;
const detect = (more: Partial<Model>) => {
	const model = { ...article, ...more };
	return detectMapping(model, (uid) => (uid === model.uid ? model : models(uid)));
};

it('detects the fields of a typical blog', () => {
	expect(detectMapping(article, models)).toMatchObject({
		schemaType: 'Article', title: 'title', description: 'description', metaTitle: 'seo.metaTitle', metaDescription: 'seo.metaDescription', metaImage: 'seo.metaImage',
		content: ['body', 'sections'], image: 'cover', author: 'author', published: 'createdAt', modified: 'updatedAt', urlTemplate: '/articles/{{slug}}',
	});
});
it('knows pages, home pages, products and content without a slug', () => {
	expect(detect({ apiName: 'pages' })).toMatchObject({ schemaType: 'WebPage', urlTemplate: '/{{slug}}', homeSlug: 'home' });
	expect(detect({ apiName: 'homepage', single: true })).toMatchObject({ schemaType: 'WebPage', urlTemplate: '/' });
	expect(detect({ apiName: 'about', single: true })).toMatchObject({ schemaType: 'AboutPage', urlTemplate: '/about' });
	expect(detect({ apiName: 'products', attributes: { name: { type: 'string' }, description: { type: 'richtext' }, price: { type: 'decimal' } } })).toMatchObject({
		schemaType: 'Product', title: 'name', content: ['description'], price: 'price', currency: 'USD', urlTemplate: '/products/{{documentId}}',
	});
});
it('never picks a login account as the author by itself', () => {
	const author = { type: 'relation', target: 'plugin::users-permissions.user' };
	expect(detect({ attributes: { ...article.attributes, author } }).author).toBeUndefined();
});
it('only uses a status field when Strapi has no drafts for the type', () => {
	const attributes = { ...article.attributes, status: { type: 'enumeration', enum: ['draft', 'published'] } };
	expect(detect({ attributes }).status).toBeUndefined();
	expect(detect({ attributes, drafts: false })).toMatchObject({ status: 'status', statusValue: 'published' });
});
it('lists fields by path', () => {
	const paths = flattenFields(models, 'api::article.article').map((f) => f.path);
	expect(paths).toContain('seo.metaTitle');
	expect(paths).not.toContain('seo');
});
it('renders addresses only when complete and safe', () => {
	const site = 'https://a.test/';
	expect(renderUrl('/blog/{{ slug }}', { slug: 'a b/ü' }, site)).toBe('https://a.test/blog/a%20b/%C3%BC');
	expect(renderUrl('/{{slug}}', { slug: 'home' }, site, 'home')).toBe('https://a.test/');
	expect(renderUrl('/{{category.slug}}/{{slug}}', { 'category.slug': 'news', slug: 'x' }, site)).toBe('https://a.test/news/x');
	expect(renderUrl('/{{slug}}', { slug: null }, site)).toBe('');
	expect(renderUrl('/{{slug}}', { slug: 'x' }, '')).toBe('');
	expect(renderUrl('javascript:{{slug}}', { slug: 'x' }, site)).toBe('');
});

const input: SnippetInput = { collection: 'articles', single: false, slug: 'slug', api: '/api' };
it.each(['next', 'astro', 'nuxt'] as const)('%s code asks for published content only and escapes the schema', (framework) => {
	const text = snippets(framework, input).map((f) => f.text).join('\n');
	expect(text).toContain('/articles?aeo=true&populate=*&status=published&pagination[pageSize]=1&filters[slug][$eq]=${encodeURIComponent(');
	expect(text).toContain('replace(/</g, "\\\\u003c")');
	expect(text).toContain('robots.txt');
	const single = snippets(framework, { ...input, collection: 'homepage', single: true }).map((f) => f.text).join('\n');
	expect(single).toContain('findOne("/homepage?aeo=true&populate=*&status=published")');
	expect(single).not.toContain('slug');
	expect(snippets(framework, { ...input, status: { field: 'status', value: 'published' } }).map((f) => f.text).join('\n')).toContain('&filters[status][$eq]=published&');
});
it('reads Astro settings where the site runs, and falls back to the ones it was built with', () => {
	const helper = snippets('astro', input).find((f) => f.name === 'src/lib/aeo.js')!.text;
	expect(helper).toContain('import { getSecret } from "astro:env/server";');
	for (const name of ['STRAPI_URL', 'STRAPI_TOKEN']) expect(helper).toContain(`getSecret("${name}") ?? import.meta.env.${name};`);
});
