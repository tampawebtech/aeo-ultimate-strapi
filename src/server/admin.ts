import type { Core } from '@strapi/strapi';
import type { Check } from '../engine/score.js';
import type { JsonLd, PageInput, SchemaType } from '../engine/types.js';
import { flattenFields, templatePaths } from '../shared/mapping.js';
import type { SnippetInput } from '../shared/snippets.js';
import type { Item, PageMapping, Settings } from '../types.js';
import { isObject } from './content.js';
import { documents, findDocuments, findRecords, localeFor, locales, pageContext, pickType, sync } from './documents.js';
import { clearFiles, publicTypes } from './files.js';
import { modelsOf, pageCandidates } from './models.js';
import { overlay } from './overlay.js';
import { analyze, getPath, isLive, validType } from './page.js';
import { toPopulate, treeFor } from './populate.js';
import { defaultMapping, getMapping, loadSettings, saveSettings } from './settings.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ctx = any;

const AUDIT_BATCH = 25;

export interface AnalyzeResponse {
	/** This content type is not one of the pages. */
	off?: boolean;
	hidden?: boolean;
	score?: number;
	words?: number;
	checks?: Check[];
	page?: Pick<PageInput, 'title' | 'description' | 'url'>;
	schema?: JsonLd | null;
	defaultType?: SchemaType;
	schemaType?: SchemaType | null;
	canPick?: boolean;
	drafts?: boolean;
	/** How the stored schema compares with what is in the editor. */
	state?: 'current' | 'waiting' | 'outdated' | 'missing' | 'unpublished';
	/** Where the opening paragraph can be put when there is no description, best place first. */
	descriptionPaths?: string[];
	opening?: string;
}

export interface AuditRow {
	documentId: string;
	title: string;
	description: string;
	url: string;
	words: number;
	score: number;
	live: boolean;
	fixes: string[];
	schema: string;
	/** Rebuilding would bring its schema up to date. */
	update: boolean;
}

export interface AuditResponse {
	rows: AuditRow[];
	more: boolean;
	notice?: string;
}

export interface Overview {
	ready: boolean;
	/** Path of Strapi's REST API, normally /api. */
	api: string;
	locales: { code: string; name: string }[];
	types: { uid: string; label: string; single: boolean; localized: boolean; snippet: SnippetInput }[];
}

export interface SettingsResponse {
	settings: Settings;
	types: { uid: string; label: string; single: boolean; public: boolean; drafts: boolean; defaults: PageMapping; fields: { path: string; type: string }[] }[];
}

const NO_ACCESS = 'You do not have access to this.';

