export type Framework = 'next' | 'astro' | 'nuxt';

export interface SnippetInput {
	/** The name in the REST address, such as "articles", or "homepage" for a single type. */
	collection: string;
	single: boolean;
	/** Field that holds the last part of the page address. */
	slug: string;
	/** Only for content types without Strapi's own draft and publish. */
	status?: { field: string; value: string };
	/** Path of Strapi's REST API, normally /api. */
	api: string;
}

const q = (s: string) => JSON.stringify(s);
const FILES = [
	['llms.txt', 'text/plain'],
	['llms-full.txt', 'text/plain'],
	['robots.txt', 'text/plain'],
	['sitemap.xml', 'application/xml'],
] as const;

// Escaping "<" stops content from closing the script tag early.
const escape = `// Escaping "<" stops content from closing the script tag early.
export const jsonLd = (aeo) =>
  aeo?.schema ? JSON.stringify(aeo.schema).replace(/</g, "\\\\u003c") : "";
`;

const nodeEnv = (name: string) => `process.env.${name}`;
// Astro fixes import.meta.env when the site is built, so look at the running site's own values first.
const astroEnv = (name: string) => `getSecret(${q(name)}) ?? import.meta.env.${name}`;

const helper = (env: (name: string) => string, { api }: SnippetInput, imports = '') => `${imports}// Reads AEO Ultimate data from Strapi. Server side only.
const url = ${env('STRAPI_URL')}; // For example https://cms.example.com
const token = ${env('STRAPI_TOKEN')}; // Leave empty if the Public role can read this content.

async function request(path) {
  const res = await fetch(url + ${q(api)} + path, {
    headers: token ? { Authorization: \`Bearer \${token}\` } : {},
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(\`Strapi answered \${res.status} for \${path}\`);
  return res;
}

// "aeo=true" is what adds the schema, title and description to Strapi's answer.
export async function findOne(path) {
  const data = (await (await request(path))?.json())?.data;
  return (Array.isArray(data) ? data[0] : data) ?? null;
}
export async function siteFile(name) {
  const res = await request(\`/aeo-ultimate/\${name}\`);
  if (!res) throw new Error("AEO Ultimate is not installed in Strapi.");
  return res.text();
}

${escape}`;

const metadata = `  if (!meta) return {};
  const { title, description, url, image } = meta;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, images: image ? [image] : [] },
    twitter: { card: image ? "summary_large_image" : "summary" },
  };`;

const page = (single: boolean) => `export default async function Page(${single ? '' : '{ params }'}) {
${single ? '  const item = await getItem();' : '  const { slug } = await params;\n  const item = await getItem(slug);'}
  if (!item) notFound();
  const schema = jsonLd(item.aeo);

  return (
    <article>
      {schema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: schema }} />
      )}
      {/* Your page */}
    </article>
  );
}
`;

