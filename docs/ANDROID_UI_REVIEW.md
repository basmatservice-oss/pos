# Android UI Review and Implementation Record

## Scope

- Work branch: `packaging/capacitor-electron22-win7-android8`
- Baseline branch head at start of this work: `3c38d95`
- `main` is not modified.
- Android client and standalone interfaces are in scope.
- Desktop UI, database schema, inventory costing, sales logic, permissions, and accounting rules remain out of scope.

## Source review findings

1. Android client navigation could render both the Android bottom navigation and the responsive bottom navigation.
2. The primary POS kept a large cart panel in the phone layout, reducing product browsing space, especially on short screens.
3. Android table CSS forced every table to at least 560px on narrow screens, creating horizontal scrolling even for simple tables.
4. Receipt previews used a fixed thermal-paper width and their action controls were not consistently marked for mobile layout.
5. Several pages relied on the parent Android content scroller, while others used their own scroll regions. Dialogs needed a consistent viewport-height and safe-area limit.
6. Theme-specific responsive treatment was concentrated in LineageOS 24, so other themes did not receive the same structural behavior.
7. Operational report tables truncated several result sets to 15 or 30 rows. Exporting the rendered report would therefore have omitted records.
8. Operational reports showed cash/bank balances and shift totals, but not all detailed movement rows in the same report surface. Financial report exports were incomplete across tabs.

This was a source-code review. It was not a visual test on a physical Android device or emulator.

## Changes implemented on the work branch

### Android layout and POS

- Prevented the duplicate responsive bottom navigation from rendering in Android.
- Added a phone-portrait products-first POS layout with a persistent cart summary and a bottom cart sheet.
- Added expand/collapse behavior to the cart sheet using the handle and touch gestures.
- Kept the cart panel visible beside products in supported landscape phone widths and on larger layouts.
- Added shared Android dialog sizing/scroll rules for short screens and safe areas.
- Removed the blanket 560px minimum width from all narrow-screen tables; only tables explicitly marked as wide retain horizontal scrolling.
- Applied responsive receipt preview sizing to sales and purchase receipt dialogs while preserving the actual thermal print width.
- Added safe-area and landscape handling to the dedicated mobile-sales shell.

### Offline guide

- Added a local, static usage guide with search and categories.
- Added access from the app launcher and the dedicated mobile-sales header.
- The guide content is bundled with the app and does not require network access.

### Reports and exports

- Added shared PDF/CSV export controls for the main reports, operational report sections, and financial report tabs.
- CSV is written to Android Downloads through MediaStore on Android 10+; non-native browser use falls back to a normal download.
- PDF opens Android's system print flow, where the user can choose **Save as PDF**.
- Exports include business identity, report title, date range, active filters, and all rows rendered by the report.
- Removed 15/30-row display caps from operational report tables.
- Added detailed sales-return and purchase-return headers/items, shift movements, cash-account movements, bank-account movements, and sales/return tax rows.
- Added detailed cash/bank movements to the financial report and converted balance-sheet details to tables.
- Added a unit test for the new operational movement data.

### Theme behavior

- Added shared Android layout rules that apply across the six themes.
- Added theme-variable styling for the new guide and report export controls.
- Kept expanded report tables, export controls, and the guide restricted to Android so the desktop report layout and app launcher remain unchanged.
- Preserved theme-specific colors and visual treatments rather than replacing all themes with one appearance.

## Acceptance test matrix

| Area | Required cases |
|---|---|
| Width | 320, 360, 375, 390, 430px |
| Height | 600–700px short-screen cases |
| Orientation | Portrait and landscape |
| Devices | Phone and tablet |
| Themes | Modern, Classic, Brutalist, Glassmorphism, Playful, LineageOS 24 |
| Modes | Android standalone and Android client |
| POS | Add/remove items, quantity/unit edits, barcode camera and external scanner, held invoices, discounts, customers, all payment methods, receipt |
| Navigation | No duplicate bottom bar; every route and action remains reachable |
| Scroll | Page end reachable, no clipped buttons, no unintended horizontal page scrolling |
| Dialogs | Short-screen scrolling, keyboard visibility, safe areas, close/action controls |
| Guide | Search and article navigation while offline |
| Reports | Every report/tab exports PDF and CSV; all rows and active filters are retained |
| Data safety | No database/schema or accounting behavior changes |

## Verification status

- Static source review: performed.
- Code changes: committed to the work branch.
- Unit tests, TypeScript validation, frontend build, and native bundle checks: must be confirmed from the configured GitHub Actions run.
- Physical-device/emulator visual testing: not yet performed.
- APK: not built; build remains deferred until implementation checks are complete.

A successful build alone is not sufficient to close the Android UI review. The final acceptance still requires real-device verification at the listed screen sizes and orientations.
