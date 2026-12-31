-- Airbyte reads only this view. Keep the CRM tables and free-text fields private.
CREATE SCHEMA crm_reporting;
REVOKE ALL ON SCHEMA crm_reporting FROM PUBLIC;

CREATE VIEW crm_reporting.lead_facts AS
WITH sales AS (
  -- Match leadOutcomeStage: one retraction voids its event, not every sale.
  SELECT e.lead_id, e.conversion_value,
         EXISTS (
           SELECT 1 FROM public.conversion_adjustments a
           WHERE a.conversion_event_id = e.conversion_event_id AND a.adjustment_type = 'RETRACTION'
         ) AS retracted
  FROM public.conversion_events e
  WHERE e.event_type = 'converted_lead' AND e.lead_id IS NOT NULL
), outcomes AS (
  SELECT lead_id, CASE
    WHEN bool_or(NOT retracted AND conversion_value > 0) THEN 'CLOSED_WON'
    WHEN bool_and(retracted) THEN 'CLOSED_LOST'
  END AS outcome_stage
  FROM sales GROUP BY lead_id
)
SELECT encode(sha256(('rolanpro:lead:' || l.lead_id::text)::bytea), 'hex') AS lead_key,
       (l.created_at AT TIME ZONE 'America/Los_Angeles')::date AS lead_date,
       l.created_at, l.updated_at AS lead_updated_at,
       CASE
         WHEN l.source_tag = 'meta' AND l.source_tag_detail IN ('FB', 'IG') THEN 'meta:' || l.source_tag_detail
         WHEN l.source_tag IN ('meta', 'google_ads', 'google_lead_form', 'website', 'call', 'whatsapp',
                               'telegram', 'email', 'yelp', 'referral', 'organic') THEN l.source_tag
         ELSE 'unknown'
       END AS source_key,
       s.status_code AS pipeline_status, o.outcome_stage,
       CASE WHEN l.contact_tag IN ('REACHED', 'NOT_REACHED', 'WRONG_PHONE') THEN l.contact_tag END AS contact_tag,
       g.google_ads_customer_id, g.google_ads_campaign_id,
       CASE WHEN m.attrs->>'campaign_id' ~ '^[1-9][0-9]{0,31}$' THEN m.attrs->>'campaign_id' END AS meta_campaign_id,
       CASE WHEN m.attrs->>'adset_id' ~ '^[1-9][0-9]{0,31}$' THEN m.attrs->>'adset_id' END AS meta_adset_id,
       m.attrs->>'ad_id' AS meta_ad_id
FROM public.leads l
JOIN public.pipeline_statuses s USING (pipeline_status_id)
LEFT JOIN outcomes o USING (lead_id)
-- Take one matching acquisition, even when later visits add touchpoints.
LEFT JOIN LATERAL (
  SELECT t.google_ads_customer_id, t.google_ads_campaign_id
  FROM public.acquisition_touchpoints t
  WHERE t.lead_id = l.lead_id AND l.source_tag IN ('google_ads', 'google_lead_form')
    AND t.google_ads_customer_id ~ '^[1-9][0-9]{0,19}$'
    AND t.google_ads_campaign_id ~ '^[1-9][0-9]{0,63}$'
  ORDER BY t.captured_at, t.acquisition_touchpoint_id LIMIT 1
) g ON true
LEFT JOIN LATERAL (
  SELECT t.session_attributes AS attrs
  FROM public.acquisition_touchpoints t
  WHERE t.lead_id = l.lead_id AND l.source_tag = 'meta' AND l.external_source = 'meta_lead_ads'
    AND t.session_attributes->>'provider' = 'meta_lead_ads'
    AND t.session_attributes->>'leadgen_id' = l.external_submission_id
    AND t.utm_medium = 'paid_social' AND t.session_attributes->>'is_organic' IS DISTINCT FROM 'true'
    AND t.session_attributes->>'ad_id' ~ '^[1-9][0-9]{0,31}$'
  ORDER BY t.captured_at, t.acquisition_touchpoint_id LIMIT 1
) m ON true;

REVOKE ALL ON crm_reporting.lead_facts FROM PUBLIC;
