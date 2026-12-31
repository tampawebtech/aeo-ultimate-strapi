// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { countWords, extractFaq, parseContent, toHtml, toMarkdown } from '../src/engine/content';
import { AI_BOTS, buildLlmsFull, buildLlmsTxt, buildRobots, buildSitemap, MAX_FILE_BYTES } from '../src/engine/files';
import { buildSchema, parsePrice, schemaSignature } from '../src/engine/schema';
import { scorePage } from '../src/engine/score';
import type { PageInput, SiteProfile } from '../src/engine/types';

const profile: SiteProfile = { name: 'Acme', url: 'https://acme.test/', description: 'Tools', logoUrl: 'https://acme.test/l.png', email: 'a@acme.test', sameAs: ['https://x.com/acme', 'not a url'] };
const page = (over: Partial<PageInput> = {}): PageInput => ({
	title: 'How to sharpen a chisel', description: 'd'.repeat(100), content: [], url: 'https://acme.test/blog/my-guides/sharpen', schemaType: 'BlogPosting', ...over,
});
const FAQ = '<h2>What angle?</h2><p>Use twenty five degrees for most bench work.</p><h2>How often?</h2><p>Hone it lightly before each session at the bench.</p>';
const node = (schema: any, type: string) => schema['@graph'].find((n: any) => n['@type'] === type);

describe('content', () => {
	it('reads HTML, Markdown and Editor.js the same way', () => {
		const html = '<h2>What angle?</h2><p>Use <b>25</b> degrees.</p><ul><li>One</li><li>Two</li></ul>';
		const md = '## What angle?\n\nUse **25** degrees.\n\n- One\n- Two';
		const editor = { blocks: [{ type: 'header', data: { level: 2, text: 'What angle?' } }, { type: 'paragraph', data: { text: 'Use <b>25</b> degrees.' } }, { type: 'nestedlist', data: { items: [{ content: 'One' }, { content: 'Two' }] } }] };
		const expected = parseContent([html]);
		expect(expected.blocks).toEqual([{ type: 'heading', level: 2, text: 'What angle?' }, { type: 'paragraph', text: 'Use 25 degrees.' }, { type: 'list', items: ['One', 'Two'], text: 'One, Two' }]);
		expect(parseContent([md])).toEqual(expected);
		expect(parseContent([editor])).toEqual(expected);
		expect(parseContent([JSON.stringify(editor)])).toEqual(expected);
	});
	it('keeps Markdown that contains inline HTML as Markdown', () => {
		expect(toHtml('## Title\n\nText <br> more')).toContain('<h2>Title</h2>');
	});
	it('ignores scripts, and finds nested blocks, images and loose text', () => {
		const { blocks } = parseContent(['<div>Loose <a href="/x">link</a><section><p>In</p><figure><img src="a"></figure></section></div><script>bad()</script>']);
		expect(blocks).toEqual([{ type: 'paragraph', text: 'Loose link' }, { type: 'paragraph', text: 'In' }, { type: 'image', alt: null }]);
	});
	it('survives empty and odd values', () => {
		expect(parseContent([null, undefined, '', 5, {}, [], '{broken']).words).toBe(1);
	});
	it('counts words beyond English', () => {
		expect(countWords("l'été don't stop")).toBe(3);
		expect(countWords('日本語 text')).toBe(4);
	});
	it('takes FAQs only from headings with a question mark and an answer', () => {
		const { blocks } = parseContent(['<h2>How we work</h2><p>We work very hard on every project.</p><h2>No answer?</h2><h2>Why us?</h2><p>Because we answer the question here.</p><p>And here.</p>']);
		expect(extractFaq(blocks)).toEqual([{ question: 'Why us?', answer: 'Because we answer the question here. And here.' }]);
	});
});

