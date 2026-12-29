# CNT candidate assessment portal

A small static site where candidates view their take-home assessment and submit a pull request link. Candidates enter their name, email and role to open their assessment. Their tasks are shown on the assessment page, and the assessment repository is public.

Live: https://cinte-id.github.io/assessment-portal/

## Local preview

```sh
python3 -m http.server
```

Then open http://localhost:8000. The preview talks to the configured Supabase project, so a submission made locally is a real one.

## Configuration

`config.js` holds the Supabase project URL, the anon key and the assessment repository URL. The anon key is public by design. Never add a service role key, secret key or database password to this repository.

## Architecture

- Static UI (HTML, CSS, JavaScript; no build step), hosted on GitHub Pages.
- Supabase Postgres behind two RPC functions, `get_assessment` and `submit_assessment`. Row level security is enabled and the browser roles have no direct table access.
- A `notify-submission` Edge Function emails HR about a new submission, including the candidate's name, email, role and pull request link. Its secrets are set in Supabase.

Task content and candidate names live only in the database. Do not commit them here.
