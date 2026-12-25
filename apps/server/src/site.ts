import type { Body, Host } from '../../../internal/persistence/gateway.ts';

/** Everything one person may read of the site, for drawing its pages. `entries` has each entry’s newest draft, without the fields they can’t see, that the project no longer has or that an owner put away. Nothing of a collection that was put away is here. */
export interface WholeRead {
  /** Changes whenever anything else here would. */
  mark: string;
  entries: { [id: string]: { collection: string; revision: number; body: Body } };
  /** What a value is called, by field, for pictures and for lists that came with the project. An entry’s name is in its own body. */
  names: { [fieldId: string]: { [id: string]: string } };
  /** Which of these entries this person may change something in, so that a screen can offer it. Each save is decided anew. */
  mayChange: string[];
}

/** The site for one person, or only its mark if that is the one they have. The database decides what they may read, for each entry and field. */
export const readSite = (host: Host, actor: string, site: string, have: string | null): Promise<WholeRead | { mark: string }> => host.transact(async value => {
  // Asked first. If something changes before the rest is read, the next question then gets another mark, never a wrong "nothing new".
  const mark = (await value(`WITH may AS (SELECT g.name, g.field FROM draft_grants g WHERE g.site = $1 AND g.actor = $2 AND g.action = 'read' AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()))
    SELECT md5(concat_ws('|', (SELECT string_agg(name || ' ' || field, ',' ORDER BY name, field) FROM may),
      (SELECT string_agg(DISTINCT s.name, ',' ORDER BY s.name) FROM draft_grants s WHERE s.site = $1 AND s.actor = $2 AND s.action = 'save' AND (s.expires_at IS NULL OR s.expires_at > clock_timestamp())),
      (SELECT string_agg(m.name || ' ' || coalesce((SELECT max(e.revision) FROM edits e WHERE e.draft = m.draft), 0), ',' ORDER BY m.name) FROM site_drafts m WHERE m.site = $1 AND m.name IN (SELECT name FROM may)),
      (SELECT string_agg(concat_ws(' ', l.kind, l.id, CASE WHEN l.kind = 'asset' THEN (SELECT max(w.revision) FROM picture_words w WHERE w.site = l.site AND w.id = l.id) WHEN l.kind = '_file' THEN (SELECT max(w.revision) FROM document_names w WHERE w.site = l.site AND w.id = l.id) END), ',' ORDER BY l.kind, l.id) FROM link_grants l WHERE l.site = $1 AND l.actor = $2 AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())),
      (SELECT string_agg(c.id || ' ' || n.revision, ',' ORDER BY c.id) FROM collections c CROSS JOIN LATERAL newest(c.site, c.id) n WHERE c.site = $1)))`, [site, actor]))!;
  if (mark === have) return { mark };
  return { mark, ...JSON.parse((await value(`WITH gone AS MATERIALIZED (
      SELECT c.id, away_fields(c.site, c.id) AS fields FROM collections c WHERE c.site = $1 AND NOT is_away(c.site, c.id)
    ), may AS MATERIALIZED (
      SELECT e.name, e.collection, granted_fields($1, e.name, $2, 'read') AS fields FROM entry_collections e
      WHERE e.site = $1 AND e.name IN (SELECT a.name FROM draft_grants a WHERE a.site = $1 AND a.actor = $2 AND a.action = 'read')
    ), held AS MATERIALIZED ( -- as load_draft gives one
      SELECT m.name, m.collection, d.revision, (SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}') FROM jsonb_each(d.body) f WHERE f.key = ANY (m.fields) AND f.key <> ALL (g.fields)) AS body
      FROM may m JOIN gone g ON g.id = m.collection JOIN site_drafts s ON s.site = $1 AND s.name = m.name CROSS JOIN LATERAL read_draft(s.draft) d WHERE cardinality(m.fields) > 0
    ), used AS (
      SELECT DISTINCT l.field, t.kind, t.id, target_label($1, t.kind, t.id) AS label FROM held h JOIN link_fields l ON l.site = $1 AND h.body ? l.field CROSS JOIN LATERAL linked(l.kind, h.body -> l.field) x(id) JOIN link_targets t ON t.site = $1 AND t.kind = l.kind AND t.id = x.id
    )
    SELECT json_build_object('entries', (SELECT coalesce(json_object_agg(h.name, json_build_object('collection', h.collection, 'revision', h.revision, 'body', h.body) ORDER BY h.name), '{}') FROM held h),
      'names', (SELECT coalesce(json_object_agg(f.field, f.ids ORDER BY f.field), '{}') FROM (SELECT field, json_object_agg(id, label ORDER BY id) AS ids FROM used GROUP BY field) f),
      'files', (SELECT json_object_agg(d.id, json_build_object('type', d.type, 'bytes', d.bytes)) FROM documents d WHERE d.site = $1 AND d.id IN (SELECT id FROM used WHERE kind = '_file')),
      'mayChange', (SELECT coalesce(json_agg(h.name ORDER BY h.name), '[]') FROM held h WHERE EXISTS (SELECT FROM draft_grants s WHERE s.site = $1 AND s.name = h.name AND s.actor = $2 AND s.action = 'save' AND (s.expires_at IS NULL OR s.expires_at > clock_timestamp()))))`, [site, actor]))!) } as WholeRead;
});