export const adminController = ({ strapi }: { strapi: Core.Strapi }) => {
	const models = modelsOf(strapi);
	const checkerFor = (ctx: Ctx, model: string) => (strapi.plugin('content-manager').service('permission-checker') as any).create({ userAbility: ctx.state.userAbility, model });

	/** The saved item, only when this person may do this with it. Permission rules can depend on the item, such as its author. */
	async function allowed(ctx: Ctx, uid: string, documentId: string, locale: string, action: 'read' | 'update' | 'publish'): Promise<boolean> {
		const checker = checkerFor(ctx, uid);
		if (checker.cannot[action]()) return false;
		const { filters } = await checker.sanitizedQuery[action]({});
		const found = await documents(strapi, uid).findMany({ status: 'draft', ...(locale ? { locale } : {}), filters: { $and: [{ documentId }, ...(filters ? [filters] : [])] }, fields: ['documentId'], limit: 1 });
		return found.length > 0;
	}

	async function target(ctx: Ctx) {
		const body = isObject(ctx.request.body) ? ctx.request.body : {};
		const uid = String(body.model);
		const settings = await loadSettings(strapi);
		const map = getMapping(strapi, uid, settings);
		const documentId = typeof body.documentId === 'string' && body.documentId ? body.documentId : undefined;
		const locale = await localeFor(strapi, uid, typeof body.locale === 'string' ? body.locale : undefined);
		return { body, uid, settings, map, documentId, locale };
	}

	const mayChange = async (ctx: Ctx, uid: string, documentId: string, locale: string) =>
		// The stored schema belongs to the live page, so changing it needs the right to publish.
		(await allowed(ctx, uid, documentId, locale, 'update')) && (!models(uid)?.drafts || (await allowed(ctx, uid, documentId, locale, 'publish')));

	/** Whether something the score or schema is made from has a value this person may not see. */
	function hides(ctx: Ctx, map: PageMapping, item: Item): boolean {
		const checker = checkerFor(ctx, map.collection);
		const paths = [...map.content, map.title, map.description, map.metaTitle, map.metaDescription, map.image, map.metaImage, map.author, map.published, map.price, map.sku, map.brand, ...templatePaths(map.urlTemplate)];
		const known = flattenFields(models, map.collection);
		const filled = (value: unknown) => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length);
		const leaves = (path: string, uid: string): string[] =>
			Object.entries(models(uid)?.attributes ?? {}).flatMap(([name, a]) => (a.type === 'component' ? leaves(`${path}.${name}`, a.component ?? '') : [`${path}.${name}`]));
		return paths.some((path) => {
			if (!path || !filled(getPath(item, path))) return false;
			const field = known.find((f) => f.path === path || path.startsWith(`${f.path}.`));
			const top = models(map.collection)?.attributes[path];
			const component = field?.type === 'component' ? field.attribute.component : top?.type === 'component' ? top.component : undefined;
			const all = component ? leaves(path, component) : field ? [field.path] : [];
			return all.some((leaf) => checker.cannot.read(item, leaf));
		});
	}

	return {
		/** Scores what is in the editor now, saved or not. */
		async analyze(ctx: Ctx) {
			const { body, uid, settings, map, documentId, locale } = await target(ctx);
			if (!map) return void (ctx.body = { off: true } satisfies AnalyzeResponse);
			const status = body.status === 'published' ? 'published' : 'draft';
			const checker = checkerFor(ctx, uid);
			const [stored = null] = documentId ? await findDocuments(strapi, map, settings, { status, locale, filters: { documentId }, owner: true }) : [];
			// An item without this language yet is a new one, but only for people who may add it.
			if (stored ? !(await allowed(ctx, uid, documentId!, locale, 'read')) : checker.cannot.create()) return ctx.forbidden(NO_ACCESS);
			if (stored && hides(ctx, map, stored)) return void (ctx.body = { hidden: true } satisfies AnalyzeResponse);

			let blocked = false;
			const canRead = (type: string) => !checkerFor(ctx, type).cannot.read();
			const tree = treeFor(models, map, Object.keys(settings.types), 'all');
			const load = async (type: string, id: string, language: string | undefined, parts: typeof tree) => {
				if (!type.startsWith('api::') || !models(type)) return null;
				if (!canRead(type)) {
					blocked = true;
					return null;
				}
				const relatedLocale = await localeFor(strapi, type, language || locale);
				const [doc] = await documents(strapi, type).findMany({ status: 'draft', ...(relatedLocale ? { locale: relatedLocale } : {}), filters: { documentId: id }, limit: 1, populate: toPopulate(parts) });
				return (doc as Item | undefined) ?? null;
			};
			const item = status === 'draft' && isObject(body.data) ? await overlay(models, uid, body.data, stored, tree, load) : { ...stored };
			// Strapi fills these in when it saves.
			const now = new Date().toISOString();
			item.createdAt ??= now;
			item.updatedAt = now;

			const [record] = documentId ? await findRecords(strapi, uid, [documentId], locale) : [];
			const schemaType = validType(record?.schemaType);
			const context = pageContext(strapi, settings, map, { locale, status, schemaType });
			const a = analyze({ ...context, uses: (type) => canRead(type) || !(blocked = true) }, item);
			if (blocked) return void (ctx.body = { hidden: true } satisfies AnalyzeResponse);

			const drafts = !!models(uid)?.drafts;
			const [live] = documentId ? await findDocuments(strapi, map, settings, { status: 'published', locale, filters: { documentId } }) : [];
			let state: AnalyzeResponse['state'] = 'unpublished';
			if (live) {
				if (record?.signature === a.signature) state = 'current';
				else state = !record?.value ? 'missing' : analyze({ ...context, status: 'published' }, live).signature === record.signature ? 'waiting' : 'outdated';
			}
			const descriptionPaths = [map.metaDescription, map.description].filter((path): path is string => !!path && ['string', 'text'].includes(flattenFields(models, uid).find((f) => f.path === path)?.type ?? ''));
			ctx.body = {
				score: a.result.score,
				words: a.result.words,
				checks: a.result.checks,
				page: { title: a.page.title, description: a.page.description, url: a.page.url },
				schema: a.schema,
				defaultType: map.schemaType,
				schemaType: schemaType ?? null,
				canPick: !!stored && (await mayChange(ctx, uid, documentId!, locale)),
				drafts,
				state,
				descriptionPaths,
				opening: a.content.blocks.find((b) => b.type === 'paragraph')?.text ?? '',
			} satisfies AnalyzeResponse;
		},

		/** Remembers the schema type an editor picked for one item. */
		async type(ctx: Ctx) {
			const { body, uid, map, documentId, locale } = await target(ctx);
			if (!map || !documentId) return ctx.badRequest('This content type is not set up in AEO Ultimate.');
			if (!(await mayChange(ctx, uid, documentId, locale))) return ctx.forbidden(NO_ACCESS);
			await pickType(strapi, uid, documentId, locale, validType(body.schemaType) ?? null);
			ctx.body = { ok: true };
		},

		/** Rebuilds the schema of the item in the editor. */
		async refresh(ctx: Ctx) {
			const { uid, map, documentId, locale } = await target(ctx);
			if (!map || !documentId) return ctx.badRequest('This content type is not set up in AEO Ultimate.');
			if (!(await mayChange(ctx, uid, documentId, locale))) return ctx.forbidden(NO_ACCESS);
			await sync(strapi, uid, documentId);
			clearFiles(strapi);
			ctx.body = { ok: true };
		},

		async overview(ctx: Ctx) {
			const settings = await loadSettings(strapi);
			const api = String(strapi.config.get('api.rest.prefix', '/api'));
			ctx.body = {
				ready: !!settings.profile.name && !!settings.profile.url,
				api,
				locales: await locales(strapi),
				types: Object.keys(settings.types).flatMap((uid) => {
					const map = getMapping(strapi, uid, settings);
					const model = models(uid);
					if (!map || !model || checkerFor(ctx, uid).cannot.read()) return [];
					// Pages are looked up by their own slug, even when the address has more in it.
					const slug = templatePaths(map.urlTemplate).filter((p) => p !== 'locale' && !p.includes('.')).at(-1) ?? (model.attributes.slug ? 'slug' : 'documentId');
					return [{ uid, label: model.label, single: model.single, localized: model.localized, snippet: { collection: model.apiName, single: model.single, slug, status: map.status && map.statusValue ? { field: map.status, value: map.statusValue } : undefined, api } }];
				}),
			} satisfies Overview;
		},

		/** One page of the audit. Lists only what this person can read, and scores each item from its full content. */
		async audit(ctx: Ctx) {
			const uid = String(ctx.query.model);
			const page = Math.max(1, Math.floor(Number(ctx.query.page)) || 1);
			const settings = await loadSettings(strapi);
			const map = getMapping(strapi, uid, settings);
			const model = models(uid);
			if (!map || !model) return ctx.badRequest('This content type is not set up in AEO Ultimate.');
			const checker = checkerFor(ctx, uid);
			if (checker.cannot.read()) return ctx.forbidden(NO_ACCESS);
			const locale = await localeFor(strapi, uid, typeof ctx.query.locale === 'string' ? ctx.query.locale : undefined);
			const { filters } = await checker.sanitizedQuery.read({});

			const latest = await findDocuments(strapi, map, settings, { status: 'draft', locale, start: (page - 1) * AUDIT_BATCH, limit: AUDIT_BATCH, filters, owner: true });
			const ids = latest.map((d) => d.documentId as string);
			const [published, saved] = await Promise.all([
				model.drafts && ids.length ? findDocuments(strapi, map, settings, { status: 'published', locale, filters: { documentId: { $in: ids } } }) : latest,
				findRecords(strapi, uid, ids, locale),
			]);

			const rows = latest.map((item): AuditRow => {
				const documentId = item.documentId as string;
				const record = saved.find((r) => r.relatedId === documentId);
				const context = pageContext(strapi, settings, map, { locale, schemaType: validType(record?.schemaType) });
				const a = analyze({ ...context, status: 'draft' }, item);
				const main = published.find((d) => d.documentId === documentId);
				const live = !!main && isLive(main, map);
				const wanted = main ? analyze(context, main) : null;
				const current = !!record?.value && record.signature === wanted?.signature;
				const show = (path: string | undefined, value: string) => (path && getPath(item, path) && checker.cannot.read(item, path) ? '' : value);
				return {
					documentId,
					title: show(a.page.title === getPath(item, map.metaTitle) ? map.metaTitle : map.title, a.page.title),
					description: show(getPath(item, map.metaDescription) ? map.metaDescription : map.description, a.page.description),
					url: a.page.url,
					words: a.result.words,
					score: a.result.score,
					live,
					fixes: a.result.checks.filter((c) => !c.pass).sort((x, y) => y.possible - y.earned - (x.possible - x.earned)).slice(0, 3).map((c) => c.label.toLowerCase()),
					schema: !main ? 'Not published' : !wanted?.schema ? 'No title or page URL' : current ? 'Schema saved' : record?.value ? 'Schema out of date' : 'No schema',
					update: !!wanted?.schema && !current,
				};
			});

			let notice: string | undefined;
			if (page === 1 && !settings.types[uid]?.ignoreReadAccess && !(await publicTypes(strapi))(uid)) notice = 'The Public role cannot read this content type, so it is left out of llms.txt and the sitemap. If your website shows it anyway, turn on "Show in llms.txt and the sitemap" for it in the settings.';
			ctx.body = { rows, more: latest.length === AUDIT_BATCH, notice } satisfies AuditResponse;
		},

		/** Rebuilds stored schema. Content is not saved again, so dates, drafts and webhooks are left alone. */
		async rebuild(ctx: Ctx) {
			const { uid, map, body } = await target(ctx);
			const ids = Array.isArray(body.documentIds) ? body.documentIds.filter((id: unknown): id is string => typeof id === 'string') : [];
			if (!map || !ids.length || ids.length > AUDIT_BATCH) return ctx.badRequest('Nothing to save.');
			if (checkerFor(ctx, uid).cannot.read()) return ctx.forbidden(NO_ACCESS);
			const failed: { id: string; error: string }[] = [];
			for (const id of ids) {
				try {
					await sync(strapi, uid, id);
				} catch (error) {
					strapi.log.error(error);
					failed.push({ id, error: 'Something went wrong. The Strapi log has details.' });
				}
			}
			clearFiles(strapi);
			ctx.body = { saved: ids.length - failed.length, failed };
		},

		async getSettings(ctx: Ctx) {
			const isPublic = await publicTypes(strapi);
			ctx.body = {
				settings: await loadSettings(strapi),
				types: pageCandidates(strapi).flatMap((uid) => {
					const model = models(uid);
					const defaults = defaultMapping(strapi, uid);
					if (!model || !defaults) return [];
					// Single components can be chosen whole, as content or as an author.
					const whole = Object.entries(model.attributes).filter(([, a]) => a.type === 'component' && !a.repeatable).map(([path, a]) => ({ path, type: a.type }));
					return [{ uid, label: model.label, single: model.single, public: isPublic(uid), drafts: model.drafts, defaults, fields: [...flattenFields(models, uid).map(({ path, type }) => ({ path, type })), ...whole] }];
				}),
			} satisfies SettingsResponse;
		},

		async putSettings(ctx: Ctx) {
			const saved = await saveSettings(strapi, ctx.request.body);
			clearFiles(strapi);
			ctx.body = saved;
		},
	};
};
