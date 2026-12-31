import { countWords, extractFaq, isQuestion, parseContent } from './content.js';
import { MIN_FAQ } from './schema.js';
import type { PageInput, ParsedContent, SiteProfile } from './types.js';

export interface Check {
	id: string;
	group: 'Answers' | 'Structure' | 'Metadata' | 'Trust';
	label: string;
	earned: number;
	possible: number;
	pass: boolean;
	/** What was found, or what to do about it. */
	detail: string;
}

export interface ScoreResult {
	score: number;
	words: number;
	faqCount: number;
	checks: Check[];
}

const FILLER = /^(welcome to|in this (article|post|guide|blog)|in today['’]s|are you looking|have you ever|let['’]s (dive|explore|take a look)|when it comes to)/i;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Score one item out of 100. Checks that cannot apply (alt text on a page with
 * no images) are left out, and the total is scaled to what was possible.
 */
export function scorePage(page: PageInput, profile: SiteProfile, content: ParsedContent = parseContent(page.content)): ScoreResult {
	const { blocks, links, words } = content;
	const checks: Check[] = [];
	const add = (group: Check['group'], id: string, label: string, possible: number, ratio: number, good: string, fix: string) => {
		const earned = Math.round(possible * Math.min(1, Math.max(0, ratio)) * 10) / 10;
		const pass = earned >= possible;
		checks.push({ id, group, label, earned, possible, pass, detail: pass ? good : fix });
	};

	const headings = blocks.filter((b) => b.type === 'heading');
	const first = blocks.find((b) => b.type === 'paragraph');
	const firstWords = first ? countWords(first.text) : 0;
	const faq = extractFaq(blocks);
	const questions = headings.filter((h) => isQuestion(h.text)).length;

	// Answers
	const filler = !!first && FILLER.test(first.text);
	const openingOk = firstWords >= 20 && firstWords <= 80 && !filler;
	add('Answers', 'opening', 'Answer-first opening', 15, openingOk ? 1 : first && !filler && firstWords >= 10 ? 0.5 : 0,
		`The opening paragraph is ${firstWords} words, short enough to quote.`,
		!first ? 'Start with a paragraph that answers the main question directly.'
			: filler ? 'The opening is an introduction. Lead with the answer instead.'
			: `The opening paragraph is ${firstWords} words. Aim for 20 to 80 that answer the main question.`);
	add('Answers', 'questions', 'Question headings', 10, questions / 2,
		`${questions} headings are phrased as questions.`,
		`${questions} of the 2 suggested headings are phrased the way people ask.`);
	add('Answers', 'faq', 'Questions with answers', 10, faq.length / MIN_FAQ,
		`${faq.length} question and answer pairs found. They are added as FAQ schema.`,
		`Add ${MIN_FAQ} or more headings ending in a question mark, each followed by its answer.`);
	add('Answers', 'lists', 'List or table', 5, blocks.some((b) => b.type === 'table' || (b.type === 'list' && b.items.length >= 2)) ? 1 : 0,
		'Has a list or table that is easy to extract.',
		'Put steps, options or comparisons in a list or table.');

	// Structure
	const wantedHeadings = Math.max(2, Math.floor(words / 400));
	const sections = headings.filter((h) => h.level >= 2).length;
	add('Structure', 'headings', 'Section headings', 10, sections / wantedHeadings,
		`${count(sections, 'section heading')}.`, `${count(sections, 'section heading')} for ${words} words. Aim for at least ${wantedHeadings}.`);
	let previous = 1;
	let skipped = false;
	for (const h of headings) {
		if (h.level > previous + 1) skipped = true;
		previous = h.level;
	}
	const bodyH1 = headings.some((h) => h.level === 1);
	add('Structure', 'order', 'Heading order', 5, headings.length && !skipped && !bodyH1 ? 1 : 0,
		'Headings are nested in order.',
		!headings.length ? 'No headings yet.'
			: bodyH1 ? 'The content has an H1. The page title is normally the H1, so start sections at H2.'
			: 'A heading level is skipped, for example H2 to H4.');
	add('Structure', 'depth', 'Enough depth', 10, words / 400,
		`${words} words.`, `${words} words. Under 400 is often too thin to be used as a source.`);

	// Metadata
	const title = page.title.length;
	add('Metadata', 'title', 'Title length', 8, title >= 15 && title <= 65 ? 1 : title ? 0.5 : 0,
		`${title} characters.`, title ? `${title} characters. Aim for 15 to 65.` : 'No title.');
	const desc = page.description.length;
	add('Metadata', 'description', 'Description', 8, desc >= 70 && desc <= 165 ? 1 : desc ? 0.5 : 0,
		`${desc} characters.`, desc ? `${desc} characters. Aim for 70 to 165.` : 'No description.');
	add('Metadata', 'image', 'Main image', 4, page.imageUrl ? 1 : 0, 'Image set.', 'No main image set.');
	const images = blocks.filter((b) => b.type === 'image');
	if (images.length) {
		const described = images.filter((i) => i.alt?.trim()).length;
		add('Metadata', 'alt', 'Image alt text', 5, described / images.length,
			'Every content image has alt text.',
			`Content images without alt text: ${images.length - described} of ${images.length}.`);
	}

	// Trust
	const isArticle = /Article|BlogPosting/.test(page.schemaType);
	if (isArticle) {
		add('Trust', 'author', 'Named author', 4, page.author ? 1 : 0, `By ${page.author?.name}.`, 'No author found for this item.');
		const details = [page.author?.jobTitle, page.author?.bio, page.author?.url || page.author?.sameAs?.length].filter(Boolean).length;
		add('Trust', 'authorDetails', 'Author details', 3, details / 2,
			'The author has a role, bio or profile link.',
			page.author ? 'Give the author a job title, a bio or a profile link. This needs an author collection, not a plain text name.' : 'Needs an author first.');
		add('Trust', 'date', 'Publish date', 3, page.published ? 1 : 0, 'Publish date set.', 'No publish date found for this item.');
	}
	if (page.schemaType === 'Product') {
		add('Trust', 'price', 'Price', 4, page.price && page.currency ? 1 : 0, `${page.price} ${page.currency}.`, 'No price or currency found. Check the price field in settings.');
	}
	let host = '';
	try {
		host = new URL(page.url || profile.url).hostname.replace(/^www\./, '');
	} catch {
		// No site URL yet: any absolute link counts as external.
	}
	const linkHost = (l: string) => {
		try {
			return /^https?:/i.test(l) ? new URL(l).hostname.replace(/^www\./, '') : /^\/(?!\/)/.test(l) ? host : null;
		} catch {
			return null;
		}
	};
	const internal = links.filter((l) => linkHost(l) === host).length;
	const external = links.filter((l) => linkHost(l) !== null && linkHost(l) !== host).length;
	add('Structure', 'internal', 'Links to your own pages', 3, internal ? 1 : 0,
		`${count(internal, 'link')} to your own pages.`, 'Link to a related page on your site.');
	add('Trust', 'sources', 'Links to sources', 5, external ? 1 : 0,
		`${count(external, 'link')} to other sites.`, 'Link to at least one outside source that backs up a claim.');
	const identity = [profile.name, profile.description, profile.logoUrl, profile.email || profile.phone, profile.sameAs?.length].filter(Boolean).length;
	add('Trust', 'company', 'Company profile', 5, identity / 5, 'Company profile complete.',
		`${identity} of 5 parts are filled in. An admin can finish it in AEO Ultimate settings.`);

	const earned = checks.reduce((s, c) => s + c.earned, 0);
	const possible = checks.reduce((s, c) => s + c.possible, 0);
	return { score: Math.round((earned / possible) * 100), words, faqCount: faq.length, checks };
}
