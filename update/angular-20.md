# Update to Angular 20

Start only when Angular 19 works and is committed ([angular-19.md](angular-19.md)). These steps passed on a small sample app with the same libraries, including a browser check. A real app has more screens, so check yours carefully.

If `pnpm ng` works on your PC, you can write `pnpm ng` instead of `node node_modules\@angular\cli\bin\ng.js`.

**What changes:** PrimeNG 20 removes several components that were renamed earlier.

## 1. Set up the window

Angular 20 needs Node 22.12 or later 22.x.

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

Leave `ngx-spinner` out: there is no version 20, and version 19 works.

```bat
node node_modules\@angular\cli\bin\ng.js update @angular/core@20 @angular/cli@20 ngx-webstorage@20 @fortawesome/angular-fontawesome@2 primeng@20
```

```bat
pnpm approve-builds --all
```

```bat
git add -A
git commit -m "Upgrade to Angular 20"
```

## 3. Update the PrimeNG theme package and charts

The theme package has a new name:

```bat
pnpm remove @primeng/themes
```

```bat
pnpm add @primeuix/themes@1 ng2-charts@9
```

Change the theme import:

```ts
import Aura from '@primeuix/themes/aura';
```

## 4. Rename the removed PrimeNG components

Find them:

```bat
findstr /s /n "primeng/dropdown primeng/calendar primeng/inputswitch primeng/overlaypanel primeng/sidebar primeng/inputtextarea primeng/tabview primeng/tabmenu primeng/chips primeng/messages primeng/defer" src\*.ts
```

Change the import in the module and the tag in the HTML:

| Old | New |
| --- | --- |
| `<p-dropdown>`, `DropdownModule`, `primeng/dropdown` | `<p-select>`, `SelectModule`, `primeng/select` |
| `<p-calendar>`, `CalendarModule`, `primeng/calendar` | `<p-datepicker>`, `DatePickerModule`, `primeng/datepicker` |
| `<p-inputSwitch>`, `InputSwitchModule`, `primeng/inputswitch` | `<p-toggleswitch>`, `ToggleSwitchModule`, `primeng/toggleswitch` |
| `<p-overlayPanel>`, `OverlayPanelModule`, `primeng/overlaypanel` | `<p-popover>`, `PopoverModule`, `primeng/popover` |
| `<p-sidebar>`, `SidebarModule`, `primeng/sidebar` | `<p-drawer>`, `DrawerModule`, `primeng/drawer` |
| `pInputTextarea`, `InputTextareaModule`, `primeng/inputtextarea` | `pTextarea`, `TextareaModule`, `primeng/textarea` |

`p-dropdown` and `p-calendar` were tested on the sample app. The other rows come from the packages, so check those screens closely. These need more than a rename:

- `p-tabView` and `p-tabMenu` become `p-tabs`, which has a different HTML structure.
- `p-chips` becomes `p-autocomplete` with `[multiple]="true"` and `[typeahead]="false"`.
- `p-messages` becomes one `p-message` per message.
- `pDefer` becomes Angular's own `@defer` block.

## 5. Replace `container-element`

The update can rewrite `[ngSwitch]` as `@switch`. If a template used the made-up tag `<container-element [ngSwitch]="...">`, the build now stops with `NG8001: 'container-element' is not a known element`. It only worked before because `ngSwitch` was on it. Find them:

```bat
findstr /s /n "container-element" src\*.html src\*.ts
```

Replace `<container-element>` with `<ng-container>`, and `</container-element>` with `</ng-container>`. If the tag has a `class` or `style`, use a `<div>` instead, because `ng-container` adds nothing to the page.

## 6. Build, check and commit

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
pnpm start
```

Check the main screens. When they look right, commit:

```bat
git add -A
git commit -m "Rename PrimeNG components for Angular 20"
```

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `UNKNOWN: unknown error, open ... .angular\cache` | Another program is holding the build cache. Stop other builds, close editors, run `rmdir /s /q .angular` and build again. If it returns, run `node node_modules\@angular\cli\bin\ng.js cache disable` |
| `failed to rename staging directory` | Close all editors, check that `RAYON_NUM_THREADS=1` is set, then run `pnpm install` again until it finishes. Do not delete `node_modules`. Then run the two commands below |
| `Cannot find module ... ng.js` | The install did not finish. Same fix as above |
| `Incompatible peer dependencies found` | Check that the command matches this page exactly. Do not use `--force` |
| Many `is not a known element` errors at once | Usually one broken import in a module. Fix the first `.module.ts` error, then build again |
| `'container-element' is not a known element` | Do section 5 |
| `Module not found ... "./dropdown" is not exported` | Rename that component, see section 4 |
| `ngx-spinner@20 does not exist` | Leave `ngx-spinner` out of this update |

If the install failed after `package.json` was already updated, finish `pnpm install` and then run the code changes the update missed:

```bat
pnpm add -D @schematics/angular@20
set NG_DISABLE_VERSION_CHECK=1
node node_modules\@angular\cli\bin\ng.js update @angular/cli --migrate-only --from=19 --to=20 --allow-dirty
node node_modules\@angular\cli\bin\ng.js update @angular/core --migrate-only --from=19 --to=20 --allow-dirty
set NG_DISABLE_VERSION_CHECK=
pnpm remove @schematics/angular
```

`@schematics/angular` is only needed for a moment. Without it, pnpm projects get `Migrations for package were not found`.
