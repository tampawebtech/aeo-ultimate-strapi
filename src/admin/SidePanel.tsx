import { Box, Button, Flex, Link, Typography } from '@strapi/design-system';
import { useFetchClient, useForm, useQueryParams } from '@strapi/strapi/admin';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { SCHEMA_TYPES } from '../engine/types.js';
import type { AnalyzeResponse } from '../server/admin.js';
import { PLUGIN_ID } from '../types.js';
import { API, Checks, CodeBlock, DISCLAIMER, Notice, Score, Select, clip, messageOf } from './parts.js';

interface PanelProps {
	model: string;
	documentId?: string;
	activeTab?: string | null;
	document?: { updatedAt?: string; publishedAt?: string | null };
}

/** Content types known not to be pages, so their panel does not flash up each time. */
const off = new Set<string>();
export const forgetTypes = () => off.clear();

/** The panel beside the editor. Strapi hides it when this returns null. */
export function SidePanel({ model, documentId, activeTab, document }: PanelProps) {
	const [hidden, setHidden] = useState('');
	const saved = `${document?.updatedAt ?? ''}${document?.publishedAt ?? ''}`;
	const content = useMemo(
		() => <Panel key={`${model}/${documentId}`} model={model} documentId={documentId} published={activeTab === 'published'} saved={saved} onOff={() => { off.add(model); setHidden(model); }} />,
		[model, documentId, activeTab, saved],
	);
	return off.has(model) || hidden === model ? null : { title: 'AEO Ultimate', content };
}

const useLocale = () => {
	const [{ query }] = useQueryParams<{ plugins?: { i18n?: { locale?: string } } }>();
	return query.plugins?.i18n?.locale;
};

function Panel({ model, documentId, published, saved, onOff }: { model: string; documentId?: string; published: boolean; saved: string; onOff: () => void }) {
	const { post } = useFetchClient();
	const locale = useLocale();
	const values = useForm('AeoPanel', (form) => form.values);
	const modified = useForm('AeoPanel', (form) => form.modified);
	const disabled = useForm('AeoPanel', (form) => form.disabled);
	const onChange = useForm('AeoPanel', (form) => form.onChange);

	const [result, setResult] = useState<AnalyzeResponse | null>(null);
	const [error, setError] = useState('');
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [version, setVersion] = useState(0);
	const asked = useRef(false);

	const target = useMemo(() => ({ model, documentId, locale }), [model, documentId, locale]);
	// Without changes the saved item is scored as it is.
	const body = useMemo(
		() => JSON.stringify({ ...target, status: published ? 'published' : 'draft', data: !published && (modified || !documentId) ? values : undefined }),
		[target, published, modified, documentId, values],
	);

	useEffect(() => {
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			asked.current = true;
			try {
				const { data } = await post<AnalyzeResponse>(`${API}/analyze`, JSON.parse(body), { signal: abort.signal });
				if (abort.signal.aborted) return;
				if (data.off) return onOff();
				setResult(data);
				setError('');
			} catch (e) {
				if (!abort.signal.aborted) setError(messageOf(e, 'The score could not be worked out.'));
			}
		}, asked.current ? 500 : 0);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [body, saved, version]);

	if (result?.hidden) return <Typography>You do not have access to everything on this page, so it cannot be scored here. Its schema is still built from the whole page.</Typography>;
	if (!result?.checks || !result.page) return error ? <Notice tone="danger">{error}</Notice> : <Typography textColor="neutral600" aria-live="polite">Working out the score…</Typography>;

	const { page, checks, score = 0, descriptionPaths = [], opening = '', schema, state, canPick, drafts } = result;
	const failing = checks.filter((c) => !c.pass).length;
	// A component that was not added to the page yet has no field to fill.
	const descriptionPath = descriptionPaths.find((path) => path.split('.').slice(0, -1).reduce<unknown>((o, key) => (o as Record<string, unknown> | null)?.[key], values)) ?? '';
	const canFill = !published && !disabled && !page.description && opening.length >= 40 && !!descriptionPath;

	const change = async (path: string, extra = {}) => {
		setBusy(true);
		try {
			await post(`${API}${path}`, { ...target, ...extra });
			setVersion((v) => v + 1);
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};

	const settings = <Link tag={NavLink} to={`/settings/${PLUGIN_ID}`}>settings</Link>;
	const when = drafts ? 'publish' : 'save';
	const text = !schema
		? !page.title ? 'Schema needs a title.' : <>Schema needs a complete page address. Fill in the fields it uses, and check the website address and page address in the {settings}.</>
		: state === 'current' ? 'The saved schema matches this content.'
		: state === 'unpublished' ? `The schema is saved when you ${when}.`
		: state === 'waiting' ? `The live page has its schema. It is updated with these changes when you ${when}.`
		: state === 'missing' ? 'The live page has no saved schema yet.' : 'The saved schema of the live page is out of date.';

	return (
		<Flex direction="column" alignItems="stretch" gap={4} width="100%">
			{error && <Notice tone="danger">{error}</Notice>}
			<Flex gap={3}>
				<Score big value={score} />
				<Box>
					<Typography fontWeight="semiBold" tag="p">Score out of 100</Typography>
					<Typography variant="pi" textColor="neutral600">{result.words} words, {failing} of {checks.length} checks to improve</Typography>
				</Box>
			</Flex>

			<Flex direction="column" alignItems="stretch" gap={1} background="neutral100" hasRadius padding={3} style={{ overflowWrap: 'anywhere' }}>
				<Typography variant="sigma" textColor="neutral600">Search preview</Typography>
				<Typography variant="pi" textColor="neutral600">{page.url || 'No page address yet'}</Typography>
				<Typography fontWeight="semiBold">{clip(page.title, 60) || 'No title yet'}</Typography>
				<Typography variant="pi">{clip(page.description, 160) || 'No description yet'}</Typography>
				{canFill && <Button variant="tertiary" size="S" marginTop={2} style={{ height: 'auto' }} onClick={() => onChange(descriptionPath, clip(opening, 158))}>Use the opening paragraph</Button>}
			</Flex>

			<Checks checks={checks} />

			<Select
				label="Schema type" size="S" disabled={!canPick || busy} value={result.schemaType ?? 'default'}
				hint={documentId ? 'Applies at once, without saving the page.' : 'Save the page first to change this.'}
				options={[{ label: `Default (${result.defaultType})`, value: 'default' }, ...SCHEMA_TYPES.map((t) => ({ label: t, value: t }))]}
				onChange={(v) => void change('/type', { schemaType: v === 'default' ? null : v })}
			/>

			<Typography variant="pi" aria-live="polite">{text}</Typography>
			{schema && canPick && (state === 'missing' || state === 'outdated') && <Button variant="secondary" size="S" loading={busy} onClick={() => void change('/refresh')}>Update schema</Button>}
			{schema && <Button variant="tertiary" size="S" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} JSON-LD</Button>}
			{open && schema && <CodeBlock name="JSON-LD" text={JSON.stringify(schema, null, 2)} />}
			<Typography variant="pi" textColor="neutral600">{DISCLAIMER}</Typography>
		</Flex>
	);
}
