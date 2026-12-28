# Angular 12 to 22 upgrade notes

All commands are for Windows **cmd**. No PowerShell or admin rights needed.

## Status

| Step | State |
| --- | --- |
| Run the project on Node 16 | Done |
| Update Angular core and CLI from 12 to 13 | Done |
| Remove the Internet Explorer download code | Done |
| Fix the blank page (`FontAwesomeModule ... ɵmod`) | To do (section 3) |
| Run the Angular 13 migrations | To do, unless the update already ran them |
| Update Angular Material and CDK to 13 | To do |
| Angular 14 to 22 | Not started |

## 1. Set up each new cmd window

Use the folder that has `node.exe` directly inside it. This lasts only for the current window.

```bat
set "PATH=C:\path\to\node16;%PATH%"
set NG_DISABLE_VERSION_CHECK=1
node -v
pnpm -v
```

`node -v` must show 16.x. The `NG_DISABLE_VERSION_CHECK` line is needed for the 12 to 13 update only. Without it, Angular 12 downloads the newest CLI, which refuses to run on Node 16.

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

```bat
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

## Node version for each Angular version

Go up one major version at a time. Build and commit after each one.

| Angular | Node |
| --- | --- |
| 13 to 15 | 16.20.2 |
| 16 to 19 | 18.19.1 or later 18.x |
| 20 to 22 | 22.22.3 or later 22.x |

Before starting Angular 14, clear the setting from step 1:

```bat
set NG_DISABLE_VERSION_CHECK=
```

## Errors seen so far

| Error | Cause | Fix |
| --- | --- | --- |
| `Repository is not clean` | Uncommitted files | Commit, then run the update again |
| `ERR_PNPM_IGNORED_BUILDS` | pnpm blocks package build scripts | `pnpm approve-builds --all` |
| `must NOT have additional properties(cli,packageManager)` | Comma typed instead of a dot | `pnpm ng config cli.packageManager pnpm` |
| `The Angular CLI requires a minimum Node.js version of v22.22.3` | Angular 12 downloaded the newest CLI | `set NG_DISABLE_VERSION_CHECK=1`, stay on Node 16 |
| `Cannot find module ... @angular-devkit/schematics` | Expected with pnpm: packages update, migrations do not run | Do sections 4 and 5 |
| `msSaveOrOpenBlob does not exist` | Internet Explorer code | Do section 2 |
| `Type FontAwesomeModule does not have 'ɵmod' property` | Old library not converted for Angular 13 | Do section 3 |

The Angular 13 commands were tested on a small sample app, not on the real project.
