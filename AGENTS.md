
- Mobile layout: below `md` the sidebar is an off-canvas drawer opened from the top bar in `src/pages/Index.tsx`; rows with title + actions must wrap (`flex-wrap sm:flex-nowrap`) instead of truncating the title, and responsive grids need an explicit `grid-cols-1` base. Why: the app is used on iPhone at 390px wide.

- Email sending: app emails go through `sendTemplateEmail` (`supabase/functions/_shared/transactional-email-templates/send-email.ts`) from each feature's own edge function, never through a queue or a generic send function; bounce/complaint/unsubscribe reactions live in `supabase/functions/handle-email-events` (name is fixed). Why: delivery, retries and suppression are managed by Lovable.
