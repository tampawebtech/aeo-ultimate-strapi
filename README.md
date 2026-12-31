# AEO Ultimate for Strapi

Answer Engine Optimization for Strapi 5. Score your content for AI answers while you write it, and publish the structured data that describes it.

It is free, runs entirely inside your own Strapi project, and sends nothing to outside services. There is no usage tracking.

![The score panel next to an article in the Strapi editor](https://raw.githubusercontent.com/tampawebtech/aeo-ultimate-strapi/main/screenshots/editor.png)

## What it does

- **Live AEO score.** A panel in the editor checks the opening paragraph, question headings, FAQs, lists, heading order, depth, internal links, title, description, alt text, author details, sources and more. It updates as you type, and each check says what to fix.
- **Search preview.** Shows the page address, title and description as you type, and can fill an empty description from your opening paragraph.
- **JSON-LD schema.** Builds one connected graph per page: your organization or local business, breadcrumbs, FAQs when the content has real questions and answers, and the page itself as an Article, BlogPosting, NewsArticle, WebPage, AboutPage, ContactPage, Service or Product with its price.
- **Kept up to date.** Schema is rebuilt whenever a page is saved, published or unpublished, including through the API.
- **Leaves your content alone.** Schema is kept in the plugin's own table. It adds no fields to your content types, and never changes your dates, drafts or publish state.
- **Author details.** Job title, bio, photo and profile links are read from your author content type and added to the schema.
- **Every kind of content.** Reads the Blocks editor, Markdown and HTML rich text, components, dynamic zones, and related entries such as a list of questions. Works with collection types and single types.
- **Works with SEO components.** A title, description and image in a component such as `shared.seo`, the one Strapi's SEO plugin uses, are used when they are filled in.
- **Content audit.** Scores every page in the content types you choose, lowest first. Finds duplicate titles and descriptions, thin pages and missing schema, saves schema for existing pages in one go, and exports to CSV.
- **llms.txt, llms-full.txt and sitemap.xml.** Served live from your published pages. Drafts are never included.
- **robots.txt.** Allow or block 26 AI crawlers.
- **Languages.** Each language has its own score and schema.
- **Code for your site.** Copy-paste files for Next.js, Astro and Nuxt, filled in with your own content type and field names.

The score is a writing checklist. It does not measure or promise citations in ChatGPT, Gemini or any other service.

![The content audit, lowest score first](https://raw.githubusercontent.com/tampawebtech/aeo-ultimate-strapi/main/screenshots/audit.png)

## Compatibility

Needs Strapi 5. Tested with Strapi 5.68 on Node 24 with SQLite, as a production build. Other databases, older Strapi 5 versions and Strapi Cloud have not been tested yet.

The website code was built and run with Next.js 16, Astro 7 and Nuxt 4.

## Set up

1. Install it in your Strapi project, then build the admin panel and start Strapi again:

   ```bash
   npm install strapi-plugin-aeo-ultimate
   npm run build
   ```

   Strapi turns the plugin on by itself and adds one table, `aeo_ultimate_pages`.
2. Open **Settings → AEO Ultimate**. Fill in your company profile and website address.
3. Under **Pages**, tick the content types that are pages on your website. Check the suggested fields and page addresses, then press **Save**.
4. Open **AEO Ultimate** in the main menu and press **Save schema** to add schema to the pages you have already published.
5. Open **Add to your site** and copy the code into your website. Nothing appears on your website until you do this.

Super admins can use everything. For other roles, go to **Settings → Roles → Plugins → AEO Ultimate** to let them open the audit or change the settings. The score panel follows each person's own access to the content.

## Reading the schema

Add `aeo=true` to a normal REST request:

```
GET /api/articles?filters[slug][$eq]=my-article&aeo=true
```

Each entry then has:

```json
{
  "aeo": {
    "schema": { "@context": "https://schema.org", "@graph": [] },
    "meta": { "title": "", "description": "", "url": "", "image": "" }
  }
}
```

Strapi's own permissions apply, for the Public role and for API tokens. Requests without `aeo=true` are not changed. Drafts have no schema.

## Files

| Address | |
| --- | --- |
| `/api/aeo-ultimate/llms.txt` | Your pages, with titles and descriptions |
| `/api/aeo-ultimate/llms-full.txt` | The same pages with their full text |
| `/api/aeo-ultimate/sitemap.xml` | For search engines |
| `/api/aeo-ultimate/robots.txt` | Your AI crawler choices |

**Add to your site** has the code that serves these from your own address, such as `/llms.txt`. Add `?locale=fr` for another language.

## Good to know

- The public files list what the Public role can read. If your website reads Strapi with an API token instead, turn on **Show in llms.txt and the sitemap** for that content type. Anyone can open those files.
- A change can take up to a minute to appear in the public files.
- Changing your company profile, an author or another related entry makes saved schema out of date. The audit shows which pages need it saved again.
- Private fields are never read. Email addresses of authors are never published. If the author field points to the accounts people log in with, it is not used until you pick it.
- Someone who cannot read everything on a page sees no score for it. Its schema is still built from the whole page.
- If FAQ answers come from a related content type that a visitor cannot read, they are left out of the schema for that visitor.
- Strapi changes `publishedAt` every time you publish, so the publish date in schema comes from a date field of yours, or the date the entry was created.
- In components, text is found by field type and name. In short text fields, use names like `title`, `heading`, `content`, `text`, `question` and `answer`.
- `aeo=true` works on Strapi's own REST routes, not on custom controllers or GraphQL.
- `llms-full.txt` stops at 5 MB, and the sitemap at 50,000 pages.
- robots.txt replaces the one your site has now. Add any rules of your own to the code you copy.
- The plugin's screens are in English.

## Removing it

Run `npm uninstall strapi-plugin-aeo-ultimate` and build the admin panel again. Your content is not affected.

## Report a problem

Open an issue at https://github.com/tampawebtech/aeo-ultimate-strapi/issues with your Strapi version and what you saw.

## Development

```bash
npm install
npm run build
npm run verify
npm test
npm run typecheck
```

## License

MIT © Tampa Web Technologies Inc

This is an independent plugin. It is not made or endorsed by Strapi.
