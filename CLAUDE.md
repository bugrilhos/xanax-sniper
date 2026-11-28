# Instructions for Claude

Read `PROJECT.md` before changing anything, then `DECISIONS.md` (rules, and ideas already rejected — don't re-propose them without a new reason).

Hard rules (details in PROJECT.md):
- No automated requests to Torn's non-API pages; the quick button acts only on the user's tap.
- Never expose Full/Limited API keys to third-party scripts or sites; never commit secrets here.
- Don't break production: the backend is live (Supabase `ciypcijbvyybqastkadl`), anon RPCs must stay under the 3 s timeout.
- Deliver each version through the install page artifact (same link), with whole-script + 2-part + 3-part copies verified to join back.

Every release: bump the version, test, `tools/build_page.py`, publish the page, then commit here — script, any backend SQL (functions/tables snapshot + migration file), a CHANGELOG line, and PROJECT.md / DECISIONS.md updates when behaviour or rules change.
