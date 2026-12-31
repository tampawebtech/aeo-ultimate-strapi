import type { Core } from '@strapi/strapi';
import { randomBytes } from 'node:crypto';
import type { JsonLd, SchemaType } from '../engine/types.js';
import { PAGE_UID, type Item, type PageMapping, type Settings } from '../types.js';
import { clearFiles } from './files.js';
import { modelsOf } from './models.js';
import { analyze, validType, type Analysis, type PageContext, type PageMeta } from './page.js';
import { toPopulate, treeFor } from './populate.js';
import { getMapping, loadSettings } from './settings.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** What is stored for one item in one language. It describes the live version, never a draft. */
export interface PageRecord {
	id?: number;
	contentType: string;
	relatedId: string;
	/** Empty for content without languages. */
	language: string;
	/** The type an editor picked for this item. */
	schemaType: SchemaType | null;
	value: { schema: JsonLd; meta: PageMeta; sources: string[] } | null;
	score: number | null;
	signature: string | null;
}

export const documents = (strapi: Core.Strapi, uid: string) => strapi.documents(uid as never) as any;
const records = (strapi: Core.Strapi) => strapi.db.query(PAGE_UID as never) as any;

export function pageContext(strapi: Core.Strapi, settings: Settings, map: PageMapping, more: Partial<PageContext> = {}): PageContext {
	return { models: modelsOf(strapi), settings, map, pages: Object.keys(settings.types), locale: '', status: 'published', ...more };
}

export async function defaultLocale(strapi: Core.Strapi): Promise<string> {
	return ((await (strapi.plugin('i18n')?.service('locales') as any)?.getDefaultLocale()) as string | undefined) ?? '';
}

export async function locales(strapi: Core.Strapi): Promise<{ code: string; name: string }[]> {
	const all = ((await (strapi.plugin('i18n')?.service('locales') as any)?.find()) ?? []) as { code: string; name: string }[];
	return all.map(({ code, name }) => ({ code, name }));
}

/** The language to ask Strapi for. Empty for content without languages. */
export async function localeFor(strapi: Core.Strapi, uid: string, asked?: string): Promise<string> {
	return modelsOf(strapi)(uid)?.localized ? asked || (await defaultLocale(strapi)) : '';
}

interface Query {
	status: 'draft' | 'published';
	locale: string;
	parts?: 'url' | 'page' | 'all';
	filters?: Item;
	start?: number;
	limit?: number;
	/** Also load who created it, which permission rules can ask for. */
	owner?: boolean;
}

/** Documents with everything the mapping needs. */
export async function findDocuments(strapi: Core.Strapi, map: PageMapping, settings: Settings, { status, locale, parts = 'all', filters, start, limit, owner }: Query): Promise<Item[]> {
	const populate = toPopulate(treeFor(modelsOf(strapi), map, Object.keys(settings.types), parts));
	return documents(strapi, map.collection).findMany({
		status,
		...(locale ? { locale } : {}),
		...(filters ? { filters } : {}),
		...(limit ? { start: start ?? 0, limit } : {}),
		sort: 'documentId:asc',
		populate: owner ? { ...populate, createdBy: { populate: ['roles'] } } : populate,
	});
}

export async function findRecords(strapi: Core.Strapi, uid: string, ids: string[], language?: string): Promise<PageRecord[]> {
	if (!ids.length) return [];
	return records(strapi).findMany({ where: { contentType: uid, relatedId: { $in: ids }, ...(language === undefined ? {} : { language }) }, orderBy: { id: 'desc' } });
}

async function writeRecord(strapi: Core.Strapi, found: PageRecord | undefined, data: Omit<PageRecord, 'id'>) {
	// Straight to the database: Strapi would otherwise tell the project's webhooks about every rebuild.
	if (found) await records(strapi).update({ where: { id: found.id }, data });
	else await records(strapi).create({ data: { ...data, documentId: randomBytes(12).toString('hex') } });
}

const toRecord = (a: Analysis): Pick<PageRecord, 'value' | 'score' | 'signature'> => ({
	value: a.schema ? { schema: a.schema, meta: a.meta, sources: a.sources } : null,
	score: a.result.score,
	signature: a.signature,
});

