# Upload to GitHub: author identity changes

Four files. No article files need touching, because the build now sets the byline itself.

## The four files

Upload each into the same path it already lives in on your repo. Do not create new folders; these replace existing files.

| File | Goes to this path on your repo |
|---|---|
| `files/content/authors.json` | `content/authors.json` |
| `files/content/pages.json` | `content/pages.json` |
| `files/tools/article-template.mjs` | `tools/article-template.mjs` |
| `files/tools/build.mjs` | `tools/build.mjs` |

## How to upload, two ways

### Way 1, the website, file by file

1. Open your repo on github.com. Make sure the branch selector says `main`.
2. Click into the `content` folder, then click `authors.json`.
3. Click the pencil icon, or the "Edit" button. Select all the text, delete it, paste in the full contents of `files/content/authors.json`. Click "Commit changes", commit straight to `main`.
4. Back in `content`, open `pages.json`. Same steps with `files/content/pages.json`.
5. Go to the `tools` folder. Open `article-template.mjs`, replace its contents with `files/tools/article-template.mjs`, commit to `main`. This file is large; if the browser editor struggles, use Way 2.
6. Open `build.mjs`, replace with `files/tools/build.mjs`, commit to `main`.

### Way 2, drag and drop, keeps file structure

1. On your repo page, click "Add file", then "Upload files".
2. Drag the folders `content` and `tools` from the `files` directory in this package onto the upload area, or drag the four files and let GitHub place them. If GitHub asks where they go, use the paths in the table above.
3. In the commit message box type: `Single named author: author page, Person schema, author copy`
4. Select "Commit directly to the main branch". Click "Commit changes".

GitHub will overwrite the four existing files. Nothing else changes.

## Before you upload, know what these four files do

**`content/authors.json`** holds the author record the site reads: name, role, education, the bio paragraphs exactly as you wrote them, the How I work section, and the Bluesky link used in the Person schema. One entry. No other authors.

**`content/pages.json`** holds your About page and Editorial Policy text word for word as you sent them, plus contact, privacy and terms, which were not changed.

**`tools/article-template.mjs`** makes the byline a link to the author page, and gives every article a Person schema pointing at your author page and Bluesky. Two small edits.

**`tools/build.mjs`** three things: builds the new `/authors/faruk-olayiwola/` page, puts that page in the sitemap, and sets the byline to the sole author in `authors.json` at build time. That last part is why you do not need to edit 175 article files.

## After uploading, check these five things on the live site

Cloudflare will rebuild automatically. Give it a few minutes, then check:

1. `yoursite.com/authors/faruk-olayiwola/` loads, shows your bio and "How I work", and lists your articles.
2. Any article page. The byline reads `By Faruk Olayiwola` and clicking the name opens your author page.
3. `yoursite.com/about/` reads as the one person page you approved.
4. `yoursite.com/editorial-policy/` shows your five sections.
5. `yoursite.com/sitemap.xml` contains `/authors/faruk-olayiwola/`.

If the build fails, the most likely cause is a JSON syntax error from a copy and paste. Reopen the file you edited and check the first and last lines look right. Everything else in these files is plain text.

## What these files do not include, on purpose

No photo. The monogram shows until you supply a real photograph, and that is a one line change to `content/authors.json` when you do.

No changes to the 180 article bodies. Those still carry dashes and old phrasing. That is the content pass, done separately, article by article, each one approved by you first.

## If you would rather not use the website editor

The file `author/author-identity.patch` in the workspace is a git patch containing the same changes. In a terminal, from your cloned repo:

```
git am /path/to/author-identity.patch
git push
```

The patch and the four files above produce the same result. Use whichever suits you. The four files are the safer option if you are not comfortable with git.
