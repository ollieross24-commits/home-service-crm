# Squall design

## Direction
- **Product**: runs a home service business, from quote to paid invoice, for owners at a desk and crews on a phone.
- **Character**: calm, weatherproof, exact.
- **World**: harbour, wind and weather. The mark is three gust lines.
- **Moments**: the sign-in panel and the money chart on the dashboard. Everything around them stays quiet.
- **Signature**: the gust lines (`components/brand/gust.tsx`). Only on sign-in and brand surfaces, never as decoration inside the app.

## Colour
Tokens live in `src/app/globals.css`, for light and dark. Never write a raw colour in a component, except a colour people picked themselves (jobs, crews, documents) and light paper that stays light in dark mode.
- Surfaces are neutral: `background`, `surface`, `surface-2`.
- Text has three roles: `foreground`, `muted-foreground`, `subtle-foreground`. No opacity on text.
- One accent, `primary` (harbour teal, amber for vending): the main action, what is selected, links.
- `success`, `warning`, `danger` and `info` only carry meaning. For warning as words use `text-warning-text`; `text-warning` is for icons and dots.
- All text reaches 4.5 to 1.
- No gradients on surfaces, glows, or coloured stripes down the side of a card. A job's colour is a small dot.

## Type
Geist. Weights 400, 500 and 600. Sentence case. Numbers in columns use `tabular`.

| Class | Size | For |
| --- | --- | --- |
| `text-micro` | 11 | counters |
| `text-caption` | 12 | labels, table heads |
| `text-small` | 13 | secondary lines |
| `text-body` | 14 | the default |
| `text-lead` | 15 | card titles, phone text |
| `text-title` | 16 | dialog titles |
| `text-heading` | 18 | section headings |
| `text-page` | 22 | page titles, key figures |
| `text-figure` | 24 | a page's one big number |

Don't use `text-[13px]` and the like. Public pages can go larger for headlines.

## What is selected
- One of a few views: a segmented control, `bg-surface-2 p-0.5` track with a `bg-surface shadow-sm` thumb.
- A filter or toggle chip: `bg-primary-soft text-primary`, with `border-primary` if it has a border.
- A place in a side menu: `bg-surface-2 font-medium text-foreground`.
- Solid `primary` is for buttons that do something, never for "this one is picked".

## Words
- Page titles name the page or the day. No greetings.
- Dates through `formatDay` and `formatDayRange` (`lib/dates.ts`), never "2027-01-08".
- Stored codes through `codeWords` (`lib/code-words.ts`) or a label map, never "in_progress".
- Label first, number under it. Money through `formatMoney`.
- Say what happened and what to do next. No exclamation marks, no em dashes in sentences, no arrows on links.

## Layout and motion
- The menu bar measures itself. New sections go in `components/shell/nav.ts` and move to "More" when there is no room. A menu with more than about eight pages gets a `section` on each page, and the sections sit side by side.
- Cards: `Card`, `CardHeader`, `CardBody`. Empty lists use `EmptyState` inside a card, under the page's title.
- Name the properties in a transition, 120 to 300 ms, `--ease-out`. No bounce, no hover scaling. Respect reduced motion.
- Check every change at 1440 and 1024 wide, on a phone, and in dark mode.
