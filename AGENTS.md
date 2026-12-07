
- Mobile layout: below `md` the sidebar is an off-canvas drawer opened from the top bar in `src/pages/Index.tsx`; rows with title + actions must wrap (`flex-wrap sm:flex-nowrap`) instead of truncating the title, and responsive grids need an explicit `grid-cols-1` base. Why: the app is used on iPhone at 390px wide.
