# LOYOLA PEMP — Design System & Theme Specification

> **Status:** Step 1 implemented (2026-12-20, `unlive` branch) — theme toggle on every page + light token foundation. Steps 2–4 are the migration plan in §11.
> **Applies to:** all three portals (Admin, Staff, Student) + landing page. Companion docs: `BRANCH_WORKFLOW.md` (branches/releases), Obsidian vault `Sylvester's World/Projects/LOYOLA-PEMP/Knowledge/05 UI & Design System`.

---

## 1. Design idea (the "Apple-themed" concept)

The app follows Apple's human-interface ideas, adapted for a college portal:

1. **Clarity** — text is legible at every size; hierarchy comes from weight/size/contrast, not decoration.
2. **Deference** — chrome (bars, borders, shadows) stays quiet so content (students, marks, files) is the foreground.
3. **Depth** — surfaces layer subtly (background → card → inset → sheet) with hairline borders and soft shadows; motion is purposeful and brief.
4. **Familiarity** — system font stack (SF on Apple devices), pill/rounded controls, standard iOS-style segmented controls, bottom sheets and modals, traffic-light semantics (blue = primary, green = success, amber = warning, red = danger).

**Two personalities, one system:**
- **Admin** keeps the expressive dark identity: glass chrome, radial glow, Halo notifications.
- **Staff** is a restrained professional console (flat, hairlines, single accent) with a *mild* Halo hover (see §7).
- **Student** (QR intake today, PWA portal next) is the simplest: largest touch targets, highest contrast, fewest controls.

## 2. Themes

The app supports **Dark** (default, original identity) and **Light** (added 2026-12-20). Rules:

