import { expect, it } from 'vitest';
import { detectMapping } from '../src/shared/mapping.js';
import { plainText } from '../src/server/content.js';
import { overlay } from '../src/server/overlay.js';
import { analyze, personName, relatedDocs, type PageContext } from '../src/server/page.js';
import { treeFor, toPopulate } from '../src/server/populate.js';
import { mergeMapping, toSettings } from '../src/server/settings.js';
import type { Item } from '../src/types.js';
import { all, blocks, models } from './fixtures.js';

const UID = 'api::article.article';
const map = detectMapping(all[UID]!, models);
const settings = toSettings({ profile: { name: 'Acme', url: 'https://acme.test' }, assetsUrl: 'https://cms.test', types: { [UID]: {} } }, [UID]);
const context = (more: Partial<PageContext> = {}): PageContext => ({ models, settings, map, pages: [UID], locale: '', status: 'published', ...more });
const at = '2026-01-02T10:00:00.000Z';
const item = (more: Item = {}): Item => ({ id: 1, documentId: 'a1', title: 'A title', slug: 'a-title', createdAt: at, updatedAt: at, publishedAt: at, body: blocks, ...more });
const graph = (a: ReturnType<typeof analyze>) => (a.schema?.['@graph'] ?? []) as Item[];
const types = (a: ReturnType<typeof analyze>) => graph(a).map((n) => n['@type']);

it('reads the Blocks editor', () => {
	const { content } = analyze(context(), item());
	expect(content.blocks).toEqual([
		{ type: 'paragraph', text: 'A short answer with a link.' },
		{ type: 'heading', level: 2, text: 'What is it?' },
		{ type: 'paragraph', text: 'It is a thing.' },
		{ type: 'list', items: ['One', 'Nested', 'Two'], text: 'One, Nested, Two' },
		{ type: 'image', alt: null },
		{ type: 'paragraph', text: 'Quoted.' },
		{ type: 'paragraph', text: 'npm i' },
	]);
	expect(content.links).toEqual(['https://other.test']);
	expect(plainText(blocks.slice(1, 3))).toBe('What is it? It is a thing.');
});

const zone = [
	{ __component: 'page.text', id: 1, heading: 'Why us', body: '**Because** we care.\n\n### Detail\n\nMore.', icon: 'star' },
	{ __component: 'page.features', id: 1, items: [{ id: 1, label: 'Fast' }, { id: 2, label: 'Free' }] },
	{ __component: 'page.faqs', id: 1, title: 'Questions', items: [{ id: 1, answer: 'Yes, all of it is free.', question: 'Is it free?' }], faqs: [{ id: 9, documentId: 'f1', publishedAt: at, question: 'Is it fast?', answer: 'Very fast on every page.' }] },
];
it('walks components, dynamic zones and related questions', () => {
	const a = analyze(context(), item({ body: null, sections: zone }));
	expect(a.content.blocks.map((b) => ('text' in b ? b.text : ''))).toEqual(['Why us', 'Because we care.', 'Detail', 'More.', 'Fast, Free', 'Questions', 'Is it fast?', 'Very fast on every page.', 'Is it free?', 'Yes, all of it is free.']);
	expect(a.sources).toEqual(['api::faq.faq']);
	expect(types(a)).toContain('FAQPage');
});
it('leaves out related content that may not be used', () => {
	const a = analyze(context({ uses: () => false }), item({ body: null, sections: zone }));
	expect(JSON.stringify(a.content.blocks)).not.toContain('Very fast');
	expect(types(a)).not.toContain('FAQPage');
});
it('uses the version of related content that belongs to the page', () => {
	const attribute = all['page.faqs']!.attributes.faqs!;
	const docs = [{ documentId: 'f', id: 1, publishedAt: null }, { documentId: 'f', id: 2, publishedAt: at }];
	expect(relatedDocs(context(), attribute, docs).map((d) => d.id)).toEqual([2]);
	expect(relatedDocs(context({ status: 'draft' }), attribute, docs).map((d) => d.id)).toEqual([1]);
});

