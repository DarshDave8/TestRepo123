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

If your old code was `NgxWebstorageModule.forRoot({ ... })`, move the same options into `withNgxWebstorageConfig`. Otherwise the app cannot find data it already saved in the browser, such as logins. For example:

```ts
withNgxWebstorageConfig({ prefix: 'app', separator: '-' }),
```

Then delete `NgxWebstorageModule` everywhere: the import line, `imports` and `exports`.

## 5. Finish the HTTP change

The update replaces `HttpClientModule` with a provider, but it can leave the old name in an `exports` list. That one name breaks the whole module, and every page that uses it then shows errors too. Find what is left:

```bat
findstr /s /n "HttpClientModule" src\*.ts
```

Delete `HttpClientModule` from each `imports` and `exports` list and from the import lines. Then check that the module that had it contains this:

```ts
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
```

```ts
providers: [
  provideHttpClient(withInterceptorsFromDi()),
  // keep anything already here
],
```

Keep `withInterceptorsFromDi()`. Without it, interceptors stop running, such as one that adds the login token.

## 6. Fix wildcard paths in the proxy config

Do this if `pnpm start` uses a proxy file (often `proxy.conf.json`). Angular 18 uses a newer dev server that no longer treats `/api/*` as "everything under `/api`". It now matches one level only, so `/api/account` works but `/api/banner/messages` returns 404.

Remove the `/*` from the end of each path:

```json
"/api": {
```

not:

```json
"/api/*": {
```

Restart `pnpm start` after the change. If the file has several paths, check each one.

## 7. Build, check and commit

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

## If the build shows many errors

They are often one problem repeated many times. Save the output to a file, then show only the errors that matter.

**1.** Stop the server with Ctrl+C and run a build that saves its output. It prints nothing while it runs:

```bat
node node_modules\@angular\cli\bin\ng.js build > "%TEMP%\build.txt" 2>&1
```

**2.** Show the TypeScript errors. Fix these first:

```bat
findstr /r "TS[0-9][0-9][0-9][0-9]:" "%TEMP%\build.txt"
```

**3.** Show the errors that come from a module file:

```bat
findstr /c:".module.ts" "%TEMP%\build.txt" | findstr /i /c:"error"
```

**4.** If both print nothing, check how the build ended:

```bat
findstr /i /c:"error" /c:"Build at" "%TEMP%\build.txt"
```

A line with `Build at` and no `Error` lines means the build passed. Run `pnpm start` and test the app again.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `NgxWebstorageModule was not found in ngx-webstorage` | Do section 4 |
| `TS2304: Cannot find name 'HttpClientModule'` | Do section 5 |
| Some API calls return 404 in the app but work when called directly | Do section 6 |
| An API call returns 504 and the server window shows `ECONNREFUSED` | Nothing is running at the address in the proxy config. Start that service |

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
