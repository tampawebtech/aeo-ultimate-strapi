import { Box, Button, Field, Flex, SingleSelect, SingleSelectOption, Typography } from '@strapi/design-system';
import { useState, type ReactNode } from 'react';
import type { Check } from '../engine/score.js';
import { PLUGIN_ID } from '../types.js';

export const API = `/${PLUGIN_ID}`;
export const DISCLAIMER = 'The score is a writing checklist. It does not measure or promise citations in AI answers.';

type Tone = 'success' | 'warning' | 'danger';
const toneOf = (score: number): Tone => (score >= 80 ? 'success' : score >= 50 ? 'warning' : 'danger');

export const Score = ({ value, big }: { value: number; big?: boolean }) => {
	const tone = toneOf(value);
	return (
		<Flex background={`${tone}100`} hasRadius justifyContent="center" minWidth={big ? '6rem' : '4rem'} paddingTop={big ? 3 : 1} paddingBottom={big ? 3 : 1} paddingLeft={2} paddingRight={2} shrink={0}>
			<Typography variant={big ? 'alpha' : 'omega'} fontWeight="bold" textColor={`${tone}700`}>{value}</Typography>
		</Flex>
	);
};

const GROUPS = ['Answers', 'Structure', 'Metadata', 'Trust'] as const;
const STATES = { pass: ['success', 'Passed', '✓'], part: ['warning', 'Partly there', '!'], fail: ['danger', 'Needs work', '✕'] } as const;

export const Checks = ({ checks }: { checks: Check[] }) => (
	<Flex direction="column" alignItems="stretch" gap={4}>
		{GROUPS.map((group) => (
			<Box key={group}>
				<Typography variant="sigma" textColor="neutral600">{group}</Typography>
				<Flex tag="ul" direction="column" alignItems="stretch" gap={2} paddingTop={2}>
					{checks.filter((c) => c.group === group).map((c) => {
						const [tone, label, mark] = STATES[c.pass ? 'pass' : c.earned > 0 ? 'part' : 'fail'];
						return (
							<Flex key={c.id} tag="li" alignItems="flex-start" gap={2}>
								<Flex role="img" aria-label={label} background={`${tone}100`} justifyContent="center" width="1.8rem" height="1.8rem" shrink={0} borderRadius="50%" marginTop="1px">
									<Typography variant="pi" fontWeight="bold" textColor={`${tone}700`} lineHeight="1">{mark}</Typography>
								</Flex>
								<Box minWidth={0} flex="1">
									<Flex justifyContent="space-between" gap={2}>
										<Typography variant="omega">{c.label}</Typography>
										<Typography variant="pi" textColor="neutral600">{c.earned}/{c.possible}</Typography>
									</Flex>
									<Typography variant="pi" textColor="neutral600" tag="p">{c.detail}</Typography>
								</Box>
							</Flex>
						);
					})}
				</Flex>
			</Box>
		))}
	</Flex>
);

export const Notice = ({ tone = 'neutral', children }: { tone?: 'neutral' | 'warning' | 'danger'; children: ReactNode }) => (
	<Box background={`${tone}100`} hasRadius padding={3} role={tone === 'danger' ? 'alert' : undefined}>
		<Typography textColor={tone === 'neutral' ? 'neutral800' : `${tone}700`}>{children}</Typography>
	</Box>
);

export function CodeBlock({ name, text }: { name: string; text: string }) {
	const [copied, setCopied] = useState('');
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setCopied('Copied');
		} catch {
			// Browsers only allow this on https and localhost.
			setCopied('Select the text to copy it');
		}
		setTimeout(() => setCopied(''), 2000);
	};
	return (
		<Box borderColor="neutral200" hasRadius overflow="hidden">
			<Flex justifyContent="space-between" gap={2} background="neutral100" paddingLeft={3} paddingRight={2} paddingTop={2} paddingBottom={2}>
				<Typography fontWeight="semiBold" style={{ overflowWrap: 'anywhere' }}>{name}</Typography>
				<Button variant="tertiary" size="S" onClick={copy}>{copied || 'Copy'}</Button>
			</Flex>
			<Box background="neutral0" padding={3} maxHeight="36rem" overflow="auto" tabIndex={0} role="region" aria-label={name}>
				<Typography tag="pre" variant="pi" style={{ fontFamily: 'monospace' }}>{text}</Typography>
			</Box>
		</Box>
	);
}

export const Select = ({ label, value, options, onChange, hint, disabled, onClear, size }: { label: string; value?: string | null; options: { label: string; value: string }[]; onChange: (value: string) => void; hint?: string; disabled?: boolean; onClear?: () => void; size?: 'S' | 'M' }) => (
	<Field.Root hint={hint} width="100%">
		<Field.Label>{label}</Field.Label>
		<SingleSelect value={value ?? null} disabled={disabled} onChange={(v) => onChange(String(v))} onClear={onClear} clearLabel="Clear" placeholder="None" size={size}>
			{options.map((o) => <SingleSelectOption key={o.value} value={o.value}>{o.label}</SingleSelectOption>)}
		</SingleSelect>
		<Field.Hint />
	</Field.Root>
);

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text);

/** What Strapi answered, or a plain sentence. */
export const messageOf = (error: unknown, fallback = 'Something went wrong.') => (error instanceof Error && error.message ? error.message : fallback);
