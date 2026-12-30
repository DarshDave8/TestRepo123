# Update to Angular 22

Start only when Angular 21 works and is committed ([angular-21.md](angular-21.md)). These steps passed on a small sample app with the same libraries, including a browser check. A real app has more screens, so check yours carefully.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

## Decide about PrimeNG first

**PrimeNG 22 is no longer free for most companies.** Versions 17 to 21 use the MIT license. Version 22 needs a license key. The free Community License is only for organizations that meet all of these limits:

- less than $1,000,000 yearly revenue
- fewer than 5 developers
- fewer than 10 employees
- less than $3,000,000 in outside funding

Without a key, the app shows a red "Invalid PrimeUI License" box on the page. Full terms: <https://primeui.dev/licenses>

**First check how much PrimeNG the app uses:** follow [find-primeng.md](find-primeng.md). If it is only a component or two, replacing them is usually the simplest choice.

| Choice | Result |
| --- | --- |
| **Stay on Angular 21** (safest until this is decided) | Free, and every library supports the others |
| Angular 22 with PrimeNG 21 and Material 21 | Free, and worked on the sample app, but PrimeNG 21 does not officially support Angular 22 |
| Angular 22 with PrimeNG 22 | Officially supported, but needs a license |
| Replace PrimeNG with Material | Free, but the PrimeNG screens must be rebuilt |

## 1. Set up the window

Angular 22 needs Node 22.22.3 or later 22.x, or Node 26.

Close VS Code and any other editor, open a new cmd window and go to the project folder. Use the folder that contains the right `node.exe`:

```bat
set "PATH=C:\path\to\node22;%PATH%"
```

```bat
set RAYON_NUM_THREADS=1
```

```bat
node -v
```

```bat
git status
```

`node -v` must show 22.22.3 or later, or 26, and `git status` must say `working tree clean`.

## 2. Remove tools that are no longer maintained

These three block the update:

```bat
pnpm remove codelyzer tslint protractor
```

Delete any `lint` or `e2e` script in `package.json` that uses them, and the `lint` and `e2e` parts of `angular.json`. ESLint and Playwright are the usual replacements.

```bat
git add -A
git commit -m "Remove tslint, codelyzer and protractor"
```

## 3. Update Angular

### If you removed PrimeNG

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@22 @angular/cli@22 ngx-webstorage@22 @fortawesome/angular-fontawesome@5
```

```bat
pnpm add ng2-charts@12 ngx-spinner@22
```

```bat
git add -A
git commit -m "Upgrade to Angular 22"
```

Then update Material too, which PrimeNG 21 would have blocked:

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/material@22 @angular/cdk@22 @angular/material-moment-adapter@22
```

### Option A: keep PrimeNG 21

PrimeNG has to be removed for a moment, because the update refuses to run with it. Material stays on 21.

```bat
pnpm remove primeng
```

```bat
git commit -am "Remove PrimeNG for the Angular 22 update"
```

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@22 @angular/cli@22 ngx-webstorage@22 @fortawesome/angular-fontawesome@5
```

```bat
pnpm add primeng@21 ng2-charts@12 ngx-spinner@22
```

### Option B: use PrimeNG 22 with a license

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@22 @angular/cli@22 ngx-webstorage@22 @fortawesome/angular-fontawesome@5 primeng@22
```

```bat
pnpm add @primeuix/themes@3 ng2-charts@12 ngx-spinner@22
```

PrimeNG 22 tables ignore `pTemplate`, so headers and rows disappear without an error. Change each one:

```html
<!-- old -->
<ng-template pTemplate="header">
<!-- new -->
<ng-template #header>
```

Add the license key the way the PrimeNG documentation describes. That part was not tested here.

## 4. Fix the TypeScript settings

In `tsconfig.json`, add this at the top of `compilerOptions`:

```json
"ignoreDeprecations": "6.0",
```

Delete the `downlevelIteration` line. Keep `baseUrl` if your imports start with `src/app/`.

## 5. Build, check and commit

```bat
pnpm approve-builds --all
```

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

Check the main screens. When they look right, commit:

```bat
git add -A
git commit -m "Upgrade to Angular 22"
```

The update adds `changeDetection: ChangeDetectionStrategy.Eager` to components. Keep it, because it keeps the old refresh behavior.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the two commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `TS5101: Option 'baseUrl' is deprecated` | Do section 4 |
| `codelyzer has an incompatible peer dependency` | Do section 2 |
| Red "Invalid PrimeUI License" box | PrimeNG 22 has no valid key, see the top of this page |
| PrimeNG table shows no header or rows | Change `pTemplate`, see option B |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
pnpm add -D @schematics/angular@22
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/cli --migrate-only --from=21 --to=22 --allow-dirty
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=21 --to=22 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
pnpm remove @schematics/angular
```

`@schematics/angular` is only needed for a moment. Without it, pnpm projects get `Migrations for package were not found`.
