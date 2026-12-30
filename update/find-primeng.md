# Find where the app uses PrimeNG

Do this on Angular 21, before you choose an option in [angular-22.md](angular-22.md). PrimeNG 22 needs a paid license for most companies, so first see how much of it the app really uses.

These commands only search. They change nothing. Run them in the project folder.

## 1. Find the imports

```bat
findstr /s /n "primeng/ @primeuix/" src\*.ts
```

This is the main list. Read it like this:

| Import | Meaning |
| --- | --- |
| `primeng/config`, `@primeuix/themes/...` | Theme setup only, usually in `app.module.ts` |
| `primeng/table`, `primeng/timeline` and similar | A real PrimeNG component |
| `PrimeIcons` from `primeng/api` | Only icon names. The icons come from the separate `primeicons` package |
| `MessageService`, `ConfirmationService` from `primeng/api` | Used with the toast and confirm dialog components |

## 2. Find the tags in the templates

A module import does not show which pages use the component, so search the templates too. The `.ts` files are included because some components have their HTML inside them.

```bat
findstr /s /n /l /c:"<p-" src\*.html src\*.ts
```

Then look for PrimeNG features that are added to normal tags:

```bat
findstr /s /n /l "pTemplate pTooltip pRipple pButton pInputText pTextarea pInputTextarea pBadge pSortableColumn pSelectableRow pKeyFilter pStyleClass" src\*.html src\*.ts
```

## 3. List the files that use it

This prints each file name once, so the number of lines is the number of files:

```bat
findstr /s /m /l "<p- primeng/" src\*.html src\*.ts
```

A component with a separate `.html` file can appear twice, once for each file. Leave out `.spec.ts` files, because they are only tests.

## 4. Find styles, icons and packages

Styles written for PrimeNG parts:

```bat
findstr /s /n /l /c:".p-" src\*.scss src\*.css
```

This also finds Bootstrap's spacing classes, such as `.p-3`. Ignore those.

Icons:

```bat
findstr /s /n /l "PrimeIcons pi-" src\*.ts src\*.html
```

This can also match other words that contain `pi-`, such as `api-`. Look for `pi pi-...`.

Packages and style files:

```bat
findstr /n "prime" package.json angular.json
```

## 5. Decide

| What you found | What to do |
| --- | --- |
| Only theme setup and `PrimeIcons` | Remove PrimeNG |
| One or two components on a few pages | Replace them with Angular Material or your own HTML, then remove PrimeNG |
| Many components on many pages | Stay on Angular 21, or let the team decide about the license |

## 6. Remove PrimeNG when nothing uses it

**1.** Delete the component modules, such as `TimelineModule`, from the module `imports` and `exports` lists.

**2.** In `app.module.ts`, delete `providePrimeNG(...)` and its two import lines.

**3.** Replace `PrimeIcons` names with plain text. For example, `PrimeIcons.CHECK` becomes `'pi pi-check'`. Then delete the import. Keep the `primeicons` package and its line in `angular.json`, because the icons still need them.

**4.** Run the command in section 1 again. It should print nothing. Then remove the packages:

```bat
pnpm remove primeng @primeuix/themes
```

**5.** Build, check the pages you changed, and commit:

```bat
node node_modules\@angular\cli\bin\ng.js build
```

```bat
git add -A
git commit -m "Remove PrimeNG"
```

Removing PrimeNG also makes the first bundle smaller, see section 4 of [angular-21-warnings.md](angular-21-warnings.md).
