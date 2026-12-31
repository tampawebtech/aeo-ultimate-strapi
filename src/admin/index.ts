import { PERMISSIONS, PLUGIN_ID } from '../types.js';
import { Icon } from './Icon.js';
import { SidePanel } from './SidePanel.js';

const permission = (action: string) => [{ action, subject: null }];

/* eslint-disable @typescript-eslint/no-explicit-any */
export default {
	register(app: any) {
		app.addMenuLink({
			to: `plugins/${PLUGIN_ID}`,
			icon: Icon,
			intlLabel: { id: `${PLUGIN_ID}.name`, defaultMessage: 'AEO Ultimate' },
			permissions: permission(PERMISSIONS.read),
			Component: () => import('./HomePage.js'),
		});
		app.addSettingsLink('global', {
			id: PLUGIN_ID,
			to: PLUGIN_ID,
			intlLabel: { id: `${PLUGIN_ID}.name`, defaultMessage: 'AEO Ultimate' },
			permissions: permission(PERMISSIONS.settings),
			Component: () => import('./SettingsPage.js'),
		});
		app.registerPlugin({ id: PLUGIN_ID, name: 'AEO Ultimate' });
	},
	bootstrap(app: any) {
		app.getPlugin('content-manager').apis.addEditViewSidePanel([SidePanel]);
	},
};
