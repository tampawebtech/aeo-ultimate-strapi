import { extractFaq, parseContent } from './content.js';
import { isLocal, type Author, type JsonLd, type PageInput, type ParsedContent, type SiteProfile } from './types.js';

const trimSlash = (s: string) => s.replace(/\/+$/, '');
const isHttpUrl = (s: string | undefined): s is string => !!s && /^https?:\/\/\S+$/i.test(s);

/** Fewer than two questions is a heading, not an FAQ. */
export const MIN_FAQ = 2;

function organization(profile: SiteProfile): JsonLd | null {
	if (!profile.name || !isHttpUrl(profile.url)) return null;
	const node: JsonLd = {
		'@type': profile.businessType ?? 'Organization',
		'@id': `${trimSlash(profile.url)}/#organization`,
		name: profile.name,
		url: profile.url,
	};
	if (profile.description) node.description = profile.description;
	if (isHttpUrl(profile.logoUrl)) node.logo = { '@type': 'ImageObject', url: profile.logoUrl };
	if (profile.email) node.email = profile.email;
	if (profile.phone) node.telephone = profile.phone;
	const sameAs = (profile.sameAs ?? []).filter(isHttpUrl);
	if (sameAs.length) node.sameAs = sameAs;
	const address = { streetAddress: profile.street, addressLocality: profile.city, addressRegion: profile.region, postalCode: profile.postalCode, addressCountry: profile.country };
	if (profile.street || profile.city) node.address = { '@type': 'PostalAddress', ...Object.fromEntries(Object.entries(address).filter(([, v]) => v)) };
	if (profile.areaServed) node.areaServed = profile.areaServed;
	if (isLocal(profile.businessType)) {
		if (profile.openingHours?.length) node.openingHours = profile.openingHours;
		if (profile.priceRange) node.priceRange = profile.priceRange;
		// Local business results need an image, and the logo is the one we have.
		if (isHttpUrl(profile.logoUrl)) node.image = profile.logoUrl;
	}
	return node;
}

function person(author: Author): JsonLd {
	const node: JsonLd = { '@type': 'Person', name: author.name };
	if (author.jobTitle) node.jobTitle = author.jobTitle;
	if (author.bio) node.description = author.bio;
	if (isHttpUrl(author.url)) node.url = author.url;
	if (isHttpUrl(author.imageUrl)) node.image = author.imageUrl;
	const sameAs = (author.sameAs ?? []).filter(isHttpUrl);
	if (sameAs.length) node.sameAs = sameAs;
	return node;
}

/** "1,299.00" and "$1299" to "1299.00" and "1299". Null when it is not a price. */
export function parsePrice(value: string | undefined): string | null {
	const text = (value ?? '').replace(/[^\d.,]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
	return /^\d+(\.\d+)?$/.test(text) ? text : null;
}

const titleCase = (slug: string) => {
	let text = slug;
	try {
		text = decodeURIComponent(slug);
	} catch {
		// Keep a malformed escape as it is.
	}
	return text.replace(/[-_]+/g, ' ').replace(/^\p{L}/u, (c) => c.toUpperCase());
};

/** Home → folders → page, read from the URL path. */
function breadcrumbs(page: PageInput): JsonLd | null {
	const { origin, pathname } = new URL(page.url);
	const parts = pathname.split('/').filter(Boolean);
	if (!parts.length) return null;
	const trail = [{ name: 'Home', item: `${origin}/` }];
	parts.forEach((part, i) => {
		const last = i === parts.length - 1;
		trail.push({
			name: last ? page.title : titleCase(part),
			item: last ? page.url : `${origin}/${parts.slice(0, i + 1).join('/')}`,
		});
	});
	return {
		'@type': 'BreadcrumbList',
		'@id': `${page.url}#breadcrumb`,
		itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, ...t })),
	};
}

const toIso = (value: string | undefined) => {
	if (!value) return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

/** One connected @graph for the page, or null when the title or public URL is missing. */
export function buildSchema(page: PageInput, profile: SiteProfile, content: ParsedContent = parseContent(page.content)): JsonLd | null {
	if (!page.title || !isHttpUrl(page.url)) return null;
	const graph: JsonLd[] = [];
	const org = organization(profile);
	const orgRef = org ? { '@id': org['@id'] } : undefined;
	if (org) graph.push(org);

	const crumbs = breadcrumbs(page);
	const isArticle = /Article|BlogPosting/.test(page.schemaType);
	const isPage = page.schemaType.endsWith('Page');

	const main: JsonLd = {
		'@type': page.schemaType,
		'@id': `${page.url}#${isArticle ? 'article' : isPage ? 'webpage' : page.schemaType.toLowerCase()}`,
		url: page.url,
		[isArticle ? 'headline' : 'name']: page.title,
	};
	if (page.description) main.description = page.description;
	if (isHttpUrl(page.imageUrl)) main.image = page.imageUrl;
	const published = toIso(page.published);
	const modified = toIso(page.modified);
	// Only creative works have these dates. A Product or Service does not.
	if (published && (isArticle || isPage)) main.datePublished = published;
	if (modified && (isArticle || isPage)) main.dateModified = modified;
	if (isArticle) {
		main.mainEntityOfPage = page.url;
		if (page.author) main.author = person(page.author);
		else if (orgRef) main.author = orgRef;
	}
	if (orgRef && (isArticle || isPage)) main.publisher = orgRef;
	if (page.schemaType === 'Service' && orgRef) {
		main.provider = orgRef;
		if (profile.areaServed) main.areaServed = profile.areaServed;
	}
	if (page.schemaType === 'Product') {
		const price = parsePrice(page.price);
		const brand = page.brand || profile.name;
		if (page.sku) main.sku = page.sku;
		if (brand) main.brand = { '@type': 'Brand', name: brand };
		if (price && page.currency) main.offers = { '@type': 'Offer', price, priceCurrency: page.currency.toUpperCase(), url: page.url };
	}
	if (crumbs && isPage) main.breadcrumb = { '@id': crumbs['@id'] };
	graph.push(main);
	if (crumbs) graph.push(crumbs);

	const faq = extractFaq(content.blocks);
	if (faq.length >= MIN_FAQ) {
		graph.push({
			'@type': 'FAQPage',
			'@id': `${page.url}#faq`,
			mainEntity: faq.map((q) => ({
				'@type': 'Question',
				name: q.question,
				acceptedAnswer: { '@type': 'Answer', text: q.answer },
			})),
		});
	}
	return { '@context': 'https://schema.org', '@graph': graph };
}

/**
 * Short stable hash of a schema, so "has anything changed?" is one comparison.
 * dateModified is ignored, and datePublished counts by day, because Directus sets
 * its own created time a moment after a new item's schema is built.
 */
export function schemaSignature(schema: JsonLd | null): string {
	const text = JSON.stringify(schema, (key, value) => (key === 'dateModified' ? undefined : key === 'datePublished' ? String(value).slice(0, 10) : value)) ?? '';
	let hash = 5381;
	for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
	return hash.toString(36);
}
