import { Box, Button, Checkbox, Field, Flex, Grid, MultiSelect, MultiSelectOption, Tabs, TextInput, Textarea, Typography } from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useEffect, useState } from 'react';
import { AI_BOTS } from '../engine/files.js';
import { BUSINESS_TYPES, SCHEMA_TYPES, isLocal, type SiteProfile } from '../engine/types.js';
import type { SettingsResponse } from '../server/admin.js';
import { PERMISSIONS, type MappingOverride, type Settings, type TypeSettings } from '../types.js';
import { forgetTypes } from './SidePanel.js';
import { API, Notice, Select, messageOf } from './parts.js';

type ContentType = SettingsResponse['types'][number];
const isWeb = (value: string) => !value || /^https?:\/\/[^\s/]+\S*$/i.test(value);
const lines = (value: string) => value.split('\n');

const Text = ({ label, value, onChange, hint, placeholder, web }: { label: string; value?: string | null; onChange: (value: string) => void; hint?: string; placeholder?: string; web?: boolean }) => (
	<Field.Root hint={hint} error={web && !isWeb(value ?? '') ? 'Enter a full address that starts with https://' : undefined} width="100%">
		<Field.Label>{label}</Field.Label>
		<TextInput value={value ?? ''} placeholder={placeholder} onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)} />
		<Field.Hint />
		<Field.Error />
	</Field.Root>
);
const Long = ({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) => (
	<Field.Root width="100%">
		<Field.Label>{label}</Field.Label>
		<Textarea value={value} placeholder={placeholder} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)} />
	</Field.Root>
);
const Card = ({ children }: { children: React.ReactNode }) => <Box background="neutral0" shadow="tableShadow" hasRadius padding={6}>{children}</Box>;

function Company({ settings, set }: { settings: Settings; set: (next: Settings) => void }) {
	const { profile } = settings;
	const put = (key: keyof SiteProfile, value: unknown) => set({ ...settings, profile: { ...profile, [key]: value } });
	const text = (key: keyof SiteProfile, label: string, more: { placeholder?: string; web?: boolean; hint?: string } = {}) => (
		<Grid.Item alignItems="flex-start" col={6} s={12}><Text label={label} value={profile[key] as string} onChange={(v) => put(key, v)} {...more} /></Grid.Item>
	);
	const local = isLocal(profile.businessType);
	return (
		<Card>
			<Box paddingBottom={4}><Typography textColor="neutral600">Used for Organization schema, and as the publisher of every page.</Typography></Box>
			<Grid.Root gap={4}>
				{text('name', 'Name')}
				{text('url', 'Website address', { placeholder: 'https://example.com', web: true })}
				<Grid.Item alignItems="flex-start" col={12}><Long label="Description" value={profile.description ?? ''} onChange={(v) => put('description', v)} /></Grid.Item>
				<Grid.Item alignItems="flex-start" col={6} s={12}>
					<Select label="Type of organization" value={profile.businessType ?? 'Organization'} options={BUSINESS_TYPES.map((value) => ({ value, label: value.replace(/([a-z])([A-Z])/g, '$1 $2') }))} onChange={(v) => put('businessType', v)} />
				</Grid.Item>
				{text('logoUrl', 'Logo address', { placeholder: 'https://example.com/logo.png', web: true })}
				{text('email', 'Contact email')}
				{text('phone', 'Phone')}
				{text('street', 'Street address')}
				{text('city', 'City')}
				{text('region', 'State or region')}
				{text('postalCode', 'Postal code')}
				{text('country', 'Country code', { placeholder: 'US' })}
				{text('areaServed', 'Area served', { placeholder: 'Tampa Bay' })}
				{local && text('priceRange', 'Price range', { placeholder: '$$' })}
				{local && <Grid.Item alignItems="flex-start" col={12}><Long label="Opening hours, one per line" placeholder="Mo-Fr 09:00-17:00" value={(profile.openingHours ?? []).join('\n')} onChange={(v) => put('openingHours', lines(v))} /></Grid.Item>}
				<Grid.Item alignItems="flex-start" col={12}><Long label="Social and profile links, one per line" value={(profile.sameAs ?? []).join('\n')} onChange={(v) => put('sameAs', lines(v))} /></Grid.Item>
				<Grid.Item alignItems="flex-start" col={12}><Text label="Public address of Strapi" web value={settings.assetsUrl} onChange={(assetsUrl) => set({ ...settings, assetsUrl })} hint="Used for image links in schema when images are stored in Strapi." /></Grid.Item>
			</Grid.Root>
		</Card>
	);
}

