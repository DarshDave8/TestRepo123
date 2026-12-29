# Angular 12 to 22 upgrade notes

All commands are for Windows **cmd**. No PowerShell or admin rights needed.

## Status

| Step | State |
| --- | --- |
| Run the project on Node 16 | Done |
| Update Angular core and CLI from 12 to 13 | Done |
| Remove the Internet Explorer download code | Done |
| Fix the blank page (`FontAwesomeModule ... ɵmod`) | Done, the app runs cleanly on Angular 13 |
| Run the Angular 13 migrations | Done |
| Update Angular Material and CDK to 13 | Done |
| Update PrimeNG, ngx-spinner and ngx-webstorage to 13 | Done |
| Angular 14 core, CLI, PrimeNG, ngx-spinner, ngx-webstorage | Done |
| Angular 14 Material and Font Awesome | Done |
| Angular 15 core, CLI and libraries | Done |
| Angular 15 Material | Working, styling fixed (section 9) |
| Angular 16 | Next (section 10) |
| Angular 17 to 22 | Not started |

## 1. Set up each new cmd window

Use the folder that has `node.exe` directly inside it. This lasts only for the current window.

```bat
set "PATH=C:\path\to\node16;%PATH%"
set RAYON_NUM_THREADS=1
set NG_DISABLE_VERSION_CHECK=1
node -v
pnpm -v
```

`node -v` must show 16.x. `RAYON_NUM_THREADS=1` makes pnpm install with one thread. It is slower (a full install can take over 10 minutes), but it stopped the `failed to rename staging directory` error. The `NG_DISABLE_VERSION_CHECK` line is needed for all the Angular 13 steps (sections 4 to 7). Section 8 clears it. Without it, Angular downloads the newest CLI, which refuses to run on Node 16.

## 2. Code change: remove the Internet Explorer download code

**Error:** `TS2339: Property 'msSaveOrOpenBlob' does not exist on type 'Navigator'`

`msSaveOrOpenBlob` only existed for Internet Explorer. Newer TypeScript removed it, and Angular 13 dropped IE support.

**Before**

```ts
if (blob.size > 0) {
  if (window.navigator && window.navigator.msSaveOrOpenBlob) {
    window.navigator.msSaveOrOpenBlob(blob);
  } else {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('style', 'display:none;');
    document.body.appendChild(a);
    a.href = url;
    a.download = downloadedFileName;
    a.click();
  }
} else {
  this.isDownloading = false;
}
```

**After**

```ts
if (blob.size > 0) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.setAttribute('style', 'display:none;');
  document.body.appendChild(a);
  a.href = url;
  a.download = downloadedFileName;
  a.click();
} else {
  this.isDownloading = false;
}
```

Save, check that the project compiles, and test one file download.

## 3. Fix the blank page

**Error in the browser console:** `Type FontAwesomeModule does not have 'ɵmod' property`

The installed Font Awesome package is in Angular's old library format. Angular 13 converts old libraries during the build, but it misses them in pnpm's default folder layout. The first command switches to a flat layout, like npm's, where the conversion works. The `pnpm add` line installs a Font Awesome version that needs no conversion.

Stop the dev server first.

```bat
pnpm config set --location project nodeLinker hoisted
rmdir /s /q node_modules
rmdir /s /q .angular
pnpm add @fortawesome/angular-fontawesome@0.10.2
pnpm approve-builds --all
pnpm ng serve
```

Angular 16 removes that conversion, so any other old libraries must be updated before then.

## 4. Commit the Angular 13 update

Stop the dev server with Ctrl+C first. `.angular` is only a build cache, so it is safe to delete.

```bat
rmdir /s /q .angular
pnpm approve-builds --all
git status
git add -A
git commit -m "Upgrade to Angular 13"
```

## 5. Run the Angular 13 migrations

Skip this if the update printed "Executing migrations" and finished without a `Cannot find module` error.

The first line is required. Without it, the command downloads the newest CLI, which refuses to run on Node 16.

```bat
set NG_DISABLE_VERSION_CHECK=1
pnpm ng update @angular/cli --migrate-only --from=12 --to=13
git add -A
git commit -m "Angular 13 CLI migrations"
pnpm ng update @angular/core --migrate-only --from=12 --to=13
git add -A
git commit -m "Angular 13 core migrations"
```

"Nothing to commit" is fine here.

## 6. Update Angular Material to 13

```bat
pnpm ng update @angular/material@13 @angular/cdk@13 @angular/material-moment-adapter@13
pnpm ng build
```

If the build passes:

```bat
git add -A
git commit -m "Upgrade Angular Material to 13"
```

