# Fix the build warnings on Angular 21

Start only when Angular 21 builds and is committed ([angular-21.md](angular-21.md)). This page fixes the cause of each warning. It does not hide warnings or raise the size limit.

With the fixes below, the sample app built with no warnings. Downloads, dates and the date picker were also checked in a browser.

| Warning | Fix | Size of the change |
| --- | --- | --- |
| Sass `@import rules are deprecated` | Load Bootstrap's ready-made CSS | Small, 2 files |
| `Module 'file-saver' ... is not ESM` | Replace it with a small function of your own | Small, one line in each file that uses it |
| `Module 'moment' ... is not ESM` | Use the modern build that `moment` already contains | Small, no app code changes in most apps |
| `bundle initial exceeded maximum budget` | Find what fills the first bundle, then remove or delay it | Depends on your app |

Do one section at a time. Build after each one, and commit when it works:

```bat
node node_modules\@angular\cli\bin\ng.js build
```

If you added `silenceDeprecations`, `allowedCommonJsDependencies` or a higher `maximumWarning` to `angular.json` to hide these warnings, remove them first.

## 1. Sass `@import` of Bootstrap

This works when `styles.scss` uses no Bootstrap variables or mixins. Check:

```bat
findstr /s /n /c:"@import" src\*.scss
```

```bat
findstr /s /n /l "media-breakpoint $theme-colors $grid-breakpoints $enable- bootstrap/scss" src\*.scss
```

The first should show only the Bootstrap line and imports that end in `.css`, which are fine. The second should show only the Bootstrap line. If it shows more, stop and check those lines before you go on.

**1.** In `src/styles.scss`, delete this line:

```scss
@import "bootstrap/scss/bootstrap";
```

**2.** In `angular.json`, add Bootstrap's CSS directly **above** `"src/styles.scss"`, in the `styles` list of both `build` and `test`:

```json
"node_modules/bootstrap/dist/css/bootstrap.min.css",
"src/styles.scss"
```

The order matters. Your own styles must come after Bootstrap to win.

## 2. Replace `file-saver`

**1.** Create `src/app/utils/save-file.ts`:

```ts
/** Downloads a Blob in the browser. Replaces the file-saver package. */
export function saveAs(data: Blob, fileName = 'download'): void {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before the link is released.
  setTimeout(() => URL.revokeObjectURL(url), 40000);
}
```

**2.** In `tsconfig.json`, add this inside `compilerOptions`, so every file can use the same import path. If `paths` is already there, add only the `@app/*` part:

```json
"paths": { "@app/*": ["./src/app/*"] },
```

**3.** Find the files that use `file-saver`:

```bat
findstr /s /n "file-saver" src\*.ts
```

**4.** Change each import to this line. The `saveAs(blob, name)` calls stay the same:

```ts
import { saveAs } from '@app/utils/save-file';
```

- If the old import was `import * as FileSaver from 'file-saver'`, also change `FileSaver.saveAs(` to `saveAs(` in that file.
- This function accepts a `Blob` or `File`. If a call passes a web address instead, download it as a blob first.

**5.** When nothing uses the package any more, remove it. Leave out `@types/file-saver` if it is not in your `package.json`:

```bat
pnpm remove file-saver @types/file-saver
```

Test at least one download on each screen that has one.

## 3. Use the modern build of `moment`

`moment` already contains an ES module build, but its `package.json` does not tell Angular about it. A pnpm patch adds that one line. All `moment()` calls and date formats stay the same, and the Material date picker uses the same copy.

**1.** Close your editors, then run:

```bat
set RAYON_NUM_THREADS=1
```

```bat
pnpm patch moment
```

It prints a folder path that ends in something like `.pnpm_patches\moment@2.30.1`.

**2.** Open `package.json` **in that folder**, not your own. Find the `"jsnext:main"` line and add the `"module"` line below it:

```json
"jsnext:main": "./dist/moment.js",
"module": "./dist/moment.js",
```

**3.** Save it, then run the `pnpm patch-commit ...` command that pnpm printed. In cmd, put the path in double quotes, not single quotes.

This creates `patches/moment.patch` and adds a line to `pnpm-workspace.yaml`. Commit both, or the warning comes back on other PCs and on the build server. The patch works only when the packages are installed with pnpm.

**4.** Check for language files:

```bat
findstr /s /n "moment/" src\*.ts
```

Change `moment/locale/...` to `moment/dist/locale/...`. The old path loads a second copy of `moment`.

**Why not replace `moment` completely?** `moment` still works but gets no new features, so moving to another library is a fair long-term plan. It is a separate and much riskier job:

- Every `moment(...)` call has to be rewritten.
- Format codes differ. The day of the month is `DD` in `moment` but `dd` in Luxon and date-fns, so a missed one can send a wrong date without any error.
- The Material date adapter, the date picker formats, and every date sent to the backend need testing again.

This command lists the files involved:

```bat
findstr /s /m "moment" src\*.ts
```

## 4. Make the first bundle smaller

The first bundle is everything the browser loads before the first screen. Find out what is in it.

**1.** Save [tools/bundle-size.js](tools/bundle-size.js) as `bundle-size.js` in the project folder. It only reads a file on your PC and sends nothing anywhere.

**2.** Run:

```bat
node node_modules\@angular\cli\bin\ng.js build --stats-json
```

```bat
node bundle-size.js
```

It lists the largest packages in the first bundle. Delete `bundle-size.js` afterwards, or leave it out of the commit.

**3.** Match the list with these fixes. The savings are from the sample app, so yours will differ:

| In the list | What to do | Saved on the sample |
| --- | --- | --- |
| `primeng`, `@primeuix/...` | Remove PrimeNG if the app uses only one or two of its components. This also avoids the license question in [angular-22.md](angular-22.md) | About 170 kB for the theme setup alone |
| `chart.js` | Register only the chart types you use, see below | About 50 kB |
| `primeflex (css)` | Remove it if the app does not need its classes. Some class names, such as `mt-4`, exist in Bootstrap too with a different size, so check the spacing on your screens | About 360 kB, the size of its CSS file |
| `your code: ...` | Load that part only when its page opens, with `loadChildren` in the routes. Its module must then not be imported in `app.module.ts` | Depends on your app |

**Register only the charts you use.** This example is for bar charts. In `app.module.ts`:

```ts
import { provideCharts } from 'ng2-charts';
import { BarController, BarElement, CategoryScale, LinearScale, Legend, Tooltip } from 'chart.js';
```

Replace `provideCharts(withDefaultRegisterables())` with:

```ts
provideCharts({
  registerables: [BarController, BarElement, CategoryScale, LinearScale, Legend, Tooltip],
}),
```

Add `LineController`, `LineElement` and `PointElement` for line charts, `PieController` and `ArcElement` for pie charts, and `DoughnutController` and `ArcElement` for doughnut charts. If one is missing, the chart stays empty and the browser console says that it `is not a registered` controller, element or scale.

## 5. Check and commit

The build should end with `Application bundle generation complete` and no `WARNING` lines. Then check downloads, date pickers, charts and the general layout, and commit:

```bat
git add -A
git commit -m "Fix build warnings on Angular 21"
```