- A **ThemeToggle button (icon + small text "Light"/"Dark") appears on every page**: landing nav, portal desktop top bar, portal mobile header, student QR header.
- Choice persists per device (`localStorage` key `pemp-theme`); first visit follows the OS `prefers-color-scheme`; dark is the fallback.
- The theme is applied **before first paint** by an inline script in `index.html` (no flash of wrong theme): it sets `<html data-theme="light|dark">` and toggles the `dark` class.
- Implementation: Tailwind v4 `@theme` tokens (§3) are overridden under `:root[data-theme="light"]` in `src/index.css`; staff variables (`--sc-*`) likewise. `dark:` variants key off the `.dark` class (`@custom-variant dark (&:where(.dark, .dark *))`).
- The landing **hero shader stays cinematic-dark in both themes** (by design — it's artwork, like an Apple product hero); the landing *nav bar* follows the selected theme.

### ThemeToggle component spec

`src/components/ThemeToggle.tsx` — used everywhere, do not hand-roll variants:

| Aspect | Spec |
|---|---|
| Anatomy | Sun icon + text **Light** (in dark mode) / Moon icon + text **Dark** (in light mode) |
| Size | min-height 38px, padding 0 12px, radius 10px, 12px medium label |
| Style | translucent white wash + hairline border (flips to black-alpha hairline in light theme via token remap) |
| A11y | `aria-label` "Switch to light/dark theme", visible focus ring, text is always visible (not icon-only) |
| Sync | Multiple mounted instances (desktop + mobile headers) sync via `pemp-theme-change` window event |

## 3. Colour tokens

Defined once in `@theme` (`src/index.css`); light values override under `:root[data-theme="light"]`.

| Token | Dark | Light | Usage |
|---|---|---|---|
| `--color-background` | `#000000` | `#F5F5F7` | Page background (Apple grouped-background grey in light) |
| `--color-on-background` | `#F5F5F7` | `#1D1D1F` | Primary text on background |
| `--color-surface` | `#1C1C1E` | `#FFFFFF` | Cards/panels |
| `--color-surface-secondary` | `#2C2C2E` | `#F5F5F7` | Inset surfaces |
| `--color-surface-elevated` | `#3A3A3C` | `#FFFFFF` | Sheets/menus |
| `--color-text-secondary` | `#98989D` | `#6E6E73` | Secondary text (≥4.5:1 on its surface — check on cheap panels, §10) |
| `--color-outline` | `#38383A` | `#D2D2D7` | Strong borders/dividers |
| `--color-card` | `#161618` | `#FFFFFF` | Card fill token |
| `--color-primary` | `#0A84FF` | `#0071E3` | Primary actions, links, focus rings (Apple blue) |
| `--color-primary-fill` | `#007AFF` | `#0071E3` | Button fills |
| `--color-on-primary` | `#FFFFFF` | `#FFFFFF` | Text on primary |
| `--color-success` | `#30D158` | `#248A3D` | Present/Graded/Success (light value darkened for contrast on white) |
| `--color-warning` | `#FF9F0A` | `#B25E00` | Draft/Pending warnings (darkened for light contrast) |
| `--color-danger` | `#FF453A` | `#D70015` | Absent/errors/destructive (darkened for light contrast) |
| `--font-*` | system stack | same | `-apple-system, "SF Pro Text/Display", "Plus Jakarta Sans", sans-serif` |
| `--font-mono` | SF Mono/JetBrains Mono stack | same | Reg. numbers, marks, tabular figures |

**Staff console variables** (`--sc-*` on `.staff-console`, same override pattern): panel `#141416`→`#FFFFFF`, card `#101012`→`#FBFBFC`, text `#ECECEE`→`#1D1D1F`, muted `#A1A1A6`→`#6E6E73`, dim `#6E6E73`→`#86868B`, accent `#3B82F6`→`#0071E3`, border white-alpha→black-alpha.

**Semantic rules:** success/warning/danger are *text-coloured* in light mode at the darkened values above — never use the raw dark-mode brights (`#30D158` etc.) as text on white. Chips use 10% alpha fills of the semantic colour + 25% alpha border (`.staff-chip-*`).

## 4. Typography

- Font stack: system-first (SF Pro on Apple hardware = native feel), Plus Jakarta Sans / Inter as web fallbacks (landing uses Inter via `.kw-landing`).
- Scale in use: page title 22–26px semibold; section titles 15–19px; body 13–14px; meta/labels 11–12.5px uppercase-tracked (`staff-label`: 11px, 600, +0.08em tracking).
- **Floor rule (device fix, §10):** body text ≥14px on small screens, labels ≥12px; tabular numbers (`tabular-nums`) for all marks/counts.
- Reg. numbers and emails always mono, never truncated silently on phones (wrap or shrink-to-fit, don't ellipsis into unusability).

## 5. Layout & spacing

- Portal shell: left sidebar 256px (collapsible, desktop) / top bar + slide-down menu (mobile); content max-width 1440px, padding 16/24/32px by breakpoint.
- Landing: fixed 60px nav, max-width 1180px content. Student intake: max-width 2xl centered column.
- Spacing rhythm: 4/8/12/16/20/24/32px; card padding 12–20px; section gaps 16–24px. Radii: controls 8–11px, cards 10–20px by surface (staff console standardized at 8–10px).
- **Touch targets: minimum 44×44px** for anything tappable on touch devices (audit icon-only buttons, chips' parents, slider rows).

## 6. Components

| Component | File | Spec highlights |
|---|---|---|
| ThemeToggle | `components/ThemeToggle.tsx` | §2 — on every page, icon + small label |
| LayoutShell | `components/LayoutShell.tsx` | Admin: glass chrome + radial glow. Staff: flat solid chrome. Both: back button top-left is the *only* back affordance (no in-page duplicates) |
| AppleModal | `components/AppleModal.tsx` | Portal to body, viewport-centered, blurred backdrop, universal high-contrast ✕ close, rim variants |
| Halo notifications | `components/ui/halo-notification.tsx` + `ToastViewport.tsx` | Multi-colour conic rim glow, animated border trail on hover/focus, glyph-stagger text; every async outcome toasts here |
| AnimatedBackButton | `components/ui/animated-back-button.tsx` | Shell-level back only |
| Buttons | `apple-btn-primary/secondary` (admin), `.staff-btn-primary/secondary` (staff) | Primary = blue fill; hover adds soft accent glow (staff) / brightness (admin); disabled at 50% |
| Inputs | `.staff-input` / admin field classes | 38px+, hairline border, blue focus ring (2px outline token), inline errors below field |
| Chips/badges | `.staff-chip-*`, pills | Status language: success=done/present, amber=draft/pending/half-registration, red=absent/error, neutral=pending info |
| Sliders | `input.apple-slider` | 6px track with blue fill, 18px white thumb; always paired with a numeric input for precision |
| Cards | `.apple-card`, `.staff-panel`, student cards | Hairline border + soft shadow; hover (staff cards) = border lift + shadow + mild Halo (§7) |

## 7. The Halo (signature glow) — usage rules

Halo = multi-colour conic gradient ring (`#FF0080 → #7928CA → #00D4FF → #0070F3`) with a blurred ambient layer, rotating via `@property --halo-angle` + `haloSpin`.

- **Notifications:** full-strength (animated rim blobs + border trail) — attention is the point.
- **Gate buttons when running/ON:** full-strength rotating ring (`.halo-btn-running`).
- **Staff hover surfaces:** *mild* version only — `.staff-halo`: ring at 55% opacity, ambient blur at 22%, slow 6s spin, **invisible at rest**, hover/focus-within only. Applied to student cards, student-list rows, criterion rows, staff nav links.
- **Never:** static glows on non-interactive text, glows on admin data cards (kept calm), or animation without a `prefers-reduced-motion` fallback (all Halo motion respects it).

## 8. Motion

- Page/simulated transitions: 140–220ms ease-out (sheet enter, staff-enter fade+rise 6px). Nothing bounces; nothing loops except Halo rings on active/hover states.
- Lists/grids do not animate on every data refresh (realtime updates must not jank — incremental merge in PortalContext).
- `prefers-reduced-motion: reduce` disables entrance + halo-spin animations globally for staff surfaces.

## 9. Accessibility targets

- Contrast: text ≥4.5:1 on its surface in **both** themes (verify `--color-text-secondary` and semantic colours on white/black — light semantic values in §3 exist for this).
- Focus: 2px primary outline + 2px offset on all interactive elements (`:focus-visible` base rule); modals trap-ish focus and always expose ✕.
- Labels: every icon-only control has `aria-label`; status is never colour-alone (icon + text chips).
- Targets ≥44px on touch (§5).

## 10. Device & responsive targets (the known flaw being fixed)

**Problem (2026-12-20):** the dark design was tuned on a 2K home monitor; on Android phones and old laptops it feels unsettled — small text, cramped cards, expensive blur, washed-out greys.

Targets for the fix:
- **Widths:** 360 (Android), 768 (tablet/small laptop), 1024, 1280, 1440, 1920 — all three portals, no horizontal scroll at 360px.
- **Low-end performance fallbacks:** under `max-width: 768px` or `prefers-reduced-motion`, reduce backdrop-blur radius/ disable glass saturation layers; shadows soften; Halo ambient blur already hover-only.
- **Readability floors:** §4 type floors; muted text not below `#6E6E73` on light / keep ≥`#98989D` on dark for secondary text.
- **Verify on real hardware:** at least one low-end Android + one old laptop before any UI change merges to `main` (staging first, always).

## 11. Light-theme implementation steps

- [x] **Step 1 (this change):** token foundation + pre-paint script + ThemeToggle on every page + staff-variable overrides + dark-utility remap bridge (bg-black/\\*, border-white/\\*, bg-white/\\* attribute selectors) + landing nav flip (hero stays dark by design).
- [ ] **Step 2:** per-view hardcoded-colour audit — replace utility-bridges with tokens view by view (admin views first, then student intake forms, then landing below-the-fold sections), screenshot-verify each view in both themes on staging.
- [ ] **Step 3:** device pass per §10 (360px + low-end laptop) in both themes; fix truncation/targets/blur costs.
- [ ] **Step 4:** merge `unlive → main` (PR), deploy live rules only if rules changed in the same release, verify live asset + spot-check both themes as admin/staff/student.

## 12. File map (where design lives)

| Concern | File |
|---|---|
| Tokens + theme overrides + staff system + Halo CSS | `src/index.css` |
| Theme state/persistence | `index.html` (pre-paint script), `src/components/ThemeToggle.tsx` |
| Shells (admin glass / staff flat) | `src/components/LayoutShell.tsx` |
| Modals, toasts, back button, loaders | `src/components/AppleModal.tsx`, `ToastViewport.tsx`, `components/ui/*` |
| Landing artwork | `src/views/LandingPageView.tsx`, `ShaderRibbonCanvas.tsx` |
| Breakpoints | Tailwind defaults (sm 640 / md 768 / lg 1024 / xl 1280) + component-level classes |