If pnpm says `failed to rename staging directory`, Windows had a folder locked. Close VS Code, run `set RAYON_NUM_THREADS=1`, then run `pnpm install` again. Do not delete `node_modules`, because pnpm keeps the packages it has finished.

## 7. Update PrimeNG, ngx-spinner and ngx-webstorage to 13

**Error when updating to 14:** `Incompatible peer dependencies found`, naming `ngx-spinner` and `primeng`

Both were still on their Angular 12 versions. `ngx-webstorage` is also in the old library format. Bring all three to their Angular 13 versions first. Do not use `--force`.

```bat
pnpm add ngx-spinner@13.1.1 primeng@13.4.1 primeicons@5.0.0 ngx-webstorage@9.0.0
pnpm ng build
pnpm ng serve
```

Check the pages that use PrimeNG tables, dropdowns, calendars and dialogs. If they work:

```bat
git add -A
git commit -m "Upgrade PrimeNG, ngx-spinner and ngx-webstorage to 13"
```

## 8. Update to Angular 14

Stay on Node 16. Start only when `git status` is clean and `pnpm ng version` shows Angular and Material 13.

```bat
set NG_DISABLE_VERSION_CHECK=
pnpm ng update @angular/core@14 @angular/cli@14 ngx-spinner@14 primeng@14 ngx-webstorage@10
pnpm approve-builds --all
git add -A
git commit -m "Upgrade to Angular 14"
pnpm ng update @angular/material@14 @angular/cdk@14 @angular/material-moment-adapter@14
pnpm add @fortawesome/angular-fontawesome@0.11.1
pnpm ng build
pnpm ng serve
```

If the app works, stop the server and commit:

```bat
git add -A
git commit -m "Upgrade Material and Font Awesome for Angular 14"
```

**If the Material update fails with `failed to rename staging directory`:** `package.json` is already updated, only the install failed. By this point no old-format libraries are left, so go back to pnpm's normal layout, reinstall, and run the skipped code changes. Close VS Code first.

```bat
set RAYON_NUM_THREADS=1
pnpm config delete --location project nodeLinker
rmdir /s /q node_modules
pnpm add @fortawesome/angular-fontawesome@0.11.1
pnpm approve-builds --all
git add -A
git commit -m "Upgrade Material and Font Awesome to 14"
set NG_DISABLE_VERSION_CHECK=1
pnpm ng update @angular/cdk --migrate-only --from=13 --to=14
pnpm ng update @angular/material --migrate-only --from=13 --to=14
set NG_DISABLE_VERSION_CHECK=
pnpm ng build
```

## 9. Update to Angular 15

Stay on Node 16, with `RAYON_NUM_THREADS=1` set and VS Code closed. Start only when Angular 14 works and `git status` is clean.

```bat
set NG_DISABLE_VERSION_CHECK=
pnpm ng update @angular/core@15 @angular/cli@15 ngx-spinner@15 primeng@15 ngx-webstorage@11 @fortawesome/angular-fontawesome@0.12
pnpm approve-builds --all
git add -A
git commit -m "Upgrade to Angular 15"
pnpm ng update @angular/material@15 @angular/cdk@15 @angular/material-moment-adapter@15
pnpm ng build
pnpm ng serve
```

**Before building,** remove the `~` from style imports, because Angular 15 no longer accepts it. For example, `@import "~bootstrap/scss/bootstrap";` becomes `@import "bootstrap/scss/bootstrap";`. This finds any others:

```bat
findstr /s /n "@import @use url(" src\*.scss src\*.css | findstr "~"
```

**Material styling broken after the update?** The ready-made themes in Material 15 (such as `prebuilt-themes/indigo-pink.css`) no longer style the `legacy-*` components, and the migration does not fix this. Check whether the app uses one:

```bat
findstr /n "prebuilt-themes" angular.json
findstr /s /m "prebuilt-themes" src\*.scss src\*.css src\*.html src\*.ts
```

Why a new file: the update keeps the old look by switching to `legacy-*` components, but the ready-made CSS only covers the new designs. This file builds the same theme with the legacy styles included. It takes the old theme's place in `angular.json`, so your own `styles.scss` still loads after it. The legacy lines are temporary, because Material 17 removes those components.

If it does, create `src/material-theme.scss` (these are the `indigo-pink` colors). You can also copy [material-theme.scss](material-theme.scss) from this folder:

```scss
@use '@angular/material' as mat;

$typography: mat.define-legacy-typography-config();
$theme: mat.define-light-theme((
  color: (
    primary: mat.define-palette(mat.$indigo-palette),
    accent: mat.define-palette(mat.$pink-palette, A200, A100, A400)
  ),
  typography: $typography
));

@include mat.core();
@include mat.legacy-core();
@include mat.all-component-themes($theme);
@include mat.all-legacy-component-themes($theme);
@include mat.legacy-typography-hierarchy($typography);
```

