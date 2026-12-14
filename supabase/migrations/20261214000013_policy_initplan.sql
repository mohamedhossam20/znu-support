-- Phase 8 (load test): role checks in policies run once per query, not once per row.
--
-- A policy that calls is_admin() / current_app_role() / auth.uid() directly makes PostgreSQL call it
-- for every row it looks at (the functions are SECURITY DEFINER, so they are never inlined). Counting
-- 2,179 audit rows took ~950 ms that way. Wrapped in (select ...), each becomes an InitPlan that runs
-- once per query. Same rules as before, only evaluated once; tickets_read already did this.

alter policy audit_logs_read on public.audit_logs using ((select public.is_admin()));
alter policy backup_metadata_read on public.backup_metadata using ((select public.is_admin()));
alter policy backup_restores_read on public.backup_restores using ((select public.is_admin()));
alter policy release_versions_read on public.release_versions using ((select public.is_admin()));

alter policy buildings_read on public.buildings using ((select public.current_app_role()) is not null);
alter policy closures_read on public.closures using ((select public.current_app_role()) is not null);
alter policy floors_read on public.floors using ((select public.current_app_role()) is not null);
alter policy issue_categories_read on public.issue_categories using ((select public.current_app_role()) is not null);
alter policy locations_read on public.locations using ((select public.current_app_role()) is not null);
alter policy org_units_read on public.org_units using ((select public.current_app_role()) is not null);
alter policy schedule_periods_read on public.schedule_periods using ((select public.current_app_role()) is not null);
alter policy work_schedule_read on public.work_schedule using ((select public.current_app_role()) is not null);

alter policy qr_codes_read on public.qr_codes
  using ((select public.current_app_role()) in ('super_admin', 'engineer'));

alter policy profiles_read on public.profiles
  using ((select public.current_app_role()) is not null
         and (id = (select auth.uid()) or (select public.current_app_role()) in ('super_admin', 'engineer')));

alter policy user_preferences_read on public.user_preferences
  using (user_id = (select auth.uid()) and (select public.current_app_role()) is not null);

alter policy system_settings_read on public.system_settings
  using (key in ('maintenance_mode', 'maintenance_message') or (select public.is_admin()));

alter policy support_requests_read on public.engineer_support_requests
  using ((select public.is_admin())
         or primary_engineer_id = (select auth.uid())
         or helper_engineer_id = (select auth.uid()));

alter policy escalations_read on public.escalations
  using ((select public.is_admin()) or (select public.is_engineer()) or escalated_by = (select auth.uid()));

alter policy transfer_requests_read on public.transfer_requests
  using ((select public.is_admin())
         or requested_by = (select auth.uid())
         or ((select public.is_engineer()) and public.can_view_ticket(ticket_id)));

alter policy import_batches_read on public.import_batches
  using ((select public.is_admin()) or ((select public.is_engineer()) and uploaded_by = (select auth.uid())));

alter policy import_rows_read on public.import_rows
  using (exists (
    select 1 from public.import_batches b
    where b.id = import_rows.batch_id
      and ((select public.is_admin()) or ((select public.is_engineer()) and b.uploaded_by = (select auth.uid())))
  ));
