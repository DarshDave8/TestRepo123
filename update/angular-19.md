# Update to Angular 19

Start only when Angular 18 works and is committed ([angular-18.md](angular-18.md)). These steps passed on a small sample app with the same libraries, including a browser check. A real app has more screens, so check yours carefully.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

**What changes:** PrimeNG 19 has a new theme system, so PrimeNG screens will look different. This is the biggest visual change after Material.

## 1. Set up the window

Stay on Node 22.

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

## 2. Update Angular, Material, PrimeNG and the libraries

PrimeNG has to be in the same command, because PrimeNG 17 does not accept Angular 19. Material and its date adapter are updated along with it.

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@19 @angular/cli@19 ngx-spinner@19 ngx-webstorage@19 @fortawesome/angular-fontawesome@1 primeng@19
```

```bat
pnpm approve-builds --all
```

```bat
git add -A
git commit -m "Upgrade to Angular 19"
```

## 3. Add the new PrimeNG theme and charts version

```bat
pnpm add @primeng/themes@19 ng2-charts@8
```

**Remove the old theme files.** PrimeNG 19 no longer has the `primeng/resources` folder. Find where the app loads it:

```bat
findstr /n "primeng" angular.json
findstr /s /n "primeng/resources" src\*.scss src\*.css src\*.html
```

Delete each `primeng/resources/...` line, in both the `build` and `test` parts of `angular.json`. Keep the `primeicons` and `primeflex` lines.

**Add the new theme.** In a module-based app, these lines go in `app.module.ts`.

```ts
import { providePrimeNG } from 'primeng/config';
import Aura from '@primeng/themes/aura';
```

Add this to `providers`:

```ts
providePrimeNG({ theme: { preset: Aura, options: { darkModeSelector: false } } }),
```

`darkModeSelector: false` keeps the app light even when the PC uses dark mode. Other themes are `lara`, `nora` and `material`: change `aura` in the import path to use one. If the app used an old `md-...` theme, such as `md-light-indigo`, `material` is the closest match.

The update also adds `standalone: false` to your components. That is expected.

Compare `src/material-theme.scss` with [styles/material-theme-19.scss](styles/material-theme-19.scss).

## 4. If the update switched to the new build system

The Angular 19 update can also move the project to a new, faster build system. This is optional, but easy to pick by accident. Check:

```bat
findstr /n "build-angular:" angular.json
```

If the `build` part says `build-angular:application`, do the steps below. If it says `build-angular:browser`, skip to section 5.

**Change the moment imports.** The new setup does not allow calling a `* as` import, so the build stops with `TS2349: This expression is not callable`. List them:

```bat
findstr /s /n /c:"* as moment" src\*.ts
```

In VS Code, press Ctrl+Shift+H and replace `import * as moment from` with `import moment from`. Any other library that is imported with `* as` and then called like a function needs the same change.

**Check the output folder.** The build now goes to a `browser` folder inside the old output folder, such as `dist/my-app/browser`. A deployment that copies `dist/my-app` would then miss `index.html`. To keep the old location, set `outputPath` in the `build` options of `angular.json`, using your own folder name:

```json
"outputPath": {
  "base": "dist/my-app",
  "browser": ""
},
```

**Check the proxy paths.** Use `/api`, not `/api/*`, as in section 6 of [angular-18.md](angular-18.md). With the new dev server, a wrong path returns the app's own HTML page with status 200 instead of a 404. A backend that is not running now shows as 500 instead of 504.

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
git commit -m "Move PrimeNG to the new theme for Angular 19"
```

Custom CSS that uses PrimeNG classes such as `.p-dropdown` may need changes. Deprecation warnings about Sass `@import` can be left for now.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the two commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `primeng` needs `zone.js ~0.14.0` | `primeng@19` is missing from the update command |
| `Could not resolve primeng/resources/...` | Remove that line, see section 3 |
| `TS2349: This expression is not callable` on `moment()` | Change the import, see section 4 |
| API calls return an HTML page | Remove `/*` from the proxy path, see section 4 |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
pnpm add -D @schematics/angular@19
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/cli --migrate-only --from=18 --to=19 --allow-dirty
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=18 --to=19 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
pnpm remove @schematics/angular
```

`@schematics/angular` is only needed for a moment. Without it, pnpm projects get `Migrations for package were not found`.