Then replace each `prebuilt-themes/indigo-pink.css` line in the `styles` lists of `angular.json` with `"src/material-theme.scss"`. If the entry has the form `"input": "...indigo-pink.css"`, change only the path. Then restart `pnpm start`.

Material 15 redesigned its components. The update switches your imports to `legacy-...` versions so the app keeps its current look. Angular Material 17 removes those legacy versions, so they must be replaced before then.

If the app works, stop the server and commit:

```bat
git add -A
git commit -m "Upgrade Angular Material to 15"
```

## 10. Update to Angular 16

This works on Node 18.10 or later (18.x). Start only when Angular 15 works, `git status` is clean and VS Code is closed. Open a new cmd window, go to the project folder and run:

```bat
set "PATH=C:\path\to\node18;%PATH%"
set RAYON_NUM_THREADS=1
set NG_DISABLE_VERSION_CHECK=
node -v
```

`node -v` must show 18.10 or later. Then:

```bat
pnpm ng update @angular/core@16 @angular/cli@16 ngx-spinner@16 primeng@16 ngx-webstorage@12 @fortawesome/angular-fontawesome@0.13
pnpm approve-builds --all
git add -A
git commit -m "Upgrade to Angular 16"
pnpm ng update @angular/material@16 @angular/cdk@16 @angular/material-moment-adapter@16 ng2-charts@5
pnpm ng build
pnpm ng serve
```

Do not add `ng2-charts@5` to the first update. It needs CDK 16, so the update fails with `Incompatible peer dependencies found`.

If the app works, stop the server and commit:

```bat
git add -A
git commit -m "Upgrade Material and ng2-charts for Angular 16"
```

## Node version for each Angular version

Go up one major version at a time. Build and commit after each one.

| Angular | Node |
| --- | --- |
| 13 to 15 | 16.20.2 |
| 16 and 17 | 18.13 or later 18.x |
| 18 and 19 | 18.19.1 or later 18.x, or 22.22.3 or later 22.x |
| 20 to 22 | 22.22.3 or later 22.x |

## Warnings you can leave for now

| Warning | Meaning |
| --- | --- |
| `imports '~bootstrap/scss/bootstrap' with a tilde` | Only a warning on Angular 14, but **an error on Angular 15**. Remove the `~` in `src/styles.scss` before building 15 |
| `Replace color-adjust to print-color-adjust` | Most likely from Bootstrap's own CSS |
| `CommonJS or AMD dependencies` (`moment`, `file-saver`) | Older module format, can make the bundle a bit bigger |

## Errors seen so far

| Error | Cause | Fix |
| --- | --- | --- |
| `Repository is not clean` | Uncommitted files | Commit, then run the update again |
| `ERR_PNPM_IGNORED_BUILDS` | pnpm blocks package build scripts | `pnpm approve-builds --all` |
| `must NOT have additional properties(cli,packageManager)` | Comma typed instead of a dot | `pnpm ng config cli.packageManager pnpm` |
| `The Angular CLI requires a minimum Node.js version of v22.22.3` | Angular downloaded the newest CLI | `set NG_DISABLE_VERSION_CHECK=1`, stay on Node 16 |
| `Cannot find module ... @angular-devkit/schematics` | Expected with pnpm: packages update, migrations do not run | Do sections 4 and 5 |
| `msSaveOrOpenBlob does not exist` | Internet Explorer code | Do section 2 |
| `Type FontAwesomeModule does not have 'ɵmod' property` | Old library not converted for Angular 13 | Do section 3 |
| `Tried to write ... __ivy_ngcc_bak ... already exists` | An old-format library was converted twice, after `pnpm add` | Update the library it names. If there is no newer version, delete `node_modules` and run `pnpm install` |
| `failed to rename staging directory` | Windows had a folder locked during install | Close VS Code, run `set RAYON_NUM_THREADS=1`, then `pnpm install` again |
| `SassError: Can't find stylesheet to import` with `~` in the path | Angular 15 dropped the `~` syntax | Remove the `~`, see section 9 |
| `Failed to spawn script ... Access is denied` | Windows blocked pnpm from starting the command | Try again, or run `node node_modules\@angular\cli\bin\ng.js build` |
| Builds, but Material components look unstyled on 15 | Ready-made themes no longer cover `legacy-*` components | Add a legacy theme file, see section 9 |
| `bundle initial exceeded maximum budget` | The legacy theme file makes the styles bigger | Raise the `initial` limit under `budgets` in `angular.json` |
| `Incompatible peer dependencies found` | A library is too old for the new Angular | Update that library first, as in section 7 |

The Angular 13 to 16 commands were tested on a small sample app, not on the real project.
