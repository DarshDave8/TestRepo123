# Update to Angular 16

Copy these commands one block at a time into **cmd**. Earlier steps and known errors are in [angular-upgrade.md](angular-upgrade.md).

## 1. Finish Angular 15 first

Stop `pnpm start` with Ctrl+C, then build:

```bat
pnpm ng build
```

If the build passes, commit:

```bat
git add -A
git commit -m "Upgrade Angular Material to 15"
git status
```

`git status` must say `nothing to commit, working tree clean`.

## 2. Switch to Node 18

Angular 16 needs Node 18.10 or later (18.x). Node 18.19.0 works.

Close VS Code, open a new cmd window and go to the project folder. Use the folder that contains the Node 18 `node.exe`:

```bat
set "PATH=C:\path\to\node18;%PATH%"
```

```bat
node -v
```

It must show version 18. Then, in the same window:

```bat
set RAYON_NUM_THREADS=1
set NG_DISABLE_VERSION_CHECK=
```

These settings last only until the window is closed. Repeat this section in every new window.

## 3. Update Angular and the libraries

```bat
pnpm ng update @angular/core@16 @angular/cli@16 ngx-spinner@16 primeng@16 ngx-webstorage@12 @fortawesome/angular-fontawesome@0.13
```

**If it says "Access is denied":** Windows blocked pnpm from starting the command. Check that `node -v` still shows version 18 and that `git status` says `working tree clean`. Then start the same update directly with Node:

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@16 @angular/cli@16 ngx-spinner@16 primeng@16 ngx-webstorage@12 @fortawesome/angular-fontawesome@0.13
```

This can take 10 minutes or more. If it ends without an error:

```bat
pnpm approve-builds --all
git add -A
git commit -m "Upgrade to Angular 16"
```

## 4. Update Material and the charts library

```bat
pnpm ng update @angular/material@16 @angular/cdk@16 @angular/material-moment-adapter@16 ng2-charts@5
```

If access is denied here too:

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/material@16 @angular/cdk@16 @angular/material-moment-adapter@16 ng2-charts@5
```

Do not add `ng2-charts@5` to the update in section 3. It needs CDK 16, so that update would fail with `Incompatible peer dependencies found`.

## 5. Build, check and commit

```bat
pnpm ng build
pnpm start
```

If access is denied, use these instead. The second one starts the app without the extra options in your `start` script, such as a proxy file, so add those to the end if you need them:

```bat
node node_modules\@angular\cli\bin\ng.js build
node node_modules\@angular\cli\bin\ng.js serve
```

Check the screens that use Material, PrimeNG, charts, icons and the loading spinner. If they work, stop the server and commit:

```bat
git add -A
git commit -m "Upgrade Material and ng2-charts for Angular 16"
```

## If something goes wrong

| Problem | What to do |
| --- | --- |
| cmd shows `More?` | The pasted command is incomplete. Press Ctrl+C and paste it again as one line |
| `node -v` shows another version | The path in section 2 is wrong. Use the folder that contains the Node 18 `node.exe` |
| `Access is denied` | Replace `pnpm ng` with `node node_modules\@angular\cli\bin\ng.js` |
| `Repository is not clean` | Commit your changes, then run the update again |
| `failed to rename staging directory` | Close VS Code, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install`. Do not delete `node_modules` |
| `bundle initial exceeded maximum budget` | Raise the `initial` limit under `budgets` in `angular.json` |
| `Incompatible peer dependencies found` | Do not use `--force`. Check which library the message names |

These steps were tested on a sample app with the same libraries, using Node 18.19.0 for section 4 and the build.
