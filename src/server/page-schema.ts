/** The one table this plugin adds. The project's own content types are never changed. */
export default {
	kind: 'collectionType',
	collectionName: 'aeo_ultimate_pages',
	info: { singularName: 'page', pluralName: 'pages', displayName: 'AEO Ultimate page' },
	options: { draftAndPublish: false },
	pluginOptions: { 'content-manager': { visible: false }, 'content-type-builder': { visible: false } },
	attributes: {
		contentType: { type: 'string', required: true, configurable: false },
		relatedId: { type: 'string', required: true, configurable: false },
		language: { type: 'string', configurable: false },
		schemaType: { type: 'string', configurable: false },
		value: { type: 'json', configurable: false },
		score: { type: 'integer', configurable: false },
		signature: { type: 'string', configurable: false },
	},
	indexes: [{ name: 'aeo_ultimate_pages_related_idx', columns: ['related_id', 'content_type'] }],
};
