import { PERMISSIONS } from '../types.js';
import { FILES } from './files.js';

const can = (action: string) => ({ policies: ['admin::isAuthenticatedAdmin', { name: 'admin::hasPermissions', config: { actions: [action] } }] });

/** The three used by the editor panel check what this person may do with that one item instead. */
const signedIn = { policies: ['admin::isAuthenticatedAdmin'] };

export const adminRoutes = [
	{ method: 'POST', path: '/analyze', handler: 'admin.analyze', config: signedIn },
	{ method: 'POST', path: '/type', handler: 'admin.type', config: signedIn },
	{ method: 'POST', path: '/refresh', handler: 'admin.refresh', config: signedIn },
	{ method: 'GET', path: '/overview', handler: 'admin.overview', config: can(PERMISSIONS.read) },
	{ method: 'GET', path: '/audit', handler: 'admin.audit', config: can(PERMISSIONS.read) },
	{ method: 'POST', path: '/rebuild', handler: 'admin.rebuild', config: can(PERMISSIONS.read) },
	{ method: 'GET', path: '/settings', handler: 'admin.getSettings', config: can(PERMISSIONS.settings) },
	{ method: 'PUT', path: '/settings', handler: 'admin.putSettings', config: can(PERMISSIONS.settings) },
];

export const fileRoutes = Object.keys(FILES).map((file) => ({ method: 'GET', path: `/${file}`, handler: `files.${file.replace(/\W/g, '_')}`, config: { auth: false } }));
