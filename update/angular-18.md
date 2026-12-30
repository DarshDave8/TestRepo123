# Update to Angular 18

Start only when Angular 17 works and is committed ([angular-17.md](angular-17.md)). These steps passed on a small sample app with the same libraries. A real app has more screens, so check yours carefully.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

**What changes:** Node 22, and new setup code for `ngx-webstorage`. PrimeNG stays on 17, which supports Angular 18.

## 1. Set up the window

Angular 18 needs Node 18.19.1 or later 18.x, or Node 22. Node 18.19.0 is too old, so switch to Node 22 here.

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

`node -v` must show version 22, and `git status` must say `working tree clean`.

## 2. Update Angular and the libraries

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@18 @angular/cli@18 ngx-spinner@18 ngx-webstorage@18 @fortawesome/angular-fontawesome@0.15
```

```bat
pnpm approve-builds --all
```

```bat
git add -A
git commit -m "Upgrade to Angular 18"
```

## 3. Update Material and charts

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/material@18 @angular/cdk@18 @angular/material-moment-adapter@18 ng2-charts@7
```

The update changes `src/material-theme.scss` for you by adding `m2-` to the theme functions. The result should match [styles/material-theme-18.scss](styles/material-theme-18.scss).

## 4. Change the storage setup

`ngx-webstorage` 18 no longer has `NgxWebstorageModule`. Remove it from the `imports` list and change the import line:

```ts
import { provideNgxWebstorage, withLocalStorage, withNgxWebstorageConfig, withSessionStorage } from 'ngx-webstorage';
```

Then add this to `providers`:

```ts
provideNgxWebstorage(
  withNgxWebstorageConfig({}),
  withLocalStorage(),
  withSessionStorage()
),
```

If your old code was `NgxWebstorageModule.forRoot({ prefix: '...' })`, move the same options into `withNgxWebstorageConfig({ prefix: '...' })`. Otherwise users lose what the app saved in their browser.

## 5. Build, check and commit

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

Check the main screens. When they look right, commit:

```bat
git add -A
git commit -m "Upgrade Material, charts and storage for Angular 18"
```

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `NgxWebstorageModule was not found in ngx-webstorage` | Do section 4 |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=17 --to=18 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
```

The Angular CLI has no required changes in version 18, so only the `@angular/core` command is needed.

If the Material update in section 3 fails in the same way, finish `pnpm install` and then run:

```bat
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/material --migrate-only --from=17 --to=18 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
```