describe('schema', () => {
	it('connects organization, article, breadcrumbs and FAQ', () => {
		const schema = buildSchema(page({ content: [FAQ], author: { name: 'Jo' }, published: '2026-01-02' }), profile)!;
		const post = node(schema, 'BlogPosting');
		expect(post.publisher).toEqual({ '@id': 'https://acme.test/#organization' });
		expect(post.author).toEqual({ '@type': 'Person', name: 'Jo' });
		expect(post.datePublished).toBe('2026-01-02T00:00:00.000Z');
		expect(node(schema, 'Organization').sameAs).toEqual(['https://x.com/acme']);
		expect(node(schema, 'FAQPage').mainEntity).toHaveLength(2);
		expect(node(schema, 'BreadcrumbList').itemListElement.map((i: any) => i.name)).toEqual(['Home', 'Blog', 'My guides', 'How to sharpen a chisel']);
	});
	it('is null without a title or URL, and works without a profile', () => {
		expect(buildSchema(page({ url: '' }), profile)).toBeNull();
		expect(buildSchema(page({ title: '' }), profile)).toBeNull();
		const schema = buildSchema(page(), { name: '', url: '' })!;
		expect(node(schema, 'Organization')).toBeUndefined();
		expect(node(schema, 'BlogPosting').publisher).toBeUndefined();
	});
	it('skips FAQ schema for a single question and drops invalid dates', () => {
		const schema = buildSchema(page({ content: ['<h2>Why?</h2><p>Because it is a good idea to.</p>'], published: 'soon' }), profile)!;
		expect(node(schema, 'FAQPage')).toBeUndefined();
		expect(node(schema, 'BlogPosting')).not.toHaveProperty('datePublished');
	});
	it('describes a local business, products and services', () => {
		const local: SiteProfile = { ...profile, businessType: 'Dentist', street: '1 High St', city: 'Tampa', country: 'US', openingHours: ['Mo-Fr 09:00-17:00'], areaServed: 'Tampa Bay' };
		const org = node(buildSchema(page(), local), 'Dentist');
		expect(org.address).toEqual({ '@type': 'PostalAddress', streetAddress: '1 High St', addressLocality: 'Tampa', addressCountry: 'US' });
		expect(org.openingHours).toEqual(['Mo-Fr 09:00-17:00']);
		expect(node(buildSchema(page(), { ...local, businessType: 'Organization' }), 'Organization').openingHours).toBeUndefined();
		const product = node(buildSchema(page({ schemaType: 'Product', price: '$1,299.50', currency: 'usd', sku: 'A1', published: '2026-01-01' }), profile), 'Product');
		expect(product).toMatchObject({ '@id': expect.stringContaining('#product'), sku: 'A1', brand: { name: 'Acme' }, offers: { price: '1299.50', priceCurrency: 'USD' } });
		expect(product).not.toHaveProperty('datePublished');
		expect(product).not.toHaveProperty('publisher');
		expect(node(buildSchema(page({ schemaType: 'Product', price: 'Call us', currency: 'USD' }), profile), 'Product').offers).toBeUndefined();
		expect(node(buildSchema(page({ schemaType: 'Service' }), local), 'Service')).toMatchObject({ provider: { '@id': 'https://acme.test/#organization' }, areaServed: 'Tampa Bay' });
	});
	it('reads prices in common formats', () => {
		expect(['12', '12.50', '12,50', '1,200', '€1,200.99', '', 'free'].map((p) => parsePrice(p))).toEqual(['12', '12.50', '12.50', '1200', '1200.99', null, null]);
	});
	it('signature ignores the modified date and the time of day published', () => {
		const sig = (o: Partial<PageInput>) => schemaSignature(buildSchema(page(o), profile));
		expect(sig({ modified: '2026-01-01' })).toBe(sig({ modified: '2026-02-01' }));
		expect(sig({ published: '2026-01-01T10:00:00Z' })).toBe(sig({ published: '2026-01-01T10:00:05Z' }));
		expect(sig({ published: '2026-01-02' })).not.toBe(sig({ published: '2026-01-01' }));
		expect(sig({ title: 'Other' })).not.toBe(sig({}));
	});
});

