// Emails HR about a new submission. All secrets come from the function environment.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';

const ALLOWED_ORIGIN = /^(https:\/\/cinte-id\.github\.io|http:\/\/localhost(:\d+)?)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  const origin = req.headers.get('Origin');
  if (origin && ALLOWED_ORIGIN.test(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405);

  const payload = await req.json().catch(() => null);
  const submissionId = payload?.submission_id;
  if (typeof submissionId !== 'string' || !UUID.test(submissionId)) {
    return json(req, { error: 'invalid_submission_id' }, 400);
  }

  try {
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await db
      .from('submissions')
      .select('id, pr_url, notes, created_at, email_sent_at, candidate_email, candidates(name, role_id, email, roles(name))')
      .eq('id', submissionId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return json(req, { error: 'not_found' }, 404);
    if (data.email_sent_at) return json(req, { skipped: true });

    // deno-lint-ignore no-explicit-any
    const candidate = data.candidates as any;
    const name: string = candidate.name;
    const email: string = data.candidate_email || candidate.email || '-';
    const role: string = candidate.roles?.name ?? candidate.role_id;
    const link = /^https?:\/\//i.test(data.pr_url)
      ? `<a href="${escapeHtml(data.pr_url)}">${escapeHtml(data.pr_url)}</a>`
      : escapeHtml(data.pr_url);

    const port = Number(Deno.env.get('SMTP_PORT') || 587);
    const user = env('SMTP_USER');
    const transport = nodemailer.createTransport({
      host: env('SMTP_HOST'),
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user, pass: env('SMTP_PASSWORD') },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });

    await transport.sendMail({
      from: user,
      to: Deno.env.get('NOTIFY_TO') || 'rahmat@cnt.id',
      subject: `New assessment submission — ${name} (${role})`.replace(/[\r\n]+/g, ' '),
      html: `
        <h2>New assessment submission</h2>
        <p><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Role:</strong> ${escapeHtml(role)}</p>
        <p><strong>Pull request:</strong> ${link}</p>
        <p><strong>Notes:</strong></p>
        <p style="white-space:pre-wrap">${escapeHtml(data.notes || '-')}</p>
        <p><strong>Submitted:</strong> ${escapeHtml(data.created_at)}</p>
        <p><strong>Submission ID:</strong> ${escapeHtml(data.id)}</p>
      `,
    });

    const { error: updateError } = await db
      .from('submissions')
      .update({ email_sent_at: new Date().toISOString() })
      .eq('id', submissionId);
    if (updateError) throw updateError;

    return json(req, { sent: true });
  } catch (error) {
    console.error('notify-submission failed', error);
    return json(req, { error: 'notify_failed' }, 500);
  }
});
