# RolanPro leads in Metabase

The [CRM view](../prisma/migrations/20261228190000_crm_lead_reporting/migration.sql) returns one row per current CRM lead, including historical, unknown and spam records. `lead_key` is a stable pseudonym for the CRM lead ID. It counts inquiries. A person can make several inquiries.

## Connect Airbyte after release approval

1. Before release, verify that the migration role can create a schema and that `crm_reporting` is unused. The normal CRM release creates the view. It grants no reader access and starts no jobs.
2. Create a dedicated, non-inheriting PostgreSQL reader with only database connect access and the grants below. Keep its credentials in the CRM Infisical project. Verify that it cannot read `public.leads`, activity logs or touchpoints. Use the approved private route or a restricted SSH tunnel to the loopback database. Keep the database port private.

   ```sql
   GRANT USAGE ON SCHEMA crm_reporting TO crm_reporting_reader;
   GRANT SELECT ON crm_reporting.lead_facts TO crm_reporting_reader;
   ```

3. In the self-hosted Airbyte workspace, use a PostgreSQL source restricted to `crm_reporting` with **Standard** replication. Confirm discovery of `lead_facts`. Use the existing PostgreSQL destination behind Metabase **AirByte**. Confirm the dedicated destination `rolanpro_crm.lead_facts` is unused before the first overwrite.
4. Use [airbyte-leads.json](../analytics/airbyte-leads.json) as the Airbyte public API `POST /v1/connections` body after substituting the two Airbyte UUIDs. Check for an existing connection first. It starts inactive. Verify the single selected stream, destination namespace and hourly schedule at minute 15 UTC before enabling it with approval. Run the initial sync and check the job result. Full refresh with overwrite includes older corrections, removed leads and changes to related events that do not advance `lead_updated_at`.
5. Grant the Metabase database reader access to this schema and table only within the new dataset. Restrict it to authorized RolanPro users. Verify access survives the next overwrite, sync database metadata in Metabase and compare the query below with the same query against `crm_reporting.lead_facts` on the CRM. Check the latest successful Airbyte job separately for freshness. A dashboard can still show cached results.

```sql
SELECT lead_date, source_key, count(*) AS records, count(DISTINCT lead_key) AS leads,
       count(*) FILTER (WHERE pipeline_status = 'SPAM') AS spam,
       count(*) FILTER (WHERE outcome_stage = 'CLOSED_WON') AS verified_sales
FROM rolanpro_crm.lead_facts
GROUP BY lead_date, source_key
ORDER BY lead_date DESC, source_key;
```

Check that the total row count equals the distinct key count across the entire snapshot and matches the CRM lead count at the same cutoff. Compare a second refresh after a known correction. Keep historical ad-credit dashboards separate.

## Counting and matching

- `lead_date` uses Los Angeles time. Exclude `SPAM` for non-spam counts. A sale requires a positive, unretracted conversion. A project or pipeline status alone cannot confirm a sale.
- `source_key` follows the CRM labels, including `meta:FB`, `meta:IG`, unspecified `meta`, `google_ads`, `google_lead_form` and `unknown`. A source label alone does not establish paid attribution.
- Google dimensions use the earliest complete customer and campaign pair on a Google-tagged lead. Meta ad IDs require the matching paid instant-form submission. Other leads remain in the counts with null ad dimensions. Use the [signed messaging report](../analytics/messaging-attribution.sql) for messaging attribution.
- Aggregate ad spend and lead counts separately before joining by provider, account, campaign and reporting date. Compare IDs as text. Preserve unmatched leads. Never add provider conversion credits to CRM lead counts.

To stop refreshing, disable the connection and revoke the reader's view access. Restrict the last warehouse snapshot separately. Rolling back the application leaves the additive view and the Airbyte schedule in place.