describe('score', () => {
	const check = (p: PageInput, id: string) => scorePage(p, profile).checks.find((c) => c.id === id);
	it('gives 100 to a page that passes everything and near 0 to an empty one', () => {
		const opening = `<p>${'Sharpen the chisel on a flat stone at a steady angle. '.repeat(3)}</p>`;
		const body = `<p>${'word '.repeat(400)}<a href="https://source.test">source</a> <a href="/blog">more</a></p><ul><li>a</li><li>b</li></ul>`;
		const full = page({ content: [opening + FAQ + body], imageUrl: 'https://a.test/i.png', author: { name: 'Jo', jobTitle: 'Joiner', bio: 'Makes things.' }, published: '2026-01-01' });
		expect(scorePage(full, profile).checks.filter((c) => !c.pass)).toEqual([]);
		expect(scorePage(full, profile).score).toBe(100);
		expect(scorePage(page({ title: '', description: '' }), { name: '', url: '' }).score).toBe(0);
	});
	it('marks filler openings, skipped levels and body H1s', () => {
		expect(check(page({ content: ['<p>Welcome to our blog, where we talk about a great many things every single week of the year for you.</p>'] }), 'opening')!.earned).toBe(0);
		expect(check(page({ content: ['<h2>a</h2><h4>b</h4>'] }), 'order')!.pass).toBe(false);
		expect(check(page({ content: ['<h1>a</h1>'] }), 'order')!.detail).toContain('H1');
	});
	it('only scores alt text when there are images, and authors on articles', () => {
		expect(check(page(), 'alt')).toBeUndefined();
		expect(check(page({ content: ['<img alt="A"><img alt="">'] }), 'alt')!.earned).toBe(2.5);
		expect(check(page({ schemaType: 'WebPage' }), 'author')).toBeUndefined();
	});
	it('does not count links to the same site as sources', () => {
		expect(check(page({ content: ['<a href="https://www.acme.test/x">x</a><a href="/y">y</a>'] }), 'sources')!.pass).toBe(false);
	});
});

describe('files', () => {
	it('puts every crawler in exactly one robots.txt group', () => {
		const txt = buildRobots(['GPTBot', 'CCBot'], 'https://acme.test/');
		const [allowed, blocked] = txt.split('# AI crawlers blocked');
		for (const b of AI_BOTS) expect(txt.split('\n').filter((l) => l === `User-agent: ${b.slug}`)).toHaveLength(1);
		expect(blocked).toContain('User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /');
		expect(allowed).not.toContain('GPTBot');
		expect(txt.trimEnd().endsWith('Sitemap: https://acme.test/sitemap.xml')).toBe(true);
	});
	it('writes a valid sitemap with escaped, unique URLs', () => {
		const p = { title: 'A', url: 'https://acme.test/a?x=1&y=2', description: '', group: 'Posts', modified: '2026-01-02T03:04:05Z' };
		const { text, left } = buildSitemap(profile, [p, p]);
		const doc = new DOMParser().parseFromString(text, 'application/xml');
		expect(doc.querySelector('parsererror')).toBeNull();
		expect([...doc.querySelectorAll('loc')].map((l) => l.textContent)).toEqual(['https://acme.test/', p.url]);
		expect(doc.querySelector('lastmod')!.textContent).toBe('2026-01-02');
		expect(left).toBe(0);
	});
	it('writes llms-full.txt as Markdown and stops at the size limit', () => {
		const { blocks } = parseContent(['<h2>Q</h2><p>Text</p><ul><li>a</li><li>b</li></ul><table><tr><td>1</td><td>2</td></tr></table>']);
		expect(toMarkdown(blocks)).toBe('## Q\n\nText\n\n- a\n- b\n\n1 | 2');
		const big = Array.from({ length: 5 }, (_, i) => ({ title: `P${i}`, url: 'https://a.test', description: '', group: 'x', markdown: 'é'.repeat(100_000) }));
		const { text, left } = buildLlmsFull(profile, big);
		expect(left).toBe(2);
		expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(MAX_FILE_BYTES);
	});
	it('writes grouped, single-line llms.txt entries', () => {
		expect(buildLlmsTxt(profile, [{ title: 'A [b]', url: 'https://acme.test/a', description: 'x\ny', group: 'Posts' }]))
			.toBe('# Acme\n\n> Tools\n\n## Posts\n\n- [A \\[b\\]](https://acme.test/a): x y\n');
	});
});
