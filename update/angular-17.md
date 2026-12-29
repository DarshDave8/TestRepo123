# Update to Angular 17

Start only when Angular 16 and Material 16 work and are committed ([angular-16.md](angular-16.md)). Angular 17 works on Node 18.13 or later (18.x), so Node 18.19.0 is fine.

These steps passed on a small sample app with the same libraries. A real app has more screens, so expect some styling work in section 2.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

## 1. Set up the window

Close VS Code, open a new cmd window and go to the project folder. Use the folder that contains the Node 18 `node.exe`:

```bat
set "PATH=C:\path\to\node18;%PATH%"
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

`node -v` must show version 18 and `git status` must say `working tree clean`.

## 2. Move to the new Material components, still on Angular 16

Material 17 removes the `legacy-*` components, so this has to happen first:

```bat
node node_modules\@angular\cli\bin\ng.js generate @angular/material:mdc-migration --components all --directory src --interactive=false
```

Then open `src/material-theme.scss`. The migration can leave the same line in twice. Keep one of each, so the end of the file looks like this:

```scss
@include mat.core();
@include mat.all-component-themes($theme);
@include mat.typography-hierarchy($typography);
```

The whole file should match [styles/material-theme-16.scss](styles/material-theme-16.scss).

Search the code for `TODO(mdc-migration)`. The migration leaves these notes where something needs a manual check:

```bat
findstr /s /n "mdc-migration" src\*.ts src\*.html src\*.scss src\*.css
```

Build and run the app:

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

**The app will look different.** The new components have other sizes, spacing and class names (`mat-mdc-...`). Check every screen, especially tables, form fields, dialogs and buttons, and any custom CSS that uses `.mat-...` classes. These replacements were tested in a browser on Material 16 and 17:

| Custom style for | Old selector | New selector |
| --- | --- | --- |
| Table header row color | `.mat-header-row` | `.mat-mdc-table .mat-mdc-header-row` |
| Tooltip color | `.mat-tooltip.my-class` | `.mat-mdc-tooltip.my-class .mdc-tooltip__surface` |
| Dialog corners | `.mat-dialog-container` | `.mat-mdc-dialog-container .mdc-dialog__surface` |
| Active tab text | `.mat-tab-label.mat-tab-label-active` | `.mat-mdc-tab.mdc-tab--active .mdc-tab__text-label` |

The migration renames some of these only partly and does not always leave a note, so check them even where there is no `TODO`.

Commit when it looks right:

```bat
git add -A
git commit -m "Move to new Material components"
```

## 3. Update Angular and the libraries

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@17 @angular/cli@17 ngx-spinner@17 primeng@17 ngx-webstorage@13 @fortawesome/angular-fontawesome@0.14
```

```bat
pnpm approve-builds --all
git add -A
git commit -m "Upgrade to Angular 17"
```

## 4. Update Material

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/material@17 @angular/cdk@17 @angular/material-moment-adapter@17 ng2-charts@6
```

Do not put sections 3 and 4 in one command. That fails with `Incompatible peer dependencies found`.

## 5. Change the charts code

`ng2-charts` 6 no longer has `NgChartsModule`, and it needs chart.js 4:

```bat
pnpm add chart.js@4
```

In each module that imports `NgChartsModule`, change the import line:

```ts
import { BaseChartDirective } from 'ng2-charts';
```

Replace `NgChartsModule` with `BaseChartDirective` in the `imports` (and `exports`) list. Then add this once, in `app.module.ts`:

```ts
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
```

```ts
providers: [
  provideCharts(withDefaultRegisterables()),
  // keep your existing providers here
],
```

## 6. Build, check and commit

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

```bat
git add -A
git commit -m "Upgrade Material and ng2-charts for Angular 17"
```

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory`, or `Cannot find module ... ng.js` after it | Close all editors, set `RAYON_NUM_THREADS=1`, run `pnpm install` until it finishes, then run the commands below |
| `ng2-charts has no exported member NgChartsModule` | Do section 5 |
| `Cannot find module 'chart.js/dist/types/utils'` | Run `pnpm add chart.js@4` |
| Many `is not a known element` errors at once | Usually one broken import in the module. Fix the first `app.module.ts` error, then build again |
| `Incompatible peer dependencies found` | Run sections 3 and 4 separately. Do not use `--force` |
| `bundle initial exceeded maximum budget` | Raise the `initial` limit under `budgets` in `angular.json` |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
pnpm add -D @schematics/angular@17
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/cli --migrate-only --from=16 --to=17 --allow-dirty
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=16 --to=17 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
pnpm remove @schematics/angular
```

`@schematics/angular` is only needed for a moment. Without it, pnpm projects get `Migrations for package were not found`. On Angular 17 you can skip it and the `@angular/cli` command: just replace `browserTarget` with `buildTarget` in `angular.json`.
