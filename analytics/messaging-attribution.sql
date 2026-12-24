-- Pacific first-touch cohorts. Only the signed intake paths write matching receipts.
WITH direct AS (
  SELECT DISTINCT ON (l.lead_id) l.lead_id, t.captured_at, t.session_attributes AS evidence
  FROM leads l
  JOIN pipeline_statuses s USING (pipeline_status_id)
  JOIN acquisition_touchpoints t USING (lead_id)
  WHERE t.session_attributes->>'attribution' = 'messaging_first_touch'
    AND t.utm_medium = 'paid_social'
    AND t.session_attributes->>'ad_id' ~ '^[1-9][0-9]{0,31}$'
    AND l.external_source IS NULL AND s.status_code <> 'SPAM'
    AND EXISTS (
      SELECT 1 FROM activity_log a
      WHERE a.metadata->'referral'->>'ad_id' = t.session_attributes->>'ad_id'
        AND a.metadata->'referral'->>'provider' = t.session_attributes->>'provider'
        AND (
          (l.source = 'facebook_messenger' AND a.metadata->'result'->>'lead_id' = l.lead_id::text AND (
            (a.action_key = 'integration.facebook_messenger.lead' AND a.metadata->'result'->>'created' = 'true')
            OR (a.action_key = 'integration.facebook_messenger.booking' AND a.metadata->'result'->>'reused_lead' = 'false')
          ))
          OR (l.source = 'whatsapp' AND a.action_key = 'lead.whatsapp_inbound'
              AND a.entity_id = l.lead_id AND a.metadata->>'created_lead' = 'true')
        )
    )
  ORDER BY l.lead_id, t.captured_at, t.acquisition_touchpoint_id
), legacy AS (
  SELECT DISTINCT ON (item->>'id') item->>'id' AS id, item->>'canonicalLeadId' AS lead_id
  FROM legacy_workspaces w
  CROSS JOIN LATERAL jsonb_array_elements(
    coalesce(w.payload->'orders', '[]') || coalesce(w.payload->'archivedOrders', '[]')
  ) WITH ORDINALITY AS orders(item, position)
  JOIN leads l ON l.lead_id::text = item->>'canonicalLeadId'
  WHERE w.workspace_id = 'primary' AND item->>'id' <> ''
  ORDER BY item->>'id', position DESC
), linked AS (
  SELECT id, lead_id FROM legacy
  UNION
  SELECT coalesce(d.legacy_order_id, p.project_id::text), d.lead_id::text
  FROM projects p JOIN deals d USING (deal_id)
  WHERE NOT EXISTS (SELECT 1 FROM legacy WHERE legacy.id = d.legacy_order_id)
)
SELECT (captured_at AT TIME ZONE 'America/Los_Angeles')::date AS first_touch_day,
       evidence->>'channel' AS channel, evidence->>'provider' AS provider,
       evidence->>'campaign_id' AS campaign_id, evidence->>'adset_id' AS adset_id,
       evidence->>'ad_id' AS ad_id, count(DISTINCT direct.lead_id)::int AS direct_leads,
       count(DISTINCT linked.id)::int AS linked_projects
FROM direct LEFT JOIN linked ON linked.lead_id = direct.lead_id::text
GROUP BY 1, 2, 3, 4, 5, 6
ORDER BY 1, 2, 3, 4, 5, 6
