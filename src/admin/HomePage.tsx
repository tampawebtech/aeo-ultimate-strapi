import { Box, Link, Tabs } from '@strapi/design-system';
import { Layouts, Page, useFetchClient } from '@strapi/strapi/admin';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import type { Overview } from '../server/admin.js';
import { PERMISSIONS, PLUGIN_ID } from '../types.js';
import { Audit } from './Audit.js';
import { Site } from './Site.js';
import { API, DISCLAIMER, Notice, messageOf } from './parts.js';

function Home() {
	const { get } = useFetchClient();
	const [data, setData] = useState<Overview | null>(null);
	const [error, setError] = useState('');

	useEffect(() => {
		get<Overview>(`${API}/overview`).then((r) => setData(r.data), (e) => setError(messageOf(e)));
	}, [get]);

	const settings = <Link tag={NavLink} to={`/settings/${PLUGIN_ID}`}>Open settings</Link>;
	return (
		<Page.Main>
			<Page.Title>AEO Ultimate</Page.Title>
			<Layouts.Header title="AEO Ultimate" subtitle={DISCLAIMER} />
			<Layouts.Content>
				{error && <Notice tone="danger">{error}</Notice>}
				{!error && !data && <Page.Loading />}
				{data && (
					<>
						{!data.ready && <Box paddingBottom={4}><Notice>Add your company name and website address first, because schema needs them. {settings}</Notice></Box>}
						{data.types.length === 0 ? (
							<Notice>No content types are set up as pages yet, or you cannot read any of them. {settings}</Notice>
						) : (
							<Tabs.Root defaultValue="audit" variant="simple">
								<Tabs.List aria-label="AEO Ultimate">
									<Tabs.Trigger value="audit">Content audit</Tabs.Trigger>
									<Tabs.Trigger value="site">Add to your site</Tabs.Trigger>
								</Tabs.List>
								<Tabs.Content value="audit"><Box paddingTop={6}><Audit overview={data} /></Box></Tabs.Content>
								<Tabs.Content value="site"><Box paddingTop={6}><Site overview={data} /></Box></Tabs.Content>
							</Tabs.Root>
						)}
					</>
				)}
			</Layouts.Content>
		</Page.Main>
	);
}

export default function HomePage() {
	return <Page.Protect permissions={[{ action: PERMISSIONS.read, subject: null }]}><Home /></Page.Protect>;
}
