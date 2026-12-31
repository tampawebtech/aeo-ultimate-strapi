import type { CollectionMapping, SiteProfile } from './engine/types.js';

export const PLUGIN_ID = 'aeo-ultimate';
export const PAGE_UID = 'plugin::aeo-ultimate.page';
export const PERMISSIONS = { read: `plugin::${PLUGIN_ID}.read`, settings: `plugin::${PLUGIN_ID}.settings` } as const;

export type Item = Record<string, unknown>;

/** The parts of a Strapi attribute this plugin looks at. */
export interface Attribute {
	type: string;
	/** Component UID. */
	component?: string;
	repeatable?: boolean;
	/** Component UIDs of a dynamic zone. */
	components?: string[];
	/** Content type UID of a relation. */
	target?: string;
	relation?: string;
	multiple?: boolean;
	enum?: string[];
}

export interface Model {
	uid: string;
	/** The name in the REST address, such as "articles", or "homepage" for a single type. */
	apiName: string;
	label: string;
	single: boolean;
	drafts: boolean;
	localized: boolean;
	attributes: Record<string, Attribute>;
}

/** Looks up a content type or component. Private fields and passwords are already left out. */
export type Models = (uid: string) => Model | undefined;

/** Which fields of a content type hold what. Paths, such as "title" or "seo.metaDescription". */
export interface PageMapping extends CollectionMapping {
	/** SEO fields that win over the plain ones when they are filled in, for example from Strapi's SEO plugin. */
	metaTitle?: string;
	metaDescription?: string;
	metaImage?: string;
	/** Slug of the page that is served at the site root. */
	homeSlug?: string;
}

/** What someone changed in the settings. Null means "none", and a missing key means "use the guess". */
export type MappingOverride = { [K in keyof Omit<PageMapping, 'collection' | 'aeoField' | 'modified'>]?: PageMapping[K] | null };

export interface TypeSettings extends MappingOverride {
	/** List it in llms.txt and the sitemap although the Public role cannot read it. For sites that use an API token. */
	ignoreReadAccess?: boolean;
}

export interface Settings {
	profile: SiteProfile;
	/** Public address of Strapi, used for image links. */
	assetsUrl: string;
	/** Content types that become pages on the site, by UID. */
	types: Record<string, TypeSettings>;
	blockedBots: string[];
	sitemapUrl: string;
}
