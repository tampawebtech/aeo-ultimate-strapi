import type { Core } from '@strapi/strapi';
import type { Attribute, Model, Models } from '../types.js';

/** Strapi keeps these for itself. */
const INTERNAL = ['createdAt', 'updatedAt', 'publishedAt', 'createdBy', 'updatedBy', 'locale', 'localizations', 'documentId', 'strapi_stage', 'strapi_assignee'];

interface Schema {
	uid: string;
	kind?: string;
	modelType?: string;
	info?: { displayName?: string; singularName?: string; pluralName?: string };
	options?: { draftAndPublish?: boolean; privateAttributes?: string[] };
	pluginOptions?: { i18n?: { localized?: boolean }; 'content-manager'?: { visible?: boolean } };
	attributes: Record<string, Attribute & { private?: boolean }>;
}

const caches = new WeakMap<object, Map<string, Model | undefined>>();

/**
 * Content types and components, without anything that must stay private. The rest of the plugin only knows the
 * fields listed here, so a private field can never reach the schema or the public files.
 */
export function modelsOf(strapi: Core.Strapi): Models {
	const cache = caches.get(strapi) ?? new Map<string, Model | undefined>();
	caches.set(strapi, cache);
	return (uid) => {
		if (cache.has(uid)) return cache.get(uid);
		const schema = ((strapi.contentTypes as unknown as Record<string, Schema>)[uid] ?? (strapi.components as unknown as Record<string, Schema>)[uid]) as Schema | undefined;
		const hidden = [...((strapi.config.get('api.responses.privateAttributes', []) as string[]) ?? []), ...(schema?.options?.privateAttributes ?? [])];
		const model: Model | undefined = schema && {
			uid,
			apiName: (schema.kind === 'singleType' ? schema.info?.singularName : schema.info?.pluralName) ?? uid,
			label: schema.info?.displayName ?? uid,
			single: schema.kind === 'singleType',
			drafts: !!schema.options?.draftAndPublish,
			localized: !!schema.pluginOptions?.i18n?.localized,
			attributes: Object.fromEntries(Object.entries(schema.attributes).filter(([name, a]) => !INTERNAL.includes(name) && !a.private && a.type !== 'password' && !hidden.includes(name))),
		};
		cache.set(uid, model);
		return model;
	};
}

/** Content types that could be pages: the project's own ones that editors can see. */
export const pageCandidates = (strapi: Core.Strapi): string[] =>
	Object.entries(strapi.contentTypes as unknown as Record<string, Schema>)
		.filter(([uid, s]) => uid.startsWith('api::') && s.pluginOptions?.['content-manager']?.visible !== false)
		.map(([uid]) => uid);