async function rebuild(strapi: Core.Strapi, uid: string, documentId: string): Promise<void> {
	const settings = await loadSettings(strapi);
	const map = getMapping(strapi, uid, settings);
	const model = modelsOf(strapi)(uid);
	if (!map || !model) return;
	const live = ((await strapi.db.query(uid as never).findMany({ where: { documentId, ...(model.drafts ? { publishedAt: { $notNull: true } } : {}) } as never })) ?? []) as unknown as Item[];
	const languages = [...new Set(live.map((row) => (model.localized ? String(row.locale ?? '') : '')))];
	const saved = await findRecords(strapi, uid, [documentId]);

	for (const language of languages) {
		const found = saved.find((r) => r.language === language);
		const schemaType = validType(found?.schemaType) ?? null;
		const [item] = await findDocuments(strapi, map, settings, { status: 'published', locale: language, filters: { documentId } });
		if (!item) continue;
		const analysis = analyze(pageContext(strapi, settings, map, { locale: language, schemaType: schemaType ?? undefined }), item);
		await writeRecord(strapi, found, { contentType: uid, relatedId: documentId, language, schemaType, ...toRecord(analysis) });
	}
	// Unpublished pages lose their schema and keep the type an editor picked.
	for (const old of saved.filter((r) => !languages.includes(r.language))) {
		if (old.schemaType) await records(strapi).update({ where: { id: old.id }, data: { value: null, score: null, signature: null } });
		else await records(strapi).delete({ where: { id: old.id } });
	}
}

const queues = new Map<string, Promise<void>>();

/** Brings the stored schema of one document up to date, in every language. Rebuilds of one document wait for each other. */
export async function sync(strapi: Core.Strapi, uid: string, documentId: string): Promise<void> {
	const key = `${uid}:${documentId}`;
	const run = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => rebuild(strapi, uid, documentId));
	queues.set(key, run);
	try {
		await run;
	} finally {
		if (queues.get(key) === run) queues.delete(key);
	}
}

export async function pickType(strapi: Core.Strapi, uid: string, documentId: string, language: string, schemaType: SchemaType | null): Promise<void> {
	const [found] = await findRecords(strapi, uid, [documentId], language);
	if (found) await records(strapi).update({ where: { id: found.id }, data: { schemaType } });
	else if (schemaType) await writeRecord(strapi, undefined, { contentType: uid, relatedId: documentId, language, schemaType, value: null, score: null, signature: null });
	await sync(strapi, uid, documentId);
	clearFiles(strapi);
}

const CHANGES = ['create', 'update', 'publish', 'unpublish', 'delete', 'clone', 'discardDraft'];

/** Runs after every change, whoever or whatever makes it. It reads with full access, so it never works from a partial page. */
export function watchDocuments(strapi: Core.Strapi) {
	strapi.documents.use(async (context, next) => {
		const result = await next();
		const uid = context.uid as string;
		if (!CHANGES.includes(context.action) || !uid.startsWith('api::')) return result;
		// The files can also show related documents, such as a category in an address.
		clearFiles(strapi);
		const documentId = (context.action === 'create' || context.action === 'clone' ? (result as Item | null)?.documentId : (context.params as Item).documentId) as string | undefined;
		if (!documentId) return result;
		const work = async () => {
			try {
				await sync(strapi, uid, documentId);
				clearFiles(strapi);
			} catch (error) {
				// Never stop someone from saving. The audit lists the item as out of date.
				strapi.log.error(`AEO Ultimate could not build schema for ${uid} ${documentId}: ${error instanceof Error ? error.message : String(error)}`);
			}
		};
		// Inside someone else's transaction, wait until it is saved: a failed query in it would undo their work too.
		if (strapi.db.inTransaction()) await strapi.db.transaction(async ({ onCommit }) => onCommit(work));
		else await work();
		return result;
	});
}

/** The schema as this visitor may see it. Answers from related documents they cannot read are left out. */
export async function visible(value: PageRecord['value'], canRead: (uid: string) => boolean | Promise<boolean>): Promise<{ schema: JsonLd; meta: PageMeta } | null> {
	if (!value) return null;
	const { schema, meta, sources = [] } = value;
	const allowed = await Promise.all(sources.map((uid) => canRead(uid)));
	if (allowed.every(Boolean)) return { schema, meta };
	return { meta, schema: { ...schema, '@graph': (schema['@graph'] as JsonLd[]).filter((n) => n['@type'] !== 'FAQPage') } };
}