type Key = keyof MappingOverride;
const TEXT = ['string', 'text', 'richtext', 'blocks'];
const PICKS: { key: Key; label: string; types?: string[]; many?: boolean; product?: boolean; hint?: string }[] = [
	{ key: 'title', label: 'Title' },
	{ key: 'metaTitle', label: 'SEO title', hint: 'Wins over the title when it is filled in.' },
	{ key: 'description', label: 'Description' },
	{ key: 'metaDescription', label: 'SEO description', hint: 'Wins over the description when it is filled in.' },
	{ key: 'content', label: 'Content', many: true, types: [...TEXT, 'component', 'dynamiczone', 'relation', 'json', 'customField'] },
	{ key: 'image', label: 'Main image', types: ['media', 'string', 'text'] },
	{ key: 'metaImage', label: 'SEO image', types: ['media', 'string', 'text'] },
	{ key: 'author', label: 'Author', types: ['relation', 'string', 'component'], hint: 'The name, job title, bio, photo and links of this person are published.' },
	{ key: 'published', label: 'Publish date', types: ['date', 'datetime'] },
	{ key: 'price', label: 'Price', types: ['integer', 'biginteger', 'decimal', 'float', 'string'], product: true },
	{ key: 'sku', label: 'SKU', types: ['string', 'uid', 'integer', 'biginteger'], product: true },
	{ key: 'brand', label: 'Brand', types: ['string', 'relation'], product: true, hint: 'Leave empty to use your company name.' },
	{ key: 'status', label: 'Status field', types: ['enumeration', 'string', 'boolean'] },
];

function Type({ type, own, set }: { type: ContentType; own: TypeSettings | undefined; set: (next: TypeSettings | undefined) => void }) {
	const current = (key: Key) => (own?.[key] === undefined ? type.defaults[key] : (own[key] ?? undefined)) as string | string[] | undefined;
	const put = (key: Key, value: unknown) => set({ ...own, [key]: value });
	const input = (key: Key, label: string, hint?: string) => <Grid.Item alignItems="flex-start" key={key} col={6} s={12}><Text label={label} hint={hint} value={current(key) as string} onChange={(v) => put(key, v || null)} /></Grid.Item>;
	const product = current('schemaType') === 'Product';
	return (
		<Card>
			<Checkbox checked={!!own} onCheckedChange={(v) => set(v === true ? {} : undefined)}>
				<Typography variant="delta">{type.label}</Typography>
			</Checkbox>
			{own && (
				<Flex direction="column" alignItems="stretch" gap={4} paddingTop={4}>
					{!type.public && !own.ignoreReadAccess && <Notice tone="warning">The Public role cannot read this content type, so it is left out of llms.txt and the sitemap.</Notice>}
					<Grid.Root gap={4}>
						<Grid.Item alignItems="flex-start" col={6} s={12}><Select label="Schema type" value={current('schemaType') as string} options={SCHEMA_TYPES.map((t) => ({ label: t, value: t }))} onChange={(v) => put('schemaType', v)} /></Grid.Item>
						{input('urlTemplate', 'Page address', 'Put field names in double braces, like {{slug}} or {{category.slug}}. An address that starts with / begins at your website address.')}
						{!type.single && input('homeSlug', 'Home page slug', 'The page with this slug is your home page. Leave empty if there is none.')}
						{PICKS.filter((p) => (!p.product || product) && (p.key !== 'status' || !type.drafts)).map(({ key, label, types, many, hint }) => {
							const chosen = current(key);
							const paths = [...type.fields.filter((f) => (types ?? TEXT).includes(f.type)).map((f) => f.path), ...(key === 'published' ? ['createdAt'] : []), ...[chosen ?? []].flat()];
							const options = [...new Set(paths)].map((path) => ({ label: path, value: path }));
							return (
								<Grid.Item alignItems="flex-start" key={key} col={many ? 12 : 6} s={12}>
									{many ? (
										<Field.Root hint="Everything that is shown on the page, in reading order." width="100%">
											<Field.Label>{label}</Field.Label>
											<MultiSelect withTags value={(chosen as string[]) ?? []} onChange={(v) => put(key, v)} onClear={() => put(key, [])} placeholder="None">
												{options.map((o) => <MultiSelectOption key={o.value} value={o.value}>{o.label}</MultiSelectOption>)}
											</MultiSelect>
											<Field.Hint />
										</Field.Root>
									) : <Select label={label} hint={hint} value={chosen as string} options={options} onChange={(v) => put(key, v)} onClear={() => put(key, null)} />}
								</Grid.Item>
							);
						})}
						{product && input('currency', 'Currency code', 'For example USD.')}
						{!type.drafts && !!current('status') && input('statusValue', 'Status that means published')}
					</Grid.Root>
					<Field.Root hint="For websites that read Strapi with an API token. Only published content is listed, but anyone can open those files, and they contain the full text of each page.">
						<Checkbox checked={!!own.ignoreReadAccess} onCheckedChange={(v) => set({ ...own, ignoreReadAccess: v === true })}>Show in llms.txt and the sitemap, even if the Public role cannot read it</Checkbox>
						<Field.Hint />
					</Field.Root>
				</Flex>
			)}
		</Card>
	);
}

const BOT_GROUPS = [
	['Search and answers', 'search'],
	['Fetching a page for a user', 'agent'],
	['Model training', 'training'],
] as const;

