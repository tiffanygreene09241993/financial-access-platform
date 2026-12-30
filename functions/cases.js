/* {
  "function-description": {
    "title": "Cases",
    "description": "The exported read — GET only, the { records: [...] } envelope: this space's cases, newest first, each with id, customer_name, customer_email, country, opened_on, pathway_id, notes, status, legal_eligibility, created_at. SIGNED-IN ONLY: the owner reads every one, a signed-in member only the cases they made, and an anonymous visitor (a public or password face) gets a 401 — records shown to visitors need a public read of their own, a curated projection in a new file declared \"signedIn\": false. At most 200 rows a request; ?limit= asks for fewer and ?offset= pages. ?id= narrows the envelope to at most one row (an empty array on a miss, still 200). Exported: other spaces may pin a specific record via context sources like cases?id=<uuid>, as whoever is signed in there. Writes live in the manage-cases function.",
    "public": true,
    "exported": true,
    "signedIn": true
  }
} */

import { route, json, paginate, HttpError } from "../system/serverless";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// At most 200 rows a request (`?limit=` asks for fewer, `?offset=` pages),
// so no caller pulls the whole table in one request. The reply stays the
// one-key `{ records }` a connected site's repeaters unwrap.
const PAGE = { defaultLimit: 200, maxLimit: 200 };

// WHO may use this function: it is public, so anyone this space's gate let in
// reaches it — it answers a signed-in member, the owner (the workspace key, or
// the owner signed in) and the platform, and 401s anyone else.
function viewerOf(ctx) {
  const kind = ctx.viewer?.kind;
  if (kind !== "member" && kind !== "owner" && kind !== "platform") {
    throw new HttpError("Sign in to use this app.", 401);
  }
  return ctx.viewer;
}

export default route({
  async GET(_request, ctx) {
    const viewer = viewerOf(ctx);
    const sid = ctx.workspace.spaceId;
    const page = paginate(ctx, PAGE);
    const params = [sid];
    let where = "space_id = $1";
    if (ctx.params.id) {
      if (!UUID_RE.test(String(ctx.params.id).trim())) return json({ records: [] });
      params.push(ctx.params.id);
      where += ` and id = $${params.length}`;
    }
    // A record a signed-in member made is theirs: a member reads only their
    // own cases; the owner reads every one; the platform only the
    // owner's own — never a member's.
    if (viewer.kind === "member") {
      params.push(viewer.member.id);
      where += ` and member_id = $${params.length}`;
    } else if (viewer.kind !== "owner") {
      where += " and member_id is null";
    }
    const records = await ctx.db.query(
      `select id, "customer_name", "customer_email", "country", "opened_on", "pathway_id", "notes", "status", "legal_eligibility", created_at
         from "app_cases"
        where ${where}
        order by created_at desc, id desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, page.limit, page.offset],
    );
    return json({ records });
  },
});
