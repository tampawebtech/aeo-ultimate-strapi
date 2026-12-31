import type { Attribute, Model, Models } from '../src/types.js';

const model = (uid: string, attributes: Record<string, Attribute>, more: Partial<Model> = {}): Model => ({ uid, apiName: `${uid.split('.').at(-1)}s`, label: uid, single: false, drafts: true, localized: false, attributes, ...more });

export const all: Record<string, Model> = Object.fromEntries(
	[
		model('api::article.article', {
			title: { type: 'string' },
			slug: { type: 'uid' },
			description: { type: 'text' },
			cover: { type: 'media' },
			author: { type: 'relation', relation: 'manyToOne', target: 'api::author.author' },
			category: { type: 'relation', relation: 'manyToOne', target: 'api::category.category' },
			related: { type: 'relation', relation: 'manyToMany', target: 'api::article.article' },
			body: { type: 'blocks' },
			sections: { type: 'dynamiczone', components: ['page.text', 'page.faqs', 'page.features'] },
			seo: { type: 'component', component: 'shared.seo' },
		}),
		model('api::author.author', { name: { type: 'string' }, email: { type: 'email' }, jobTitle: { type: 'string' }, photo: { type: 'media' }, linkedin: { type: 'string' } }, { drafts: false }),
		model('api::category.category', { name: { type: 'string' }, slug: { type: 'uid' } }, { drafts: false }),
		model('api::faq.faq', { question: { type: 'string' }, answer: { type: 'richtext' } }),
		model('page.text', { heading: { type: 'string' }, body: { type: 'richtext' }, icon: { type: 'string' } }),
		model('page.faqs', { title: { type: 'string' }, faqs: { type: 'relation', relation: 'oneToMany', target: 'api::faq.faq' }, items: { type: 'component', component: 'page.question', repeatable: true } }),
		model('page.question', { question: { type: 'string' }, answer: { type: 'text' } }),
		model('page.features', { items: { type: 'component', component: 'page.feature', repeatable: true } }),
		model('page.feature', { label: { type: 'string' } }),
		model('shared.seo', { metaTitle: { type: 'string' }, metaDescription: { type: 'text' }, metaImage: { type: 'media' } }),
	].map((m) => [m.uid, m]),
);
export const models: Models = (uid) => all[uid];

const t = (text: string, more = {}) => ({ type: 'text', text, ...more });
/** What Strapi's Blocks editor saves. */
export const blocks = [
	{ type: 'paragraph', children: [t('A '), t('short', { bold: true }), t(' answer with a '), { type: 'link', url: 'https://other.test', children: [t('link')] }, t('.')] },
	{ type: 'heading', level: 2, children: [t('What is it?')] },
	{ type: 'paragraph', children: [t('It is a thing.')] },
	{ type: 'list', format: 'unordered', children: [{ type: 'list-item', children: [t('One')] }, { type: 'list', format: 'unordered', children: [{ type: 'list-item', children: [t('Nested')] }] }, { type: 'list-item', children: [t('Two')] }] },
	{ type: 'image', image: { url: '/a.png', alternativeText: null, mime: 'image/png' }, children: [t('')] },
	{ type: 'quote', children: [t('Quoted.')] },
	{ type: 'code', children: [t('npm i')] },
	{ type: 'paragraph', children: [t('')] },
];