function Crawlers({ settings, set }: { settings: Settings; set: (next: Settings) => void }) {
	const { blockedBots } = settings;
	const toggle = (slug: string) => set({ ...settings, blockedBots: blockedBots.includes(slug) ? blockedBots.filter((b) => b !== slug) : [...blockedBots, slug] });
	return (
		<Card>
			<Flex direction="column" alignItems="stretch" gap={5}>
				<Typography textColor="neutral600">Untick a crawler to block it in robots.txt. Blocking a search crawler can stop that service from citing you. Training crawlers can be blocked without affecting search.</Typography>
				{BOT_GROUPS.map(([title, category]) => (
					<Box key={category}>
						<Typography variant="delta" tag="h3">{title}</Typography>
						<Grid.Root gap={3} paddingTop={3}>
							{AI_BOTS.filter((b) => b.category === category).map((bot) => (
								<Grid.Item key={bot.slug} col={4} s={12} direction="column" alignItems="flex-start">
									<Checkbox checked={!blockedBots.includes(bot.slug)} onCheckedChange={() => toggle(bot.slug)}>{bot.slug}</Checkbox>
									<Typography variant="pi" textColor="neutral600">{bot.company}. {bot.desc}</Typography>
								</Grid.Item>
							))}
						</Grid.Root>
					</Box>
				))}
				<Text label="Sitemap address" web placeholder="https://example.com/sitemap.xml" hint="Leave empty to use /sitemap.xml on your website address." value={settings.sitemapUrl} onChange={(sitemapUrl) => set({ ...settings, sitemapUrl })} />
			</Flex>
		</Card>
	);
}

function SettingsForm() {
	const { get, put } = useFetchClient();
	const { toggleNotification } = useNotification();
	const [data, setData] = useState<SettingsResponse | null>(null);
	const [settings, setSettings] = useState<Settings | null>(null);
	const [error, setError] = useState('');
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		get<SettingsResponse>(`${API}/settings`).then(({ data: loaded }) => {
			setData(loaded);
			const address = (window as unknown as { strapi?: { backendURL?: string } }).strapi?.backendURL ?? '';
			// Only before the first save, so an emptied field stays empty.
			setSettings(loaded.settings.profile.name || loaded.settings.assetsUrl ? loaded.settings : { ...loaded.settings, assetsUrl: address });
		}, (e) => setError(messageOf(e)));
	}, [get]);

	if (error) return <Box padding={8}><Notice tone="danger">{error}</Notice></Box>;
	if (!data || !settings) return <Page.Loading />;

	const valid = [settings.profile.url, settings.profile.logoUrl, settings.assetsUrl, settings.sitemapUrl].every((v) => isWeb(v ?? ''));
	const save = async () => {
		setSaving(true);
		try {
			const saved = await put<Settings>(`${API}/settings`, settings);
			setSettings(saved.data);
			forgetTypes();
			toggleNotification({ type: 'success', message: 'Settings saved. Open the content audit to update the schema of pages that are already published.' });
		} catch (e) {
			toggleNotification({ type: 'danger', message: messageOf(e) });
		}
		setSaving(false);
	};
	const setType = (uid: string, next: TypeSettings | undefined) => {
		const { [uid]: _, ...rest } = settings.types;
		setSettings({ ...settings, types: next ? { ...rest, [uid]: next } : rest });
	};

	return (
		<Page.Main>
			<Page.Title>AEO Ultimate settings</Page.Title>
			<Layouts.Header title="AEO Ultimate" subtitle="Your company, your pages, and which AI crawlers may read them." primaryAction={<Button loading={saving} disabled={!valid} onClick={() => void save()}>Save</Button>} />
			<Layouts.Content>
				<Tabs.Root defaultValue="company" variant="simple">
					<Tabs.List aria-label="Settings">
						<Tabs.Trigger value="company">Company profile</Tabs.Trigger>
						<Tabs.Trigger value="pages">Pages</Tabs.Trigger>
						<Tabs.Trigger value="crawlers">AI crawlers</Tabs.Trigger>
					</Tabs.List>
					<Tabs.Content value="company"><Box paddingTop={4}><Company settings={settings} set={setSettings} /></Box></Tabs.Content>
					<Tabs.Content value="pages">
						<Flex direction="column" alignItems="stretch" gap={4} paddingTop={4}>
							<Typography textColor="neutral600">Tick every content type that is a page on your website, then check which field holds what. Leave out content such as authors and categories if they have no page of their own.</Typography>
							{data.types.map((type) => <Type key={type.uid} type={type} own={settings.types[type.uid]} set={(next) => setType(type.uid, next)} />)}
							{!data.types.length && <Notice>There are no content types yet. Add one in the Content-Type Builder.</Notice>}
						</Flex>
					</Tabs.Content>
					<Tabs.Content value="crawlers"><Box paddingTop={4}><Crawlers settings={settings} set={setSettings} /></Box></Tabs.Content>
				</Tabs.Root>
			</Layouts.Content>
		</Page.Main>
	);
}

export default function SettingsPage() {
	return <Page.Protect permissions={[{ action: PERMISSIONS.settings, subject: null }]}><SettingsForm /></Page.Protect>;
}
