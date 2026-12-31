import type { SVGProps } from 'react';
import { useTheme } from 'styled-components';

/** A page with an answer mark. Strapi's menu passes the name of a theme colour as the fill. */
export const Icon = ({ fill = 'currentColor', ...props }: SVGProps<SVGSVGElement>) => {
	const colors = (useTheme() as unknown as { colors?: Record<string, string> } | undefined)?.colors;
	return (
		<svg viewBox="0 0 32 32" width="16" height="16" fill={colors?.[fill] ?? fill} aria-hidden="true" {...props}>
			<path d="M7 3h13l7 7v17a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 3v20h16V12h-6V6H8Zm3 13.4 2-2 2.3 2.3 4.7-4.7 2 2-6.7 6.7-4.3-4.3Z" />
		</svg>
	);
};
