import type { SiteProfile } from './types.js';

export type BotCategory = 'search' | 'agent' | 'training';
export interface AiBot {
	slug: string;
	company: string;
	desc: string;
	category: BotCategory;
}

const bot = (slug: string, company: string, desc: string, category: BotCategory): AiBot => ({ slug, company, desc, category });

/** Same list as AEO Ultimate Pro for Framer. */
export const AI_BOTS: AiBot[] = [
	bot('OAI-SearchBot', 'OpenAI', 'ChatGPT search index', 'search'),
	bot('Claude-SearchBot', 'Anthropic', 'Claude search index', 'search'),
	bot('PerplexityBot', 'Perplexity', 'Perplexity search index', 'search'),
	bot('Google-Extended', 'Google', 'Gemini training and grounding (not Google Search)', 'search'),
	bot('Applebot', 'Apple', 'Siri and Spotlight search', 'search'),
	bot('Meta-WebIndexer', 'Meta', 'Meta AI search index', 'search'),
	bot('YouBot', 'You.com', 'AI search index', 'search'),
	bot('iaskspider', 'iAsk.ai', 'AI search', 'search'),
	bot('PetalBot', 'Huawei', 'Petal search', 'search'),
	bot('ChatGPT-User', 'OpenAI', 'Fetches pages when a ChatGPT user asks', 'agent'),
	bot('Claude-User', 'Anthropic', 'Fetches pages when a Claude user asks', 'agent'),
	bot('Perplexity-User', 'Perplexity', 'Fetches pages when a Perplexity user asks', 'agent'),
	bot('Google-Agent', 'Google', 'Gemini browsing agent (may ignore robots.txt)', 'agent'),
	bot('Google-NotebookLM', 'Google', 'NotebookLM sources (may ignore robots.txt)', 'agent'),
	bot('Meta-ExternalFetcher', 'Meta', 'Fetches pages when a Meta AI user asks (may ignore robots.txt)', 'agent'),
	bot('GPTBot', 'OpenAI', 'Model training crawler', 'training'),
	bot('ClaudeBot', 'Anthropic', 'Model training crawler', 'training'),
	bot('GoogleOther', 'Google', 'Research and one-off crawls (not Google Search)', 'training'),
	bot('Meta-ExternalAgent', 'Meta', 'Model training and indexing', 'training'),
	bot('Applebot-Extended', 'Apple', 'Apple AI training', 'training'),
	bot('Bytespider', 'ByteDance', 'TikTok and Doubao AI training', 'training'),
	bot('CCBot', 'Common Crawl', 'Open dataset used to train many models', 'training'),
	bot('Amazonbot', 'Amazon', 'Alexa and Amazon AI', 'training'),
	bot('Diffbot', 'Diffbot', 'AI knowledge graph', 'training'),
	bot('cohere-ai', 'Cohere', 'AI training crawler', 'training'),
	bot('Omgilibot', 'Webz.io', 'Training dataset collector', 'training'),
];

/** robots.txt with one group for the allowed AI crawlers and one for the blocked ones. */
export function buildRobots(blocked: string[], siteUrl: string, sitemapUrl?: string): string {
	const deny = AI_BOTS.filter((b) => blocked.includes(b.slug));
	const allow = AI_BOTS.filter((b) => !blocked.includes(b.slug));
	const lines = ['User-agent: *', 'Allow: /', ''];
	if (allow.length) lines.push('# AI crawlers allowed', ...allow.map((b) => `User-agent: ${b.slug}`), 'Allow: /', '');
	if (deny.length) lines.push('# AI crawlers blocked', ...deny.map((b) => `User-agent: ${b.slug}`), 'Disallow: /', '');
	const sitemap = sitemapUrl?.trim() || (siteUrl ? `${siteUrl.replace(/\/+$/, '')}/sitemap.xml` : '');
	if (sitemap) lines.push(`Sitemap: ${sitemap}`);
	return `${lines.join('\n').trimEnd()}\n`;
}

export interface LlmsPage {
	title: string;
	url: string;
	description: string;
	group: string;
	/** ISO date. */
	modified?: string;
	markdown?: string;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** llms.txt: site name, summary, then one linked section per collection. */
export function buildLlmsTxt(profile: SiteProfile, pages: LlmsPage[]): string {
	const lines = [`# ${oneLine(profile.name) || 'Website'}`, ''];
	if (profile.description) lines.push(`> ${oneLine(profile.description)}`, '');
	const groups = new Map<string, LlmsPage[]>();
	for (const page of pages) groups.set(page.group, [...(groups.get(page.group) ?? []), page]);
	for (const [group, items] of groups) {
		lines.push(`## ${group}`, '');
		for (const p of items) {
			const title = oneLine(p.title).replace(/[[\]]/g, '\\$&');
			lines.push(`- [${title}](${p.url})${p.description ? `: ${oneLine(p.description)}` : ''}`);
		}
		lines.push('');
	}
	return `${lines.join('\n').trimEnd()}\n`;
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Default size limit for a generated file. */
export const MAX_FILE_BYTES = 800_000;

/** Joins parts until the size limit, and says how many were left out. */
function capped(head: string, parts: string[], tail = '', max = MAX_FILE_BYTES): { text: string; left: number } {
	let size = bytes(head) + bytes(tail);
	let used = 0;
	for (const part of parts) {
		size += bytes(part);
		if (size > max) break;
		used++;
	}
	return { text: head + parts.slice(0, used).join('') + tail, left: parts.length - used };
}

/** llms-full.txt: the same pages with their full text. */
export function buildLlmsFull(profile: SiteProfile, pages: LlmsPage[], max?: number) {
	const summary = profile.description ? `> ${oneLine(profile.description)}\n\n` : '';
	return capped(
		`# ${oneLine(profile.name) || 'Website'}\n\n${summary}`,
		pages.map((p) => `# ${oneLine(p.title)}\n\nURL: ${p.url}\n${p.modified ? `Last updated: ${p.modified.slice(0, 10)}\n` : ''}\n${p.markdown || oneLine(p.description)}\n\n---\n\n`),
		'',
		max,
	);
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function buildSitemap(profile: SiteProfile, pages: LlmsPage[], max?: number) {
	const home = profile.url ? `${profile.url.replace(/\/+$/, '')}/` : '';
	const entries = new Map<string, string | undefined>(home ? [[home, undefined]] : []);
	for (const p of pages) entries.set(p.url, p.modified);
	return capped(
		'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n',
		[...entries].map(([url, modified]) => `  <url><loc>${xml(url)}</loc>${modified ? `<lastmod>${modified.slice(0, 10)}</lastmod>` : ''}</url>\n`),
		'</urlset>\n',
		max,
	);
}
