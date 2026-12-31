import type { Core } from '@strapi/strapi';
import type { Item } from '../types.js';
import { isObject } from './content.js';
import { defaultLocale, findRecords, visible } from './documents.js';
import { modelsOf } from './models.js';
import { getMapping, loadSettings } from './settings.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Route {
	method?: string;
	handler?: unknown;
	info?: { type?: string; apiName?: string; pluginName?: string };
}

/** The content type a REST route reads, or null when it is not one of Strapi's own find routes. */
export function readsType(route: Route | undefined): string | null {
	// Strapi fills in the type of a route after it asks which parameters the route takes.
	if (typeof route?.handler !== 'string' || (route.info?.type ?? 'content-api') !== 'content-api') return null;
	const match = /^(?:api::([\w-]+)\.)?([\w-]+)\.(find|findOne)$/.exec(route.handler.trim());
	const api = match?.[1] ?? route.info?.apiName;
	return match && api ? `api::${api}.${match[2]}` : null;
}

/**
 * Adds `aeo` to Strapi's own REST answers when a request has ?aeo=true. Strapi has already decided what this
 * visitor or token may read, so the schema follows the same permissions as the content.
 */
export function addToRest(strapi: Core.Strapi) {
	// New projects reject unknown parameters. Older versions of Strapi have no such check, and no function for it.
	(strapi.contentAPI as any).addQueryParams?.({ aeo: { schema: (z: any) => z.string().optional(), matchRoute: (route: Route) => route.method === 'GET' && !!readsType(route) } });

	strapi.server.use(async (ctx, next) => {
		await next();
		if (ctx.method !== 'GET' || ctx.query.aeo !== 'true' || ctx.query.status === 'draft' || ctx.status !== 200) return;
		const uid = readsType(ctx.state.route as Route | undefined);
		const body = ctx.body as unknown;
		if (!uid || !isObject(body)) return;
		const items = [body.data].flat().filter((d): d is Item => isObject(d) && typeof d.documentId === 'string');
		if (!items.length) return;
		try {
			const settings = await loadSettings(strapi);
			const model = modelsOf(strapi)(uid);
			if (!model || !getMapping(strapi, uid, settings)) return;
			const asked = typeof ctx.query.locale === 'string' && ctx.query.locale !== '*' ? ctx.query.locale : '';
			const fallback = model.localized ? asked || (await defaultLocale(strapi)) : '';
			const saved = await findRecords(strapi, uid, items.map((d) => d.documentId as string));
			const auth = strapi.get('auth') as { verify: (auth: unknown, config: unknown) => Promise<void> };
			const known = new Map<string, Promise<boolean>>();
			const canRead = (type: string) => {
				const answer = known.get(type) ?? auth.verify(ctx.state.auth, { scope: `${type}.find` }).then(() => true, () => false);
				known.set(type, answer);
				return answer;
			};
			for (const item of items) {
				const target = isObject(item.attributes) ? item.attributes : item;
				const language = model.localized ? (typeof target.locale === 'string' ? target.locale : fallback) : '';
				target.aeo = await visible(saved.find((r) => r.relatedId === item.documentId && r.language === language)?.value ?? null, canRead);
			}
		} catch (error) {
			strapi.log.error(`AEO Ultimate could not add schema to an API answer: ${error instanceof Error ? error.message : String(error)}`);
		}
	});
}
