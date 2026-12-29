# Admin-only Notion-style UI experiment (`unlive` branch)

> Small reversible experiment using `DESIGN-NOTION.md` (Notion design-system analysis). **Admin panel only** — Staff, Student, Landing, and production `main` are untouched.

## How to try it
1. Open the **staging** site: https://loyola-pemp-staging.vercel.app and sign in as Admin.
2. In the desktop top bar, click **“Notion UI: OFF”** → becomes **“Notion UI: ON”**.
3. Browse Admin screens (Master Board, Batch Overview, Students, Results, etc.).
4. Click again to switch back to the original dark Admin UI. Preference is stored in `localStorage` (`pemp-admin-notion-exp`).

## How it is wired (small, safe surface area)
- `src/components/LayoutShell.tsx`:
  - `notionExp` state + `toggleNotionExp()` persisted in `localStorage`.
  - `notionEnabled = isAdminView && notionExp` — the ONLY gate.
  - Adds class `admin-notion-exp` to the shell root (admin only).
  - Renders an admin-only `nt-notice` navy hero strip with pastel dots when ON.
- `src/index.css`: all overrides live under `.admin-notion-exp` (scoped CSS, ~130 lines). No global theme tokens changed.
- `DESIGN-NOTION.md`: the attached design spec, committed as the reference.

## Tokens applied from DESIGN-NOTION.md
| Role | Token used |
|---|---|
| Primary CTA | `#5645d4` (pressed `#4534b3`), 8px rectangular buttons |
| Canvas / Surface / Hairline | `#ffffff` / `#f6f5f4` / `#e5e3df`, 12px cards |
| Ink / Secondary / Links | `#37352f` / `#5d5b54` / `#0075de` |
| Semantic | success `#1aae39`, warning `#dd5b00`, error `#e03131` |
| Hero strip | navy `#0a1530` + pastel dots `#ff64c8`, `#f5d75e`, `#2a9d99` |
| Typography | Notion Sans / Inter, 14px button labels, 44px inputs |

Decorative glows (`badge-glow`, `card-flow`, `halo-btn-running`) are neutralised inside the experiment for Notion's sober-editorial look.

## How to extend the experiment, component by component
Per `DESIGN-NOTION.md` → Iteration Guide:
1. Pick **one** component family (e.g. pills/tabs, pastel KPI tiles, comparison table).
2. Add a `.admin-notion-exp ...` rule in `src/index.css` using the exact token names from `DESIGN-NOTION.md` (avoid hard-coded hex outside the token block).
3. Keep buttons 8px rectangular, cards 12px, `full` radius only for pills/badges.
4. Verify both ON and OFF states at 360px and desktop width.
5. When satisfied (or rejected), either merge to `main` if approved, or `git revert` the experiment commits — nothing outside `.admin-notion-exp` is affected.

## Notes
- This is a visual **experiment**, not a theme migration. The earlier full light theme was rejected by the owner; this one stays opt-in and admin-only.
- Notion's spec is a light marketing-site analysis; dark-mode token values were listed as a known gap, so the experiment uses its documented light surfaces deliberately as a contrast study.
