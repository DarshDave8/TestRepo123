# Update to Angular 21

Start only when Angular 20 works and is committed ([angular-20.md](angular-20.md)). These steps passed on a small sample app with the same libraries, including a browser check. A real app has more screens, so check yours carefully.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

**What changes:** no manual code changes were needed on the sample app.

**Read [angular-22.md](angular-22.md) before planning the last step.** PrimeNG 21 is the last free version for most companies.

## 1. Set up the window

Angular 21 needs Node 22.12 or later 22.x.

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

`node -v` must show 22.12 or later, and `git status` must say `working tree clean`.

## 2. Update Angular, Material, PrimeNG and the libraries

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@21 @angular/cli@21 ngx-spinner@21 ngx-webstorage@21 @fortawesome/angular-fontawesome@4 primeng@21
```

```bat
pnpm approve-builds --all
```

```bat
git add -A
git commit -m "Upgrade to Angular 21"
```

The update can change many HTML files, because it rewrites `*ngIf` and `*ngFor` as `@if` and `@for`. It also adds `provideZoneChangeDetection()` to `src/main.ts`. Keep that line, or screens may stop refreshing.

## 3. Update the PrimeNG theme and charts

```bat
pnpm add @primeuix/themes@2 ng2-charts@10
```

## 4. Build, check and commit

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

Check the main screens. When they look right, commit:

```bat
git add -A
git commit -m "Upgrade PrimeNG theme and charts for Angular 21"
```

## 5. Clear the build warnings (optional)

A build that says `Application bundle generation complete` has passed. These changes only hide known warnings, and all go in the `build` part of `angular.json`. The option names below are for the new build system (`build-angular:application`).

**`Module 'moment' ... is not ESM`** and the same for `file-saver`. Add this to `options`:

```json
"allowedCommonJsDependencies": ["moment", "file-saver"],
```

**`Sass @import rules are deprecated`**. Bootstrap 5 still needs `@import`. Add this to `options`. If `stylePreprocessorOptions` is already there, add only the `sass` part to it:

```json
"stylePreprocessorOptions": {
  "sass": { "silenceDeprecations": ["import"] }
},
```

**`bundle initial exceeded maximum budget`**. In `configurations` > `production` > `budgets`, find the entry with `"type": "initial"` and raise `maximumWarning` to just above your app's size, such as `3mb` for a 2.4 MB app. `maximumError` must not be lower than `maximumWarning`.

Build again. The warnings should be gone.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the two commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `'container-element' is not a known element` | Replace it with `ng-container`, see section 5 of [angular-20.md](angular-20.md) |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
pnpm add -D @schematics/angular@21
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/cli --migrate-only --from=20 --to=21 --allow-dirty
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=20 --to=21 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
pnpm remove @schematics/angular
```

`@schematics/angular` is only needed for a moment. Without it, pnpm projects get `Migrations for package were not found`.