it('builds the page from SEO fields, author and images, and never publishes an email', () => {
	const a = analyze(context(), item({ seo: { id: 1, metaTitle: 'SEO title', metaDescription: 'SEO text' }, cover: { url: '/uploads/a.png' }, author: { id: 1, documentId: 'p', name: 'Ann', email: 'ann@acme.test', jobTitle: 'Editor', linkedin: 'https://linkedin.com/in/ann' } }));
	expect(a.meta).toEqual({ title: 'SEO title', description: 'SEO text', url: 'https://acme.test/articles/a-title', image: 'https://cms.test/uploads/a.png' });
	expect(a.page.author).toMatchObject({ name: 'Ann', jobTitle: 'Editor', sameAs: ['https://linkedin.com/in/ann'] });
	expect(JSON.stringify(a.schema)).not.toContain('ann@acme.test');
	expect(graph(a).find((n) => n['@type'] === 'Article')?.headline).toBe('A title');
	expect(personName({ username: 'ann@acme.test' })).toBe('');
});
it('keeps the signature when only the modified date changes', () => {
	const first = analyze(context(), item());
	expect(analyze(context(), item({ updatedAt: '2026-05-05T00:00:00.000Z' })).signature).toBe(first.signature);
	expect(analyze(context(), item({ title: 'Another' })).signature).not.toBe(first.signature);
});
it('has no schema without a complete address', () => {
	expect(analyze(context(), item({ slug: null })).schema).toBeNull();
});

it('loads only what the mapping needs', () => {
	const tree = toPopulate(treeFor(models, map, [UID], 'all'));
	expect(tree).not.toHaveProperty('category');
	expect(tree).not.toHaveProperty('related');
	expect(tree.sections).toMatchObject({ on: { 'page.text': true, 'page.faqs': { populate: { faqs: true, items: true } } } });
	expect(toPopulate(treeFor(models, { ...map, urlTemplate: '/{{category.slug}}/{{slug}}' }, [UID], 'url'))).toEqual({ category: true });
});

const load = async (_: string, documentId: string) => ({ id: 50, documentId, name: 'New person' });
const lay = (form: Item, stored: Item | null) => overlay(models, UID, form, stored, treeFor(models, map, [UID], 'all'), load);
it('puts unsaved changes over the saved item', async () => {
	const stored = item({ author: { id: 1, documentId: 'p', name: 'Ann' }, sections: zone, seo: { id: 3, metaTitle: 'Old', metaDescription: 'Kept' } });
	const same = await lay({ title: 'New', author: { connect: [], disconnect: [] } }, stored);
	expect(same).toMatchObject({ title: 'New', slug: 'a-title', author: { name: 'Ann' } });
	expect((await lay({ author: { connect: [], disconnect: [{ id: 1 }] } }, stored)).author).toBeNull();
	expect((await lay({ author: { connect: [{ id: 50, apiData: { id: 50, documentId: 'q' } }], disconnect: [] } }, stored)).author).toMatchObject({ name: 'New person' });
	expect((await lay({ seo: { id: 3, metaTitle: 'New' } }, stored)).seo).toMatchObject({ metaTitle: 'New', metaDescription: 'Kept' });
	expect((await lay({ seo: null }, stored)).seo).toBeNull();
	// Rows keep the relations the form does not send, and new rows start empty.
	const sections = (await lay({ sections: [{ __component: 'page.faqs', id: 1, title: 'Renamed', faqs: { connect: [], disconnect: [] } }, { __component: 'page.text', heading: 'Added' }] }, stored)).sections as Item[];
	expect(sections[0]).toMatchObject({ __component: 'page.faqs', title: 'Renamed', faqs: [{ question: 'Is it fast?' }] });
	expect(sections[1]).toEqual({ __component: 'page.text', heading: 'Added' });
	expect(sections).toHaveLength(2);
});

it('cleans settings and lets an empty choice win over the guess', () => {
	const s = toSettings({ profile: { name: ' A ', url: 'javascript:alert(1)', sameAs: ['x', ''] }, types: { [UID]: { author: '', title: 5, evil: 1 }, 'api::gone.gone': {} }, blockedBots: ['GPTBot', 'nope'], extra: 1 }, [UID]);
	expect(s).toMatchObject({ profile: { name: 'A', url: '', sameAs: ['x'] }, blockedBots: ['GPTBot'] });
	expect(s.types).toEqual({ [UID]: { author: null, title: null } });
	expect(mergeMapping(map, s.types[UID])).toMatchObject({ author: undefined, title: '', description: 'description' });
	expect(toSettings(null, [])).toMatchObject({ types: {}, blockedBots: [], assetsUrl: '' });
});
