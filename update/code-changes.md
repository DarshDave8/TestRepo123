# Code and style changes, by version

A short list of what you change by hand. The full steps are in each version's file.

| Angular | File | Change | Steps |
| --- | --- | --- | --- |
| 13 | download code | Remove the Internet Explorer `msSaveOrOpenBlob` branch | [angular-upgrade.md](angular-upgrade.md) |
| 15 | `src/styles.scss` | Remove `~` from `@import` lines | [angular-upgrade.md](angular-upgrade.md) |
| 15 | `src/material-theme.scss`, `angular.json` | Add a theme for the `legacy-*` components | [material-theme-15.scss](styles/material-theme-15.scss) |
| 16, before 17 | whole app | Move to the new Material components | [angular-17.md](angular-17.md) |
| 16, before 17 | `src/material-theme.scss` | Remove the legacy lines | [material-theme-16.scss](styles/material-theme-16.scss) |
| 16, before 17 | `src/styles.scss` | New class names for table header, tooltip, dialog and active tab | [global-styles.scss](styles/global-styles.scss) |
| 17 | modules | `NgChartsModule` becomes `BaseChartDirective` and `provideCharts` | [angular-17.md](angular-17.md) |
| 18 | `app.module.ts` | `NgxWebstorageModule` becomes `provideNgxWebstorage` | [angular-18.md](angular-18.md) |
| 18 | modules | `HttpClientModule` becomes `provideHttpClient`. Remove leftovers from `exports` | [angular-18.md](angular-18.md) |
| 18 | `src/material-theme.scss` | `m2-` theme functions (automatic) | [material-theme-18.scss](styles/material-theme-18.scss) |
| 19 | `app.module.ts`, `angular.json` | `providePrimeNG` replaces the old PrimeNG CSS files | [angular-19.md](angular-19.md) |
| 19 | `src/material-theme.scss` | `mat.core()` is replaced (automatic) | [material-theme-19.scss](styles/material-theme-19.scss) |
| 20 | modules and HTML | Renamed PrimeNG components | [angular-20.md](angular-20.md) |
| 21 | `src/styles.scss` | Cleaner look for tables, cards, tabs, dialogs and inputs. Replaces `global-styles.scss`. Bootstrap must be loaded from `angular.json` first | [styles.scss](styles/styles.scss), [angular-21-warnings.md](angular-21-warnings.md) section 1 |
| 22 | `tsconfig.json` | `ignoreDeprecations`, no `downlevelIteration` | [angular-22.md](angular-22.md) |
| 22 | `package.json` | Remove tslint, codelyzer and protractor. Decide about the PrimeNG license | [angular-22.md](angular-22.md) |
