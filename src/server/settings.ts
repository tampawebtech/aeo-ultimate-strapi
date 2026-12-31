import type { Core } from '@strapi/strapi';
import { AI_BOTS } from '../engine/files.js';
import { BUSINESS_TYPES, SCHEMA_TYPES, type BusinessType, type SiteProfile } from '../engine/types.js';
import { detectMapping } from '../shared/mapping.js';
import { PLUGIN_ID, type Item, type MappingOverride, type PageMapping, type Settings, type TypeSettings } from '../types.js';
import { isObject } from './content.js';
import { modelsOf, pageCandidates } from './models.js';

const store = (strapi: Core.Strapi) => strapi.store({ type: 'plugin', name: PLUGIN_ID });

const str = (value: unknown, max = 2000) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);
const web = (value: unknown) => {
	const s = str(value);
	return s && /^https?:\/\/[^\s/]+\S*$/i.test(s) ? s : undefined;
};
const list = (value: unknown) => (Array.isArray(value) ? value : []).flatMap((v) => str(v) ?? []).slice(0, 200);

const PATHS = ['title', 'metaTitle', 'description', 'metaDescription', 'image', 'metaImage', 'author', 'published', 'price', 'sku', 'brand', 'status'] as const;
const TEXTS = ['urlTemplate', 'homeSlug', 'currency', 'statusValue'] as const;

function toType(value: Item): TypeSettings {
	const out: Item = {};
	for (const key of [...PATHS, ...TEXTS]) if (value[key] !== undefined) out[key] = str(value[key]) ?? null;
	if (Array.isArray(value.content)) out.content = list(value.content);
	if (SCHEMA_TYPES.includes(value.schemaType as never)) out.schemaType = value.schemaType;
	if (value.ignoreReadAccess === true) out.ignoreReadAccess = true;
	return out as TypeSettings;
}

/** Any stored or received value in the shape the engine wants. Unknown keys and wrong types are dropped. */
export function toSettings(value: unknown, known: string[]): Settings {
	const saved = isObject(value) ? value : {};
	const p = isObject(saved.profile) ? saved.profile : {};
	const profile: SiteProfile = {
		name: str(p.name) ?? '',
		url: web(p.url) ?? '',
		description: str(p.description),
		logoUrl: web(p.logoUrl),
		email: str(p.email),
		phone: str(p.phone),
		sameAs: list(p.sameAs),
		businessType: BUSINESS_TYPES.includes(p.businessType as BusinessType) ? (p.businessType as BusinessType) : undefined,
		street: str(p.street),
		city: str(p.city),
		region: str(p.region),
		postalCode: str(p.postalCode),
		country: str(p.country),
		openingHours: list(p.openingHours),
		priceRange: str(p.priceRange),
		areaServed: str(p.areaServed),
	};
	const types = isObject(saved.types) ? saved.types : {};
	return {
		profile,
		assetsUrl: web(saved.assetsUrl) ?? '',
		types: Object.fromEntries(Object.entries(types).flatMap(([uid, t]) => (known.includes(uid) && isObject(t) ? [[uid, toType(t)]] : []))),
		blockedBots: list(saved.blockedBots).filter((b) => AI_BOTS.some((bot) => bot.slug === b)),
		sitemapUrl: web(saved.sitemapUrl) ?? '',
	};
}

export async function loadSettings(strapi: Core.Strapi): Promise<Settings> {
	return toSettings(await store(strapi).get({ key: 'settings' }), pageCandidates(strapi));
}

export async function saveSettings(strapi: Core.Strapi, value: unknown): Promise<Settings> {
	const settings = toSettings(value, pageCandidates(strapi));
	await store(strapi).set({ key: 'settings', value: settings });
	return settings;
}

/** The guess, then what was chosen in settings. An empty choice there is null and means "none". */
export function mergeMapping(base: PageMapping, override: MappingOverride | undefined): PageMapping {
	const merged: Item = { ...base };
	for (const [key, value] of Object.entries(override ?? {})) if (value !== undefined) merged[key] = value ?? undefined;
	return { ...(merged as unknown as PageMapping), collection: base.collection, urlTemplate: (merged.urlTemplate as string) ?? '', title: (merged.title as string) ?? '', content: Array.isArray(merged.content) ? (merged.content as string[]) : [] };
}

export function defaultMapping(strapi: Core.Strapi, uid: string): PageMapping | null {
	const models = modelsOf(strapi);
	const model = models(uid);
	return model ? detectMapping(model, models) : null;
}

/** Null when the content type is not one of the pages. */
export function getMapping(strapi: Core.Strapi, uid: string, settings: Settings): PageMapping | null {
	const own = settings.types[uid];
	const base = own && defaultMapping(strapi, uid);
	return base ? mergeMapping(base, own) : null;
}
