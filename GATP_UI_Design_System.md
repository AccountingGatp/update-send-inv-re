# GATP UI Design System — Forest & Sage

Use this design system for GATP internal tools, dashboards, accounting workflows and client portals. Preserve the recognizable visual identity while adapting layout to the task.

## Foundation

- Style: modern, minimalist, editorial enterprise dashboard.
- Light mode: warm ivory background, white surfaces, forest-green navigation, muted sage accents.
- Typography: Georgia (serif) for large page titles; Inter, Segoe UI, Arial, sans-serif for controls, tables and body copy. Use tabular numerals for financial data.
- Keep main headings expressive but task-specific. Labels and table values must remain readable (normally 14–16 px); use 20 px section headings.
- Use restrained borders, rounded corners and generous whitespace; avoid heavy shadows, gradients, ornamental imagery and unnecessary badges.

## Design tokens

```css
:root {
  --background: #f5f6f2;
  --surface: #ffffff;
  --sidebar: #203e37;
  --primary: #284b43;
  --primary-hover: #31584c;
  --accent: #52806c;
  --sage-light: #edf4ed;
  --text: #23322f;
  --muted: #53645a;
  --border: #e4e9e3;
  --success-bg: #eaf4ea;
  --success-text: #367049;
  --warning-bg: #fff4e2;
  --warning-text: #754b19;
  --error-bg: #fff2eb;
  --error-text: #a5532a;

  --font-heading: Georgia, serif;
  --font-body: Inter, "Segoe UI", Arial, sans-serif;
  --radius-card: 11px;
  --radius-control: 6px;
  --space-1: 8px;
  --space-2: 12px;
  --space-3: 20px;
  --space-4: 28px;
  --space-5: 36px;
}
```

## Components and layout

- Left sidebar: approximately 260 px wide on desktop, dark forest green, white text, subtle lighter green active navigation. Collapse into compact navigation on mobile.
- Main workspace: quiet ivory canvas, responsive horizontal padding, clear heading and concise descriptive text only when needed.
- Cards: white background, 1 px neutral border, 11 px corner radius and 24–28 px padding.
- Buttons: forest-green primary actions with white text; secondary actions use white backgrounds and subtle borders. Provide clear hover, focus and disabled states.
- Forms: labels above or alongside fields, dashed upload areas, plain inputs, compact error messages next to the relevant control.
- Tables: simple headers, thin horizontal separators, right-aligned currency/number columns, bold totals with pale sage highlight. Keep data dense enough to scan, without crowding.
- Status: pale green for success, amber for review and pale orange for errors. Include text or icons so status is not communicated with color alone.
- Responsive: use CSS Grid/Flexbox; stack cards and form columns on small screens; allow wide financial tables to scroll horizontally.
- Accessibility: preserve keyboard support, visible focus, sufficient color contrast, meaningful labels and touch-friendly controls.

## Reuse in every new project

Add this document to the root of the project. Store shared design tokens in a single CSS file (such as `theme.css`), import it on all pages, and reuse common sidebar, card, button, form, table and status components. Do not redefine colors and typography page by page.

### Instruction for the coding assistant

Read `GATP_UI_Design_System.md` before creating or modifying a frontend. Use the defined palette, typography, component styles and responsive layout as the default design system. Reuse shared CSS and components across pages. Preserve existing functionality and prioritize clear, accessible accounting and business workflows. Deviate only when the user's explicit requirements demand a different design; explain significant deviations.
