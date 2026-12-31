import type { Core } from '@strapi/strapi';
import { toMarkdown } from '../engine/content.js';
import { buildLlmsFull, buildLlmsTxt, buildRobots, buildSitemap, type LlmsPage } from '../engine/files.js';
import { templatePaths } from '../shared/mapping.js';
import type { Item, Settings } from '../types.js';
import { findDocuments, localeFor, locales, pageContext } from './documents.js';
import { modelsOf } from './models.js';
import { isLive, pageUrl, readPage, readPageContent } from './page.js';
import { getMapping, loadSettings } from './settings.js';

/** A sitemap may hold 50,000 addresses. */
const MAX_PAGES = 50_000;
const MAX_FULL_BYTES = 5_000_000;
export const CACHE_SECONDS = 60;

export const FILES = { 'llms.txt': 'text/plain', 'llms-full.txt': 'text/plain', 'sitemap.xml': 'application/xml', 'robots.txt': 'text/plain' } as const;
export type FileName = keyof typeof FILES;

/** Content types that visitors can read without logging in, from the Public role of Users & Permissions. */
export async function publicTypes(strapi: Core.Strapi): Promise<(uid: string) => boolean> {
	if (!strapi.plugin('users-permissions')) return () => false;
	const rows = (await strapi.db.query('plugin::users-permissions.permission' as never).findMany({ where: { role: { type: 'public' } } as never })) as unknown as { action: string }[];
	const actions = new Set(rows.map((r) => r.action));
	return (uid) => actions.has(`${uid}.find`);
}

/** What the files may show: what the Public role can read, and what the settings say the site shows anyway. */
export async function listed(strapi: Core.Strapi, settings: Settings): Promise<(uid: string) => boolean> {
	const isPublic = await publicTypes(strapi);
	return (uid) => !!settings.types[uid]?.ignoreReadAccess || isPublic(uid);
}

async function build(strapi: Core.Strapi, file: FileName, asked?: string): Promise<string> {
	const settings = await loadSettings(strapi);
	const { profile } = settings;
	if (file === 'robots.txt') return buildRobots(settings.blockedBots, profile.url, settings.sitemapUrl);

	const show = await listed(strapi, settings);
	const models = modelsOf(strapi);
	const pages: LlmsPage[] = [];
	const batch = file === 'llms-full.txt' ? 50 : 200;
	for (const uid of Object.keys(settings.types)) {
		const map = getMapping(strapi, uid, settings);
		const model = models(uid);
		if (!map || !model || !show(uid)) continue;
		// The sitemap lists every language when addresses contain the locale.
		const every = file === 'sitemap.xml' && !asked && model.localized && templatePaths(map.urlTemplate).includes('locale');
		const languages = every ? (await locales(strapi)).map((l) => l.code) : [await localeFor(strapi, uid, asked)];
		for (const locale of languages) {
			const ctx = pageContext(strapi, settings, map, { locale, uses: show });
			for (let start = 0; start < MAX_PAGES; start += batch) {
				const items: Item[] = await findDocuments(strapi, map, settings, { status: 'published', locale, parts: file === 'sitemap.xml' ? 'url' : file === 'llms.txt' ? 'page' : 'all', start, limit: batch });
				for (const item of items) {
					if (!isLive(item, map)) continue;
					if (file === 'sitemap.xml') {
						const url = pageUrl(ctx, item);
						if (url) pages.push({ url, modified: String(item.updatedAt ?? ''), title: '', description: '', group: uid });
						continue;
					}
					const { page, headline } = readPage(ctx, item);
					if (!headline || !page.url) continue;
					const markdown = file === 'llms-full.txt' ? toMarkdown(readPageContent(ctx, item).blocks) : undefined;
					pages.push({ title: headline, url: page.url, description: page.description, group: model.label, modified: page.modified ?? page.published, markdown });
				}
				if (items.length < batch) break;
			}
		}
	}
	if (file === 'llms.txt') return buildLlmsTxt(profile, pages);
	return file === 'llms-full.txt' ? buildLlmsFull(profile, pages, MAX_FULL_BYTES).text : buildSitemap(profile, pages.slice(0, MAX_PAGES - 1), 45_000_000).text;
}

const caches = new WeakMap<object, Map<string, { until: number; text: Promise<string> }>>();

export const clearFiles = (strapi: Core.Strapi) => void caches.get(strapi)?.clear();

/** These addresses are public, so a file is built at most once a minute however often it is requested. */
export async function siteFile(strapi: Core.Strapi, file: FileName, asked?: string): Promise<string> {
	// Only real languages, or every made-up one would get its own copy in the cache.
	const locale = asked && (await locales(strapi)).some((l) => l.code === asked) ? asked : undefined;
	const cache = caches.get(strapi) ?? new Map<string, { until: number; text: Promise<string> }>();
	caches.set(strapi, cache);
	const key = `${file}:${locale ?? ''}`;
	const known = cache.get(key);
	if (known && known.until > Date.now()) return known.text;
	const text = build(strapi, file, locale);
	cache.set(key, { until: Date.now() + CACHE_SECONDS * 1000, text });
	text.catch(() => cache.delete(key));
	return text;
}