/** Copy-paste files for one framework, filled in with the user's own content type and fields. */
export function snippets(framework: Framework, input: SnippetInput): { name: string; text: string }[] {
	const { collection, single, slug, status } = input;
	const field = (path: string) => path.split('.').map((p) => `[${p}]`).join('');
	// A token may be able to read drafts, so ask for published content only.
	const live = `status=published${status ? `&filters${field(status.field)}[$eq]=${encodeURIComponent(status.value)}` : ''}`;
	const find = (value: string) => (single ? q(`/${collection}?aeo=true&populate=*&status=published`) : `\`/${collection}?aeo=true&populate=*&${live}&pagination[pageSize]=1&filters${field(slug)}[$eq]=\${encodeURIComponent(${value})}\``);
	const folder = single ? collection : `${collection}/[slug]`;

	if (framework === 'next') {
		return [
			{ name: 'lib/aeo.js', text: helper(nodeEnv, input) },
			{
				name: `app/${folder}/page.jsx`,
				text: `import { cache } from "react";
import { notFound } from "next/navigation";
import { findOne, jsonLd } from "@/lib/aeo";

${single ? '// Without this, Next.js would keep the page as it was when the site was built.\nexport const dynamic = "force-dynamic";\n\n' : ''}const getItem = cache((${single ? '' : 'slug'}) => findOne(${find('decodeURIComponent(slug)')}));

export async function generateMetadata(${single ? '' : '{ params }'}) {
${single ? '' : '  const { slug } = await params;\n'}  const meta = (await getItem(${single ? '' : 'slug'}))?.aeo?.meta;
${metadata}
}

${page(single)}`,
			},
			...FILES.map(([file, type]) => ({
				name: `app/${file}/route.js`,
				text: `import { siteFile } from "@/lib/aeo";

export const dynamic = "force-dynamic";

export async function GET() {
  return new Response(await siteFile(${q(file)}), { headers: { "Content-Type": "${type}; charset=utf-8" } });
}
`,
			})),
		];
	}

	if (framework === 'astro') {
		return [
			{ name: 'src/lib/aeo.js', text: helper(astroEnv, input, 'import { getSecret } from "astro:env/server";\n\n') },
			{
				name: `src/pages/${folder}.astro`,
				text: `---
import { findOne, jsonLd } from "${single ? '..' : '../..'}/lib/aeo.js";

export const prerender = false; // Needs a server adapter.

const item = await findOne(${find('Astro.params.slug')});
if (!item) return new Response("Not found", { status: 404 });
const schema = jsonLd(item.aeo);
const meta = item.aeo?.meta;
---
<html lang="en">
  <head>
    {meta && (
      <>
        <title>{meta.title}</title>
        <meta name="description" content={meta.description} />
        <link rel="canonical" href={meta.url} />
        <meta property="og:title" content={meta.title} />
        <meta property="og:description" content={meta.description} />
        <meta property="og:url" content={meta.url} />
        {meta.image && <meta property="og:image" content={meta.image} />}
        <meta name="twitter:card" content={meta.image ? "summary_large_image" : "summary"} />
      </>
    )}
    {schema && <script is:inline type="application/ld+json" set:html={schema} />}
  </head>
  <body><!-- Your page --></body>
</html>
`,
			},
			...FILES.map(([file, type]) => ({
				name: `src/pages/${file}.js`,
				text: `import { siteFile } from "../lib/aeo.js";

export const prerender = false;

export async function GET() {
  return new Response(await siteFile(${q(file)}), { headers: { "Content-Type": "${type}; charset=utf-8" } });
}
`,
			})),
		];
	}

	return [
		{ name: 'server/utils/aeo.js', text: helper(nodeEnv, input) },
		{
			name: `server/api/${folder}.get.js`,
			text: `export default defineEventHandler(async (event) => {
${single ? '' : '  const slug = getRouterParam(event, "slug", { decode: true });\n'}  const item = await findOne(${find('slug')});
  if (!item) throw createError({ statusCode: 404 });
  return { item, schema: jsonLd(item.aeo), meta: item.aeo?.meta };
});
`,
		},
		{
			name: `app/pages/${folder}.vue (pages/ in Nuxt 3)`,
			text: `<script setup>
${single ? `const { data, error } = await useFetch("/api/${collection}");` : `const { slug } = useRoute().params;
const { data, error } = await useFetch(\`/api/${collection}/\${encodeURIComponent(slug)}\`);`}
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 500, fatal: true });

const meta = data.value.meta;
if (meta) {
  useSeoMeta({
    title: meta.title,
    description: meta.description,
    ogTitle: meta.title,
    ogDescription: meta.description,
    ogUrl: meta.url,
    ogImage: meta.image,
    twitterCard: meta.image ? "summary_large_image" : "summary",
  });
}

useHead({
  link: meta ? [{ rel: "canonical", href: meta.url }] : [],
  script: data.value.schema
    ? [{ type: "application/ld+json", innerHTML: data.value.schema }]
    : [],
});
</script>

<template>
  <article><!-- Your page --></article>
</template>
`,
		},
		...FILES.map(([file, type]) => ({
			name: `server/routes/${file}.get.js`,
			text: `export default defineEventHandler(async (event) => {
  setHeader(event, "Content-Type", "${type}; charset=utf-8");
  return siteFile(${q(file)});
});
`,
		})),
	];
}
