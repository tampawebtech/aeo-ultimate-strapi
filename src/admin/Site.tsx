import { Box, Flex, Grid, Link, Typography } from '@strapi/design-system';
import { useState } from 'react';
import type { Overview } from '../server/admin.js';
import { snippets, type Framework } from '../shared/snippets.js';
import { API, CodeBlock, Select } from './parts.js';

const FRAMEWORKS: { label: string; value: Framework }[] = [
	{ label: 'Next.js', value: 'next' },
	{ label: 'Astro', value: 'astro' },
	{ label: 'Nuxt', value: 'nuxt' },
];
const FILES = ['llms.txt', 'llms-full.txt', 'sitemap.xml', 'robots.txt'];
const backend = () => ((window as unknown as { strapi?: { backendURL?: string } }).strapi?.backendURL ?? '').replace(/\/+$/, '');

export function Site({ overview }: { overview: Overview }) {
	const [framework, setFramework] = useState<Framework>('next');
	const [uid, setUid] = useState(overview.types[0]?.uid);
	const type = overview.types.find((t) => t.uid === uid);
	return (
		<Flex direction="column" alignItems="stretch" gap={6}>
			<Typography tag="p">Strapi stores the schema and serves the files below. Your website has to show them. Nothing appears on your website until you add this code.</Typography>
			<Box>
				<Typography variant="beta" tag="h2">Files</Typography>
				<Typography tag="p" textColor="neutral600">They list published pages only. A change can take a minute to show.</Typography>
				<Flex gap={4} wrap="wrap" paddingTop={2}>
					{FILES.map((file) => <Link key={file} href={`${backend()}${overview.api}${API}/${file}`} isExternal>{file}</Link>)}
				</Flex>
			</Box>
			<Box>
				<Typography variant="beta" tag="h2">Code</Typography>
				<Typography tag="p" textColor="neutral600">Set STRAPI_URL in your website’s environment. If the Public role cannot read this content, also set STRAPI_TOKEN to a read-only API token from Settings.</Typography>
			</Box>
			<Grid.Root gap={4}>
				<Grid.Item col={6} s={12}><Select label="Your website" value={framework} options={FRAMEWORKS} onChange={(v) => setFramework(v as Framework)} /></Grid.Item>
				<Grid.Item col={6} s={12}><Select label="Content type" value={uid} options={overview.types.map((t) => ({ label: t.label, value: t.uid }))} onChange={setUid} /></Grid.Item>
			</Grid.Root>
			{type && snippets(framework, type.snippet).map((file) => <CodeBlock key={`${framework}/${file.name}`} name={file.name} text={file.text} />)}
			<Typography textColor="neutral600">Using something else? Add aeo=true to any normal REST request for one of these content types. Each item then has its schema in aeo.schema, and its title, description, address and image in aeo.meta.</Typography>
		</Flex>
	);
}
