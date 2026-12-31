import { Box, Button, Checkbox, Dialog, Flex, Grid, Link, Table, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system';
import { ConfirmDialog, useFetchClient } from '@strapi/strapi/admin';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import type { AuditResponse, AuditRow, Overview } from '../server/admin.js';
import { API, Notice, Score, Select, messageOf } from './parts.js';

type Row = AuditRow & { model: string };
const SHOW = [
	{ label: 'Every page', value: 'all' },
	{ label: 'Scoring under 50', value: 'low' },
	{ label: 'Duplicate titles or descriptions', value: 'duplicate' },
	{ label: 'Under 300 words', value: 'thin' },
	{ label: 'Need schema saved', value: 'schema' },
];
const BATCH = 10;
const normal = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export function Audit({ overview }: { overview: Overview }) {
	const { get, post } = useFetchClient();
	const { types, locales } = overview;
	const [locale, setLocale] = useState(locales[0]?.code ?? '');
	const [rows, setRows] = useState<Row[]>([]);
	const [problems, setProblems] = useState<string[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState('');
	const [confirm, setConfirm] = useState(false);
	const [filter, setFilter] = useState('all');
	const [show, setShow] = useState('all');
	const [liveOnly, setLiveOnly] = useState(false);
	const [shown, setShown] = useState(100);
	const run = useRef(0);
	const byUid = useMemo(() => new Map(types.map((t) => [t.uid, t])), [types]);
	const nameOf = (uid: string) => byUid.get(uid)?.label ?? uid;

	const check = useCallback(async () => {
		const mine = ++run.current;
		setLoading(true);
		setRows([]);
		setProblems([]);
		for (const { uid, label } of types) {
			try {
				for (let page = 1; ; page++) {
					const { data } = await get<AuditResponse>(`${API}/audit`, { params: { model: uid, page, ...(locale ? { locale } : {}) } });
					if (run.current !== mine) return;
					setRows((all) => [...all, ...data.rows.map((r) => ({ ...r, model: uid }))]);
					if (data.notice) setProblems((all) => [...all, `${label}: ${data.notice}`]);
					if (!data.more) break;
				}
			} catch (e) {
				if (run.current !== mine) return;
				setProblems((all) => [...all, `${label}: ${messageOf(e)}`]);
			}
		}
		setLoading(false);
	}, [types, locale, get]);

	useEffect(() => {
		void check();
		return () => void run.current++;
	}, [check]);

	const duplicates = useMemo(() => {
		const counts = { title: new Map<string, number>(), description: new Map<string, number>() };
		for (const row of rows) for (const key of ['title', 'description'] as const) counts[key].set(normal(row[key]), (counts[key].get(normal(row[key])) ?? 0) + 1);
		return (row: Row) => (['title', 'description'] as const).filter((key) => row[key] && (counts[key].get(normal(row[key])) ?? 0) > 1);
	}, [rows]);

	const filtered = useMemo(() => {
		const tests: Record<string, (r: Row) => boolean> = { low: (r) => r.score < 50, duplicate: (r) => duplicates(r).length > 0, thin: (r) => r.words < 300, schema: (r) => r.update };
		return rows.filter((r) => (filter === 'all' || r.model === filter) && (!liveOnly || r.live) && (tests[show]?.(r) ?? true)).sort((a, b) => a.score - b.score);
	}, [rows, filter, show, liveOnly, duplicates]);
	const outdated = filtered.filter((r) => r.update);

	async function save() {
		setConfirm(false);
		const failed: string[] = [];
		let done = 0;
		for (const { uid, label } of types) {
			const items = outdated.filter((r) => r.model === uid);
			// Small steps, so no request runs long enough to be cut off.
			for (let i = 0; i < items.length; i += BATCH) {
				setSaving(`Saved ${done} of ${outdated.length}…`);
				const batch = items.slice(i, i + BATCH);
				try {
					const { data } = await post<{ failed: { id: string; error: string }[] }>(`${API}/rebuild`, { model: uid, documentIds: batch.map((r) => r.documentId) });
					for (const f of data.failed) failed.push(`${batch.find((r) => r.documentId === f.id)?.title || f.id} was not saved. ${f.error}`);
				} catch (e) {
					failed.push(`${label}: some schema was not saved. ${messageOf(e)}`);
				}
				done += batch.length;
			}
		}
		await check();
		setProblems((all) => [...all, ...failed]);
		setSaving('');
	}

	function download() {
		// A leading apostrophe stops spreadsheets from running a cell as a formula.
		const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
		const lines = filtered.map((r) => [nameOf(r.model), r.documentId, r.title, r.url, r.score, r.words, r.live ? 'yes' : 'no', duplicates(r).join(' and '), r.fixes.join(', '), r.schema]);
		const csv = [['Content type', 'ID', 'Title', 'URL', 'Score', 'Words', 'Published', 'Duplicate', 'Fix first', 'Schema'], ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
		link.download = 'aeo-audit.csv';
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}

	const linkTo = (row: Row) => {
		const type = byUid.get(row.model);
		const language = type?.localized && locale ? `?plugins[i18n][locale]=${encodeURIComponent(locale)}` : '';
		return type?.single ? `/content-manager/single-types/${row.model}${language}` : `/content-manager/collection-types/${row.model}/${row.documentId}${language}`;
	};

	const busy = loading || !!saving;
	const average = rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : null;
	const stats: [string, number | string][] = [
		['Average score', average ?? '–'],
		['Pages checked', rows.length],
		['Scoring under 50', rows.filter((r) => r.score < 50).length],
		['Duplicate titles or descriptions', rows.filter((r) => duplicates(r).length).length],
		['Need schema saved', rows.filter((r) => r.update).length],
	];
	return (
		<Flex direction="column" alignItems="stretch" gap={5}>
			{problems.map((p) => <Notice key={p} tone="warning">{p}</Notice>)}
			<Flex gap={3} wrap="wrap" alignItems="stretch">
				{stats.map(([label, value]) => (
					<Box key={label} background="neutral0" shadow="tableShadow" hasRadius padding={4} flex="1 1 15rem">
						<Typography variant="alpha" tag="p">{value}</Typography>
						<Typography variant="pi" textColor="neutral600">{label}</Typography>
					</Box>
				))}
			</Flex>
			<Grid.Root gap={4}>
				{locales.length > 1 && <Grid.Item col={3} s={12}><Select label="Language" value={locale} disabled={!!saving} options={locales.map((l) => ({ label: l.name, value: l.code }))} onChange={setLocale} /></Grid.Item>}
				<Grid.Item col={3} s={12}><Select label="Content type" value={filter} options={[{ label: 'All content types', value: 'all' }, ...types.map((t) => ({ label: t.label, value: t.uid }))]} onChange={(v) => { setFilter(v); setShown(100); }} /></Grid.Item>
				<Grid.Item col={3} s={12}><Select label="Show" value={show} options={SHOW} onChange={(v) => { setShow(v); setShown(100); }} /></Grid.Item>
				<Grid.Item col={3} s={12} alignItems="flex-end"><Box paddingBottom={2}><Checkbox checked={liveOnly} onCheckedChange={(v) => setLiveOnly(v === true)}>Published only</Checkbox></Box></Grid.Item>
			</Grid.Root>
			<Flex gap={2} wrap="wrap">
				<Button variant="tertiary" disabled={busy || !filtered.length} onClick={download}>Download CSV</Button>
				<Button variant="tertiary" disabled={busy} onClick={() => void check()}>Check again</Button>
				<Dialog.Root open={confirm} onOpenChange={setConfirm}>
					<Dialog.Trigger><Button disabled={busy || !outdated.length}>{outdated.length || loading ? `Save schema for ${outdated.length}` : 'All schema is saved'}</Button></Dialog.Trigger>
					<ConfirmDialog variant="default" title={`Save schema for ${outdated.length === 1 ? '1 page' : `${outdated.length} pages`}?`} onConfirm={() => void save()}>
						This only updates the schema that AEO Ultimate stores. Your content, dates and drafts stay as they are.
					</ConfirmDialog>
				</Dialog.Root>
				<Typography textColor="neutral600" aria-live="polite">{saving || (loading ? `Checked ${rows.length} pages so far…` : '')}</Typography>
			</Flex>
			{filtered.length > 0 && (
				<Table colCount={5} rowCount={Math.min(shown, filtered.length) + 1}>
					<Thead>
						<Tr>{['Score', 'Page', 'Content type', 'Fix first', 'Schema'].map((h) => <Th key={h}><Typography variant="sigma" textColor="neutral600">{h}</Typography></Th>)}</Tr>
					</Thead>
					<Tbody>
						{filtered.slice(0, shown).map((row) => (
							<Tr key={`${row.model}/${row.documentId}`}>
								<Td><Score value={row.score} /></Td>
								<Td>
									<Box maxWidth="32rem" paddingTop={2} paddingBottom={2} style={{ whiteSpace: 'normal' }}>
										<Link tag={NavLink} to={linkTo(row)}>{row.title || 'Untitled'}</Link>
										<Typography variant="pi" textColor="neutral600" tag="p">
											{[!row.live && 'Not published', duplicates(row).length > 0 && `Same ${duplicates(row).join(' and ')} as another page`].filter(Boolean).join('. ')}
										</Typography>
									</Box>
								</Td>
								<Td><Typography>{nameOf(row.model)}</Typography></Td>
								<Td><Box maxWidth="28rem" style={{ whiteSpace: 'normal' }}><Typography variant="pi">{row.fixes.join(', ') || 'Nothing'}</Typography></Box></Td>
								<Td><Typography variant="pi">{row.schema}</Typography></Td>
							</Tr>
						))}
					</Tbody>
				</Table>
			)}
			{!loading && !filtered.length && <Typography textColor="neutral600">No pages to show.</Typography>}
			{shown < filtered.length && <Box><Button variant="tertiary" onClick={() => setShown(shown + 100)}>Show more</Button></Box>}
		</Flex>
	);
}
