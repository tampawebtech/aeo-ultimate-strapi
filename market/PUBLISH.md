# How to publish

Run these in PowerShell, in this folder, in this order. The README pictures need the GitHub repo to exist first.

1. Commit. `CLAUDE.md` is left out because the repo will be public.

   ```powershell
   Add-Content .git\info\exclude "CLAUDE.md"
   git branch -M main
   git add .
   git commit -m "AEO Ultimate for Strapi 0.1.0"
   ```

2. Create the public GitHub repo and push.

   ```powershell
   & "C:\Program Files\GitHub CLI\gh.exe" repo create tampawebtech/aeo-ultimate-strapi --public --source . --push
   ```

3. Publish to npm. It runs the tests and the build first, then asks for approval in the browser. The new package can take a few minutes to appear. Do not publish twice.

   ```powershell
   npm publish --access public
   ```

4. Submit it at https://community.strapi.io/submit/plugin with the answers in `LISTING.md`. The first review takes up to 7 business days, and the answer comes by email.
