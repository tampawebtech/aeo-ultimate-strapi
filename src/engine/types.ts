export type JsonLd = Record<string, unknown>;

export const SCHEMA_TYPES = ['Article', 'BlogPosting', 'NewsArticle', 'WebPage', 'AboutPage', 'ContactPage', 'Service', 'Product'] as const;
export type SchemaType = (typeof SCHEMA_TYPES)[number];

/** Organization, or the kind of local business it is. */
export const BUSINESS_TYPES = [
	'Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'OnlineStore', 'LocalBusiness', 'ProfessionalService', 'Store', 'Restaurant', 'LodgingBusiness',
	'MedicalBusiness', 'Dentist', 'LegalService', 'FinancialService', 'RealEstateAgent', 'HomeAndConstructionBusiness', 'Plumber', 'Electrician', 'AutoRepair', 'HealthAndBeautyBusiness', 'SportsActivityLocation',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/** Types that are not local businesses, so hours and price range do not apply. */
const NOT_LOCAL: readonly BusinessType[] = ['Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'OnlineStore'];
export const isLocal = (type: BusinessType | undefined) => !!type && !NOT_LOCAL.includes(type);

/** The organization behind the site. Stored once, in the settings collection. */
export interface SiteProfile {
	name: string;
	url: string;
	description?: string;
	logoUrl?: string;
	email?: string;
	phone?: string;
	sameAs?: string[];
	businessType?: BusinessType;
	street?: string;
	city?: string;
	region?: string;
	postalCode?: string;
	/** Two-letter code, e.g. US. */
	country?: string;
	/** One schema.org opening hours line each, e.g. "Mo-Fr 09:00-17:00". */
	openingHours?: string[];
	priceRange?: string;
	areaServed?: string;
}

export interface Author {
	name: string;
	jobTitle?: string;
	bio?: string;
	url?: string;
	imageUrl?: string;
	sameAs?: string[];
}

/** Which fields of a collection hold what. Field names, never values. */
export interface CollectionMapping {
	collection: string;
	schemaType: SchemaType;
	title: string;
	description?: string;
	content: string[];
	image?: string;
	author?: string;
	published?: string;
	price?: string;
	/** Three-letter code used for every price, e.g. USD. */
	currency?: string;
	sku?: string;
	brand?: string;
	/** Field Directus fills in on every update. */
	modified?: string;
	status?: string;
	/** Value of the status field that means "live". */
	statusValue?: string;
	/** Public URL with {{field}} placeholders, e.g. https://example.com/blog/{{slug}} */
	urlTemplate: string;
	/** JSON field the panel saves into, if the collection has one. */
	aeoField?: string;
}

/** One content item, after its fields have been read through the mapping. */
export interface PageInput {
	title: string;
	description: string;
	/** Raw field values: HTML, Markdown or Editor.js JSON. */
	content: unknown[];
	imageUrl?: string;
	author?: Author;
	price?: string;
	currency?: string;
	sku?: string;
	brand?: string;
	published?: string;
	modified?: string;
	url: string;
	schemaType: SchemaType;
}

export interface QaPair {
	question: string;
	answer: string;
}

export type Block =
	| { type: 'heading'; level: number; text: string }
	| { type: 'paragraph'; text: string }
	| { type: 'list'; items: string[]; text: string }
	| { type: 'table'; rows: string[][]; text: string }
	| { type: 'image'; alt: string | null };

export interface ParsedContent {
	blocks: Block[];
	links: string[];
	words: number;
}

/** What the panel saves into the item's JSON field. */
export interface AeoValue {
	schemaType?: SchemaType;
	schema?: JsonLd;
	/** Ready-made values for the page's title, description and share tags. */
	meta?: { title: string; description: string; url: string; image?: string };
	score?: number;
	/** Hash of the inputs, used to tell whether the saved schema is current. */
	signature?: string;
}
