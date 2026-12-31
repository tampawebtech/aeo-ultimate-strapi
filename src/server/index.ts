import type { Core } from '@strapi/strapi';
import { PLUGIN_ID } from '../types.js';
import { adminController } from './admin.js';
import { watchDocuments } from './documents.js';
import { CACHE_SECONDS, FILES, siteFile, type FileName } from './files.js';
import { addToRest } from './rest.js';
import { adminRoutes, fileRoutes } from './routes.js';
import page from './page-schema.js';

export default {
	register({ strapi }: { strapi: Core.Strapi }) {
		watchDocuments(strapi);
		addToRest(strapi);
	},
	async bootstrap({ strapi }: { strapi: Core.Strapi }) {
		await (strapi.service('admin::permission') as unknown as { actionProvider: { registerMany: (actions: object[]) => Promise<void> } }).actionProvider.registerMany([
			{ section: 'plugins', displayName: 'Open the audit and website code', uid: 'read', pluginName: PLUGIN_ID },
			{ section: 'plugins', displayName: 'Change settings', uid: 'settings', pluginName: PLUGIN_ID },
		]);
	},
	contentTypes: { page: { schema: page } },
	controllers: {
		admin: adminController,
		files: ({ strapi }: { strapi: Core.Strapi }) =>
			Object.fromEntries(
				(Object.keys(FILES) as FileName[]).map((file) => [
					file.replace(/\W/g, '_'),
					async (ctx: { query: Record<string, unknown>; set: (headers: Record<string, string>) => void; body: unknown }) => {
						const text = await siteFile(strapi, file, typeof ctx.query.locale === 'string' ? ctx.query.locale : undefined);
						ctx.set({ 'Content-Type': `${FILES[file]}; charset=utf-8`, 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, 'X-Content-Type-Options': 'nosniff' });
						ctx.body = text;
					},
				]),
			),
	},
	routes: { admin: { type: 'admin', routes: adminRoutes }, 'content-api': { type: 'content-api', routes: fileRoutes } },
};
